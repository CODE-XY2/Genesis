import type { ExtractedTextBlock, IngestLocator } from "@genesis/contracts";
import { sha256Hex } from "@genesis/shared";

export interface GeneratedChunk {
  chunkIndex: number;
  contentText: string;
  tokenCount: number;
  contentHash: string;
  locatorLabel: string;
  locatorJson: IngestLocator;
  blockType: ExtractedTextBlock["block_type"];
}

export function estimateTokenCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words * 1.33));
}

function splitTextToBudget(text: string, maxChars: number): string[] {
  const clean = text.trim();
  if (clean.length <= maxChars) return [clean];

  const pieces: string[] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    let end = Math.min(clean.length, cursor + maxChars);
    if (end < clean.length) {
      const nlBreak = clean.lastIndexOf("\n", end);
      const spBreak = clean.lastIndexOf(" ", end);
      if (nlBreak > cursor + Math.floor(maxChars * 0.4)) end = nlBreak;
      else if (spBreak > cursor + Math.floor(maxChars * 0.4)) end = spBreak;
    }
    const piece = clean.slice(cursor, end).trim();
    if (piece) pieces.push(piece);
    cursor = Math.max(end + 1, cursor + 1);
  }
  return pieces;
}

/**
 * Splits structured extractor blocks by structural boundary and token budget (~350 tokens / 1400 chars),
 * preserving immutable locators and deterministic SHA-256 content hashes.
 */
export function buildStructuralChunks(
  blocks: ExtractedTextBlock[],
  maxCharsPerChunk = 1400,
): GeneratedChunk[] {
  const chunks: GeneratedChunk[] = [];
  let nextIndex = 0;

  for (const block of blocks) {
    const contentWithUncertainty = block.uncertainty
      ? `[Uncertainty: ${block.uncertainty}]\n${block.content}`
      : block.content;
    const segments = splitTextToBudget(contentWithUncertainty, maxCharsPerChunk);

    for (let partIdx = 0; partIdx < segments.length; partIdx += 1) {
      const text = segments[partIdx]!;
      const label =
        segments.length > 1
          ? `${block.locator.label} (part ${partIdx + 1}/${segments.length})`
          : block.locator.label;

      chunks.push({
        chunkIndex: nextIndex,
        contentText: text,
        tokenCount: estimateTokenCount(text),
        contentHash: sha256Hex(`${nextIndex}:${label}:${text}`),
        locatorLabel: label,
        locatorJson: {
          ...block.locator,
          label,
        },
        blockType: block.block_type,
      });
      nextIndex += 1;
    }
  }

  return chunks;
}
