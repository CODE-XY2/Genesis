import crypto from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  CONTRACT_SCHEMA_VERSION,
  type ExternalSourceProvider,
  type NormalizedExternalSource,
} from "@genesis/contracts";
import { isConfiguredCredential } from "./daytona-executor.js";

export interface ProviderExecutionDiagnostic {
  provider: ExternalSourceProvider;
  status: "ok" | "degraded" | "rate_limited" | "unavailable";
  authMode: "api_key" | "polite_pool" | "public_unauthenticated" | "free_tier_mcp";
  resultCount: number;
  rateLimitInfo: Record<string, string>;
  elapsedMs: number;
  note?: string;
}

export interface ExternalSourceSearchOutput {
  results: NormalizedExternalSource[];
  diagnostics: ProviderExecutionDiagnostic[];
}

export interface ExternalSourceConfig {
  parallelApiKey?: string;
  openAlexApiKey?: string;
  semanticScholarApiKey?: string;
  crossrefMailto?: string;
}

// Enforce arXiv Terms of Use: single concurrent connection, minimum 3 seconds between requests
let arxivTailPromise: Promise<void> = Promise.resolve();
let lastArxivRequestMs = 0;

async function withArxivRateLimit<T>(fn: () => Promise<T>): Promise<T> {
  const prev = arxivTailPromise;
  let release!: () => void;
  arxivTailPromise = new Promise<void>((res) => {
    release = res;
  });
  await prev;
  try {
    const elapsed = Date.now() - lastArxivRequestMs;
    if (lastArxivRequestMs > 0 && elapsed < 3100) {
      await new Promise((r) => setTimeout(r, 3100 - elapsed));
    }
    lastArxivRequestMs = Date.now();
    return await fn();
  } finally {
    release();
  }
}

async function fetchJsonWithBackoff(
  url: string,
  init: RequestInit,
  maxRetries = 1,
): Promise<{ status: number; headers: Headers; json: unknown }> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(12_000),
    });
    if (res.status === 429 && attempt < maxRetries) {
      attempt += 1;
      const retryAfterSec = Number(res.headers.get("retry-after") ?? "1");
      await new Promise((r) => setTimeout(r, Math.min(3000, Math.max(500, retryAfterSec * 1000))));
      continue;
    }
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { rawText: text.slice(0, 500) };
    }
    return { status: res.status, headers: res.headers, json };
  }
}

function pickRateHeaders(headers: Headers): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const key of [
    "x-ratelimit-limit",
    "x-ratelimit-remaining",
    "x-ratelimit-reset",
    "x-rate-limit-limit",
    "x-rate-limit-interval",
    "x-concurrency-limit",
    "retry-after",
  ]) {
    const val = headers.get(key);
    if (val) picked[key] = val;
  }
  return picked;
}

function reconstructInvertedAbstract(inv: unknown): string | null {
  if (!inv || typeof inv !== "object") return null;
  const wordsByPos: string[] = [];
  for (const [token, positions] of Object.entries(inv as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === "number" && pos >= 0 && pos < 5000) {
        wordsByPos[pos] = token;
      }
    }
  }
  const joined = wordsByPos.filter(Boolean).join(" ").trim();
  return joined.length > 0 ? joined : null;
}

function stripXmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDoi(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  return cleaned.length > 0 ? cleaned : null;
}

async function searchOpenAlex(
  query: string,
  limit: number,
  apiKey?: string,
): Promise<{ items: NormalizedExternalSource[]; diag: ProviderExecutionDiagnostic }> {
  const t0 = Date.now();
  const hasKey = isConfiguredCredential(apiKey);
  const url = new URL("https://api.openalex.org/works");
  url.searchParams.set("search", query);
  url.searchParams.set("per-page", String(limit));
  if (hasKey) url.searchParams.set("api_key", apiKey);

  try {
    const { status, headers, json } = await fetchJsonWithBackoff(url.toString(), {
      headers: { "user-agent": "GenesisResearchLab/0.5 (research-discovery)" },
    });
    const rate = pickRateHeaders(headers);
    if (status === 429) {
      return {
        items: [],
        diag: {
          provider: "openalex",
          status: "rate_limited",
          authMode: hasKey ? "api_key" : "public_unauthenticated",
          resultCount: 0,
          rateLimitInfo: rate,
          elapsedMs: Date.now() - t0,
          note: "OpenAlex returned HTTP 429 rate limit.",
        },
      };
    }
    if (status < 200 || status >= 300 || !json || typeof json !== "object") {
      return {
        items: [],
        diag: {
          provider: "openalex",
          status: status === 503 ? "rate_limited" : "degraded",
          authMode: hasKey ? "api_key" : "public_unauthenticated",
          resultCount: 0,
          rateLimitInfo: rate,
          elapsedMs: Date.now() - t0,
          note:
            status === 503 && !hasKey
              ? "OpenAlex anonymous search paused (HTTP 503); configure free OPENALEX_API_KEY in .env for uninterrupted access."
              : `OpenAlex HTTP ${status}`,
        },
      };
    }

    const works = Array.isArray((json as { results?: unknown[] }).results)
      ? ((json as { results: Record<string, unknown>[] }).results)
      : [];
    const items: NormalizedExternalSource[] = works
      .filter((w) => typeof w.title === "string" && w.title.trim().length > 0)
      .slice(0, limit)
      .map((w) => {
        const authors = Array.isArray(w.authorships)
          ? w.authorships
              .map((a) => (a && typeof a === "object" ? (a as { author?: { display_name?: string } }).author?.display_name : undefined))
              .filter((n): n is string => typeof n === "string" && n.trim().length > 0)
          : [];
        const primaryLoc = w.primary_location as
          | { landing_page_url?: string; license?: string; source?: { display_name?: string } }
          | undefined;
        const oa = w.open_access as { is_oa?: boolean; oa_url?: string } | undefined;
        const doi = normalizeDoi(w.doi);
        const landingUrl = primaryLoc?.landing_page_url ?? oa?.oa_url ?? (typeof w.id === "string" ? w.id : null);

        return {
          schema_version: CONTRACT_SCHEMA_VERSION,
          provider: "openalex",
          title: String(w.title).trim(),
          url: landingUrl,
          doi,
          authors,
          venue: primaryLoc?.source?.display_name ?? null,
          published_at: typeof w.publication_date === "string" ? w.publication_date : null,
          abstract: reconstructInvertedAbstract(w.abstract_inverted_index),
          citation_count: typeof w.cited_by_count === "number" ? w.cited_by_count : null,
          is_open_access: typeof oa?.is_oa === "boolean" ? oa.is_oa : null,
          access_availability: oa?.is_oa ? "open_access" : "metadata_only",
          license_metadata: {
            metadata_license: "CC0-1.0",
            work_license: primaryLoc?.license ?? null,
            provider_terms: "OpenAlex CC0 bibliographic metadata",
          },
          provenance: {
            openalex_id: w.id ?? null,
            query,
          },
        };
      });

    return {
      items,
      diag: {
        provider: "openalex",
        status: "ok",
        authMode: hasKey ? "api_key" : "public_unauthenticated",
        resultCount: items.length,
        rateLimitInfo: rate,
        elapsedMs: Date.now() - t0,
      },
    };
  } catch (err) {
    return {
      items: [],
      diag: {
        provider: "openalex",
        status: "unavailable",
        authMode: hasKey ? "api_key" : "public_unauthenticated",
        resultCount: 0,
        rateLimitInfo: {},
        elapsedMs: Date.now() - t0,
        note: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

async function searchCrossref(
  query: string,
  limit: number,
  mailto?: string,
): Promise<{ items: NormalizedExternalSource[]; diag: ProviderExecutionDiagnostic }> {
  const t0 = Date.now();
  const contact = mailto?.trim() || "genesis-research-lab@example.org";
  const url = new URL("https://api.crossref.org/works");
  url.searchParams.set("query.bibliographic", query);
  url.searchParams.set("rows", String(limit));
  url.searchParams.set("mailto", contact);

  try {
    const { status, headers, json } = await fetchJsonWithBackoff(url.toString(), {
      headers: {
        "user-agent": `GenesisResearchLab/0.5 (https://localhost; mailto:${contact})`,
      },
    });
    const rate = pickRateHeaders(headers);
    if (status === 429) {
      return {
        items: [],
        diag: {
          provider: "crossref",
          status: "rate_limited",
          authMode: "polite_pool",
          resultCount: 0,
          rateLimitInfo: rate,
          elapsedMs: Date.now() - t0,
        },
      };
    }
    if (status < 200 || status >= 300 || !json || typeof json !== "object") {
      return {
        items: [],
        diag: {
          provider: "crossref",
          status: "degraded",
          authMode: "polite_pool",
          resultCount: 0,
          rateLimitInfo: rate,
          elapsedMs: Date.now() - t0,
          note: `Crossref HTTP ${status}`,
        },
      };
    }

    const msgItems = Array.isArray((json as { message?: { items?: unknown[] } }).message?.items)
      ? ((json as { message: { items: Record<string, unknown>[] } }).message.items)
      : [];

    const items: NormalizedExternalSource[] = msgItems
      .map((item) => {
        const titleArr = Array.isArray(item.title) ? item.title : [];
        const title = typeof titleArr[0] === "string" ? stripXmlTags(titleArr[0]) : "";
        if (!title) return null;
        const doi = normalizeDoi(item.DOI);
        const authors = Array.isArray(item.author)
          ? item.author
              .map((a) => {
                if (!a || typeof a !== "object") return "";
                const rec = a as { given?: string; family?: string; name?: string };
                if (rec.given || rec.family) return [rec.given, rec.family].filter(Boolean).join(" ");
                return rec.name ?? "";
              })
              .filter(Boolean)
          : [];
        const containerArr = Array.isArray(item["container-title"]) ? item["container-title"] : [];
        const issued = item.issued as { "date-parts"?: number[][] } | undefined;
        const dp = issued?.["date-parts"]?.[0];
        const publishedAt = Array.isArray(dp) && dp.length > 0 ? dp.join("-") : null;
        const licenses = Array.isArray(item.license) ? item.license : [];

        return {
          schema_version: CONTRACT_SCHEMA_VERSION,
          provider: "crossref" as const,
          title,
          url: typeof item.URL === "string" ? item.URL : doi ? `https://doi.org/${doi}` : null,
          doi,
          authors,
          venue: typeof containerArr[0] === "string" ? containerArr[0] : null,
          published_at: publishedAt,
          abstract: typeof item.abstract === "string" ? stripXmlTags(item.abstract) : null,
          citation_count: typeof item["is-referenced-by-count"] === "number" ? item["is-referenced-by-count"] : null,
          is_open_access: licenses.length > 0 ? true : null,
          access_availability: licenses.length > 0 ? "licensed_url_listed" : "publisher_link",
          license_metadata: {
            licenses,
            provider_terms: "Crossref REST Polite Pool",
          },
          provenance: {
            crossref_type: item.type ?? null,
            publisher: item.publisher ?? null,
            query,
          },
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, limit);

    return {
      items,
      diag: {
        provider: "crossref",
        status: "ok",
        authMode: "polite_pool",
        resultCount: items.length,
        rateLimitInfo: rate,
        elapsedMs: Date.now() - t0,
      },
    };
  } catch (err) {
    return {
      items: [],
      diag: {
        provider: "crossref",
        status: "unavailable",
        authMode: "polite_pool",
        resultCount: 0,
        rateLimitInfo: {},
        elapsedMs: Date.now() - t0,
        note: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

async function searchSemanticScholar(
  query: string,
  limit: number,
  apiKey?: string,
): Promise<{ items: NormalizedExternalSource[]; diag: ProviderExecutionDiagnostic }> {
  const t0 = Date.now();
  const hasKey = isConfiguredCredential(apiKey);
  const url = new URL("https://api.semanticscholar.org/graph/v1/paper/search");
  url.searchParams.set("query", query);
  url.searchParams.set("limit", String(limit));
  url.searchParams.set(
    "fields",
    "paperId,title,abstract,venue,year,publicationDate,authors,externalIds,url,citationCount,isOpenAccess,openAccessPdf",
  );

  const headers: Record<string, string> = {
    "user-agent": "GenesisResearchLab/0.5",
  };
  if (hasKey) headers["x-api-key"] = apiKey;

  try {
    const { status, headers: resHeaders, json } = await fetchJsonWithBackoff(url.toString(), { headers });
    const rate = pickRateHeaders(resHeaders);
    if (status === 429) {
      return {
        items: [],
        diag: {
          provider: "semantic_scholar",
          status: "rate_limited",
          authMode: hasKey ? "api_key" : "public_unauthenticated",
          resultCount: 0,
          rateLimitInfo: rate,
          elapsedMs: Date.now() - t0,
          note: "Semantic Scholar shared pool throttled request (HTTP 429); configure SEMANTIC_SCHOLAR_API_KEY for dedicated 1 req/s quota.",
        },
      };
    }
    if (status < 200 || status >= 300 || !json || typeof json !== "object") {
      return {
        items: [],
        diag: {
          provider: "semantic_scholar",
          status: "degraded",
          authMode: hasKey ? "api_key" : "public_unauthenticated",
          resultCount: 0,
          rateLimitInfo: rate,
          elapsedMs: Date.now() - t0,
          note: `Semantic Scholar HTTP ${status}`,
        },
      };
    }

    const papers = Array.isArray((json as { data?: unknown[] }).data)
      ? ((json as { data: Record<string, unknown>[] }).data)
      : [];
    const items: NormalizedExternalSource[] = papers
      .filter((p) => typeof p.title === "string" && p.title.trim().length > 0)
      .slice(0, limit)
      .map((p) => {
        const extIds = p.externalIds as { DOI?: string; ArXiv?: string } | undefined;
        const doi = normalizeDoi(extIds?.DOI);
        const oaPdf = p.openAccessPdf as { url?: string } | undefined;
        const authors = Array.isArray(p.authors)
          ? p.authors
              .map((a) => (a && typeof a === "object" ? (a as { name?: string }).name : undefined))
              .filter((n): n is string => typeof n === "string" && n.trim().length > 0)
          : [];
        return {
          schema_version: CONTRACT_SCHEMA_VERSION,
          provider: "semantic_scholar",
          title: String(p.title).trim(),
          url: oaPdf?.url ?? (typeof p.url === "string" ? p.url : null),
          doi,
          authors,
          venue: typeof p.venue === "string" && p.venue.trim() ? p.venue : null,
          published_at:
            typeof p.publicationDate === "string"
              ? p.publicationDate
              : typeof p.year === "number"
                ? String(p.year)
                : null,
          abstract: typeof p.abstract === "string" ? p.abstract : null,
          citation_count: typeof p.citationCount === "number" ? p.citationCount : null,
          is_open_access: typeof p.isOpenAccess === "boolean" ? p.isOpenAccess : null,
          access_availability: p.isOpenAccess ? "open_access" : "abstract_metadata",
          license_metadata: {
            provider_terms: "Semantic Scholar Graph API (research/attribution)",
          },
          provenance: {
            paper_id: p.paperId ?? null,
            arxiv_id: extIds?.ArXiv ?? null,
            query,
          },
        };
      });

    return {
      items,
      diag: {
        provider: "semantic_scholar",
        status: "ok",
        authMode: hasKey ? "api_key" : "public_unauthenticated",
        resultCount: items.length,
        rateLimitInfo: rate,
        elapsedMs: Date.now() - t0,
      },
    };
  } catch (err) {
    return {
      items: [],
      diag: {
        provider: "semantic_scholar",
        status: "unavailable",
        authMode: hasKey ? "api_key" : "public_unauthenticated",
        resultCount: 0,
        rateLimitInfo: {},
        elapsedMs: Date.now() - t0,
        note: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

async function searchArxiv(
  query: string,
  limit: number,
): Promise<{ items: NormalizedExternalSource[]; diag: ProviderExecutionDiagnostic }> {
  const t0 = Date.now();
  const url = new URL("https://export.arxiv.org/api/query");
  url.searchParams.set("search_query", `all:${query}`);
  url.searchParams.set("start", "0");
  url.searchParams.set("max_results", String(limit));

  try {
    const res = await withArxivRateLimit(() =>
      fetch(url.toString(), {
        headers: { "user-agent": "GenesisResearchLab/0.5 (research-discovery)" },
        signal: AbortSignal.timeout(12_000),
      }),
    );
    const rate = pickRateHeaders(res.headers);
    if (!res.ok) {
      return {
        items: [],
        diag: {
          provider: "arxiv",
          status: res.status === 429 || res.status === 503 ? "rate_limited" : "degraded",
          authMode: "public_unauthenticated",
          resultCount: 0,
          rateLimitInfo: rate,
          elapsedMs: Date.now() - t0,
          note: `arXiv HTTP ${res.status}`,
        },
      };
    }

    const xml = await res.text();
    const entryMatches = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
    const items: NormalizedExternalSource[] = [];

    for (const match of entryMatches.slice(0, limit)) {
      const body = match[1]!;
      const titleMatch = body.match(/<title>([\s\S]*?)<\/title>/);
      const idMatch = body.match(/<id>([\s\S]*?)<\/id>/);
      const summaryMatch = body.match(/<summary>([\s\S]*?)<\/summary>/);
      const pubMatch = body.match(/<published>([\s\S]*?)<\/published>/);
      const doiMatch = body.match(/<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/);
      const authorMatches = [...body.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)];

      const title = titleMatch ? stripXmlTags(titleMatch[1]!) : "";
      const absUrl = idMatch ? stripXmlTags(idMatch[1]!) : null;
      if (!title) continue;

      items.push({
        schema_version: CONTRACT_SCHEMA_VERSION,
        provider: "arxiv",
        title,
        url: absUrl,
        doi: doiMatch ? normalizeDoi(doiMatch[1]) : null,
        authors: authorMatches.map((a) => stripXmlTags(a[1]!)).filter(Boolean),
        venue: "arXiv",
        published_at: pubMatch ? stripXmlTags(pubMatch[1]!).slice(0, 10) : null,
        abstract: summaryMatch ? stripXmlTags(summaryMatch[1]!) : null,
        citation_count: null,
        is_open_access: true,
        access_availability: "open_access_preprint",
        license_metadata: {
          provider_terms: "arXiv API Terms of Use (<= 1 req/3s, open preprint)",
        },
        provenance: {
          arxiv_url: absUrl,
          query,
        },
      });
    }

    return {
      items,
      diag: {
        provider: "arxiv",
        status: "ok",
        authMode: "public_unauthenticated",
        resultCount: items.length,
        rateLimitInfo: rate,
        elapsedMs: Date.now() - t0,
      },
    };
  } catch (err) {
    return {
      items: [],
      diag: {
        provider: "arxiv",
        status: "unavailable",
        authMode: "public_unauthenticated",
        resultCount: 0,
        rateLimitInfo: {},
        elapsedMs: Date.now() - t0,
        note: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

async function searchParallel(
  query: string,
  limit: number,
  apiKey?: string,
): Promise<{ items: NormalizedExternalSource[]; diag: ProviderExecutionDiagnostic }> {
  const t0 = Date.now();
  const hasKey = isConfiguredCredential(apiKey);

  // Use authenticated Parallel REST API if key is present; otherwise run bounded read-only Parallel MCP free-tier call
  if (hasKey) {
    try {
      const { status, headers, json } = await fetchJsonWithBackoff("https://api.parallel.ai/v1beta/search", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          objective: query,
          search_queries: [query],
          max_results: limit,
        }),
      });
      const rate = pickRateHeaders(headers);
      const rawResults = Array.isArray((json as { results?: unknown[] })?.results)
        ? ((json as { results: Record<string, unknown>[] }).results)
        : [];
      const items: NormalizedExternalSource[] = rawResults.slice(0, limit).map((r) => ({
        schema_version: CONTRACT_SCHEMA_VERSION,
        provider: "parallel",
        title: typeof r.title === "string" && r.title.trim() ? r.title.trim() : String(r.url ?? "Parallel Result"),
        url: typeof r.url === "string" ? r.url : null,
        doi: null,
        authors: [],
        venue: "Parallel Web Search",
        published_at: typeof r.publish_date === "string" ? r.publish_date : null,
        abstract: Array.isArray(r.excerpts) ? r.excerpts.join("\n").slice(0, 1200) : null,
        citation_count: null,
        is_open_access: null,
        access_availability: "web_source",
        license_metadata: { provider_terms: "Parallel Search API" },
        provenance: { query, search_id: (json as { search_id?: string })?.search_id ?? null },
      }));
      return {
        items,
        diag: {
          provider: "parallel",
          status: status >= 200 && status < 300 ? "ok" : "degraded",
          authMode: "api_key",
          resultCount: items.length,
          rateLimitInfo: rate,
          elapsedMs: Date.now() - t0,
        },
      };
    } catch (err) {
      return {
        items: [],
        diag: {
          provider: "parallel",
          status: "unavailable",
          authMode: "api_key",
          resultCount: 0,
          rateLimitInfo: {},
          elapsedMs: Date.now() - t0,
          note: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  // Fallback to documented free-tier remote Parallel MCP with explicit session_id & honest status
  const client = new Client({ name: "genesis-parallel-adapter", version: "1.0.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL("https://search.parallel.ai/mcp")));
    const res = await client.callTool({
      name: "web_search",
      arguments: {
        objective: query,
        search_queries: [query.split(/\s+/).slice(0, 6).join(" ")],
        session_id: crypto.randomUUID(),
      },
    });
    const textChunk = Array.isArray(res.content)
      ? res.content
          .map((c) => (c && typeof c === "object" && "text" in c ? String((c as { text: unknown }).text) : ""))
          .join("\n")
      : "";

    let items: NormalizedExternalSource[] = [];
    if (!res.isError && textChunk) {
      try {
        const parsed = JSON.parse(textChunk) as { results?: Array<Record<string, unknown>>; search_id?: string };
        items = (parsed.results ?? []).slice(0, limit).map((r) => ({
          schema_version: CONTRACT_SCHEMA_VERSION,
          provider: "parallel",
          title: typeof r.title === "string" && r.title.trim() ? r.title.trim() : String(r.url ?? "Parallel Result"),
          url: typeof r.url === "string" ? r.url : null,
          doi: null,
          authors: [],
          venue: "Parallel Web Search (MCP Free Tier)",
          published_at: typeof r.publish_date === "string" ? r.publish_date : null,
          abstract: Array.isArray(r.excerpts) ? r.excerpts.join("\n").slice(0, 1200) : null,
          citation_count: null,
          is_open_access: null,
          access_availability: "web_source",
          license_metadata: {
            provider_terms: "Parallel MCP Free Tier; PARALLEL_API_KEY still required for paid/built-in tier",
          },
          provenance: { query, search_id: parsed.search_id ?? null },
        }));
      } catch {
        // Non-JSON error text returned by free-tier limit
      }
    }

    return {
      items,
      diag: {
        provider: "parallel",
        status: items.length > 0 ? "ok" : "degraded",
        authMode: "free_tier_mcp",
        resultCount: items.length,
        rateLimitInfo: {},
        elapsedMs: Date.now() - t0,
        note: items.length > 0
          ? "Served via Parallel remote free-tier MCP (PARALLEL_API_KEY unset in .env)."
          : `Parallel free-tier MCP returned no parsed results: ${textChunk.slice(0, 160)}`,
      },
    };
  } catch (err) {
    return {
      items: [],
      diag: {
        provider: "parallel",
        status: "unavailable",
        authMode: "free_tier_mcp",
        resultCount: 0,
        rateLimitInfo: {},
        elapsedMs: Date.now() - t0,
        note: err instanceof Error ? err.message : String(err),
      },
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}

async function searchExa(
  query: string,
  limit: number,
): Promise<{ items: NormalizedExternalSource[]; diag: ProviderExecutionDiagnostic }> {
  const t0 = Date.now();
  const client = new Client({ name: "genesis-exa-adapter", version: "1.0.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL("https://mcp.exa.ai/mcp")));
    const res = await client.callTool({
      name: "web_search_exa",
      arguments: { query, numResults: limit },
    });
    const rawText = Array.isArray(res.content)
      ? res.content
          .map((c) => (c && typeof c === "object" && "text" in c ? String((c as { text: unknown }).text) : ""))
          .join("\n")
      : "";

    // Parse Exa's structured "Title: ...\nURL: ...\nText: ..." blocks cleanly
    const blocks = rawText.split(/\n(?=Title:\s)/);
    const items: NormalizedExternalSource[] = [];
    for (const blk of blocks.slice(0, limit)) {
      const titleMatch = blk.match(/^Title:\s*(.+)$/m);
      const urlMatch = blk.match(/^URL:\s*(https?:\/\/\S+)$/m);
      const authorMatch = blk.match(/^Author:\s*(.+)$/m);
      const dateMatch = blk.match(/^Published Date:\s*(.+)$/m);
      const textIdx = blk.indexOf("Text:");
      const snippet = textIdx >= 0 ? blk.slice(textIdx + 5).trim().slice(0, 1200) : blk.trim().slice(0, 600);
      const title = titleMatch?.[1]?.trim() || urlMatch?.[1] || "";
      if (!title) continue;
      items.push({
        schema_version: CONTRACT_SCHEMA_VERSION,
        provider: "exa",
        title,
        url: urlMatch?.[1] ?? null,
        doi: null,
        authors: authorMatch?.[1]?.trim() ? [authorMatch[1].trim()] : [],
        venue: "Exa Search",
        published_at: dateMatch?.[1]?.trim() ?? null,
        abstract: snippet,
        citation_count: null,
        is_open_access: null,
        access_availability: "web_source",
        license_metadata: { provider_terms: "Exa MCP remote endpoint" },
        provenance: { query },
      });
    }

    return {
      items,
      diag: {
        provider: "exa",
        status: !res.isError ? "ok" : "degraded",
        authMode: "free_tier_mcp",
        resultCount: items.length,
        rateLimitInfo: {},
        elapsedMs: Date.now() - t0,
      },
    };
  } catch (err) {
    return {
      items: [],
      diag: {
        provider: "exa",
        status: "unavailable",
        authMode: "free_tier_mcp",
        resultCount: 0,
        rateLimitInfo: {},
        elapsedMs: Date.now() - t0,
        note: err instanceof Error ? err.message : String(err),
      },
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function searchExternalSources(
  query: string,
  providers: ExternalSourceProvider[],
  limitPerProvider: number,
  config: ExternalSourceConfig,
): Promise<ExternalSourceSearchOutput> {
  const uniqueProviders = [...new Set(providers)];
  const outcomes = await Promise.all(
    uniqueProviders.map(async (p) => {
      switch (p) {
        case "parallel":
          return searchParallel(query, limitPerProvider, config.parallelApiKey);
        case "exa":
          return searchExa(query, limitPerProvider);
        case "openalex":
          return searchOpenAlex(query, limitPerProvider, config.openAlexApiKey);
        case "crossref":
          return searchCrossref(query, limitPerProvider, config.crossrefMailto);
        case "semantic_scholar":
          return searchSemanticScholar(query, limitPerProvider, config.semanticScholarApiKey);
        case "arxiv":
          return searchArxiv(query, limitPerProvider);
        default:
          return {
            items: [],
            diag: {
              provider: p,
              status: "unavailable" as const,
              authMode: "public_unauthenticated" as const,
              resultCount: 0,
              rateLimitInfo: {},
              elapsedMs: 0,
              note: `Provider '${p}' is handled via dedicated resource endpoint.`,
            },
          };
      }
    }),
  );

  return {
    results: outcomes.flatMap((o) => o.items),
    diagnostics: outcomes.map((o) => o.diag),
  };
}
