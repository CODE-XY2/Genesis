/**
 * Minimal browser-native ZIP + XML OpenXML reader using DecompressionStream('deflate-raw').
 * Parses XLSX spreadsheets, DOCX documents and PPTX slide decks without third-party ZIP packages.
 */

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

async function readZipEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const files = new Map<string, string>();

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65558);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid Office OpenXML archive");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder();

  const entries: ZipEntry[] = [];
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries && ptr + 46 <= bytes.length; i += 1) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen));
    entries.push({ name, compressionMethod, compressedSize, localHeaderOffset });
    ptr += 46 + fileNameLen + extraLen + commentLen;
  }

  for (const entry of entries) {
    if (!entry.name.endsWith(".xml")) continue;
    const lh = entry.localHeaderOffset;
    if (lh + 30 > bytes.length || view.getUint32(lh, true) !== 0x04034b50) continue;
    const fnLen = view.getUint16(lh + 26, true);
    const exLen = view.getUint16(lh + 28, true);
    const localMethod = view.getUint16(lh + 8, true);
    const method = entry.compressionMethod === 0 && localMethod !== 0 ? localMethod : entry.compressionMethod;
    const dataStart = lh + 30 + fnLen + exLen;
    const dataEnd = Math.min(bytes.length, dataStart + entry.compressedSize);
    const slice = bytes.subarray(dataStart, dataEnd);

    try {
      if (method === 0) {
        files.set(entry.name, decoder.decode(slice));
      } else if (method === 8 && typeof DecompressionStream !== "undefined") {
        const ds = new DecompressionStream("deflate-raw");
        const writer = ds.writable.getWriter();
        void writer.write(slice);
        void writer.close();
        const decompressed = await new Response(ds.readable).arrayBuffer();
        files.set(entry.name, decoder.decode(decompressed));
      }
    } catch {
      // Skip malformed entry gracefully
    }
  }

  return files;
}

export function parseCsvText(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < csv.length; i += 1) {
    const ch = csv[i]!;
    if (inQuotes) {
      if (ch === '"' && csv[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && csv[i + 1] === "\n") i += 1;
      row.push(cell);
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.slice(0, 500);
}

export async function parseXlsxPreview(
  buffer: ArrayBuffer,
): Promise<Array<{ sheetName: string; rows: string[][] }>> {
  const files = await readZipEntries(buffer);
  const parser = new DOMParser();

  // Shared strings table
  const sharedStrings: string[] = [];
  const ssXml = files.get("xl/sharedStrings.xml");
  if (ssXml) {
    const doc = parser.parseFromString(ssXml, "application/xml");
    const siNodes = doc.getElementsByTagName("si");
    for (let i = 0; i < siNodes.length; i += 1) {
      sharedStrings.push((siNodes[i]?.textContent ?? "").trim());
    }
  }

  // Sheet names
  const sheetNames: string[] = [];
  const wbXml = files.get("xl/workbook.xml");
  if (wbXml) {
    const wbDoc = parser.parseFromString(wbXml, "application/xml");
    const sheets = wbDoc.getElementsByTagName("sheet");
    for (let i = 0; i < sheets.length; i += 1) {
      sheetNames.push(sheets[i]?.getAttribute("name") || `Sheet ${i + 1}`);
    }
  }

  const sheetKeys = [...files.keys()]
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort();

  return sheetKeys.map((key, idx) => {
    const xml = files.get(key) ?? "";
    const doc = parser.parseFromString(xml, "application/xml");
    const rowNodes = doc.getElementsByTagName("row");
    const rows: string[][] = [];

    for (let r = 0; r < Math.min(rowNodes.length, 300); r += 1) {
      const cells = rowNodes[r]!.getElementsByTagName("c");
      const outRow: string[] = [];
      for (let c = 0; c < cells.length; c += 1) {
        const cell = cells[c]!;
        const type = cell.getAttribute("t");
        const vNode = cell.getElementsByTagName("v")[0];
        const isNode = cell.getElementsByTagName("is")[0];
        let val = "";
        if (type === "s" && vNode?.textContent) {
          const idxStr = Number(vNode.textContent);
          val = sharedStrings[idxStr] ?? vNode.textContent;
        } else if (isNode) {
          val = (isNode.textContent ?? "").trim();
        } else if (vNode) {
          val = (vNode.textContent ?? "").trim();
        }
        outRow.push(val);
      }
      if (outRow.some((x) => x !== "")) rows.push(outRow);
    }

    return {
      sheetName: sheetNames[idx] || `Sheet ${idx + 1}`,
      rows,
    };
  });
}

function queryXmlElements(doc: Document, prefixedTag: string, localName: string): Element[] {
  const prefixed = doc.getElementsByTagName(prefixedTag);
  if (prefixed.length > 0) return Array.from(prefixed);
  const byNs = doc.getElementsByTagNameNS("*", localName);
  if (byNs.length > 0) return Array.from(byNs);
  return Array.from(doc.getElementsByTagName(localName));
}

export async function parseDocxPreview(buffer: ArrayBuffer): Promise<string[]> {
  const files = await readZipEntries(buffer);
  const docXml = files.get("word/document.xml");
  if (!docXml) throw new Error("Missing word/document.xml");
  const doc = new DOMParser().parseFromString(docXml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new Error("Malformed DOCX XML content");
  }
  const pNodes = queryXmlElements(doc, "w:p", "p");
  const paragraphs: string[] = [];
  for (let i = 0; i < pNodes.length; i += 1) {
    const text = (pNodes[i]?.textContent ?? "").trim();
    if (text) paragraphs.push(text);
  }
  return paragraphs;
}

export async function parsePptxPreview(
  buffer: ArrayBuffer,
): Promise<Array<{ slideNo: number; lines: string[] }>> {
  const files = await readZipEntries(buffer);
  const slideKeys = [...files.keys()]
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)/)?.[1] ?? 0);
      const nb = Number(b.match(/slide(\d+)/)?.[1] ?? 0);
      return na - nb;
    });

  const parser = new DOMParser();
  return slideKeys.map((key, idx) => {
    const xml = files.get(key) ?? "";
    const doc = parser.parseFromString(xml, "application/xml");
    const pNodes = queryXmlElements(doc, "a:p", "p");
    const lines: string[] = [];
    for (let i = 0; i < pNodes.length; i += 1) {
      const txt = (pNodes[i]?.textContent ?? "").trim();
      if (txt) lines.push(txt);
    }
    return { slideNo: idx + 1, lines };
  });
}
