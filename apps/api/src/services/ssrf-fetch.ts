import dns from "node:dns/promises";
import net from "node:net";
import { validationError } from "../lib/errors.js";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((x) => Number(x));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const norm = ip.toLowerCase();
  if (norm === "::" || norm === "::1") return true;
  if (norm.startsWith("::ffff:")) {
    return isPrivateOrReservedIpv4(norm.slice(7));
  }
  const firstHex = parseInt(norm.split(":")[0] || "0", 16);
  if ((firstHex & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((firstHex & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHex & 0xff00) === 0xff00) return true; // multicast
  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateOrReservedIpv4(ip);
  if (kind === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

/**
 * Resolves DNS and rejects loopback/private/link-local/metadata destinations before fetching.
 */
export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw validationError("Invalid URL syntax.");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw validationError("Only HTTP and HTTPS URLs are permitted.");
  }
  if (url.username || url.password) {
    throw validationError("Embedded credentials in URLs are not permitted.");
  }

  const host = url.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".local") || host.endsWith(".internal")) {
    throw validationError(`Blocked internal/reserved hostname: ${host}`);
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw validationError(`SSRF protection blocked private/loopback IP address: ${host}`);
    }
    return url;
  }

  let resolved: Array<{ address: string }>;
  try {
    resolved = await dns.lookup(host, { all: true, verbatim: true });
  } catch (err) {
    throw validationError(`Could not resolve hostname ${host}: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (resolved.length === 0) {
    throw validationError(`Hostname ${host} resolved to no IP addresses.`);
  }
  for (const record of resolved) {
    if (isPrivateOrReservedIp(record.address)) {
      throw validationError(`SSRF protection blocked private/loopback target IP for ${host}.`);
    }
  }
  return url;
}

export async function safePublicFetch(
  rawUrl: string,
  options: { timeoutMs?: number; maxBytes?: number; headers?: Record<string, string> } = {},
): Promise<{ finalUrl: string; status: number; contentType: string; body: Buffer }> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxBytes = options.maxBytes ?? 5_242_880;
  let current = await assertSafePublicUrl(rawUrl);

  for (let hop = 0; hop <= 3; hop += 1) {
    const res = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "user-agent": "GenesisResearchLab/0.5 (research-ingestion)",
        ...(options.headers ?? {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw validationError("HTTP redirect missing Location header.");
      const nextUrl = new URL(loc, current).toString();
      current = await assertSafePublicUrl(nextUrl);
      continue;
    }

    const declaredLen = Number(res.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      throw validationError(`Remote URL response exceeds ${maxBytes} bytes limit.`);
    }

    const arr = await res.arrayBuffer();
    if (arr.byteLength > maxBytes) {
      throw validationError(`Remote URL payload exceeds ${maxBytes} bytes limit.`);
    }

    return {
      finalUrl: current.toString(),
      status: res.status,
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      body: Buffer.from(arr),
    };
  }

  throw validationError("Too many HTTP redirects while fetching URL.");
}
