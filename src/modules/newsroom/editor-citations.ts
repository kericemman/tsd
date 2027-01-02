import type { Transaction } from "@tiptap/pm/state";
import type { StoryInput } from "./story";

/**
 * A citation points at a block by its position in the story. After an edit, this moves each one to
 * where its block is now, and drops the ones whose block was deleted.
 */
export function moveCitations(
  citations: StoryInput["citations"],
  transactions: readonly Pick<Transaction, "before" | "doc" | "mapping">[],
): StoryInput["citations"] {
  let current = citations;
  for (const { before, doc, mapping } of transactions) {
    if (!mapping.maps.length) continue;
    const starts: number[] = [];
    before.forEach((_node, offset) => void starts.push(offset));
    const seen = new Set<string>();
    current = current.flatMap((citation) => {
      const start = starts[citation.blockIndex];
      if (start === undefined) return [citation];
      const end = start + before.child(citation.blockIndex).nodeSize;
      // Follow the block's first character; text typed before the block pushes it along.
      const from = mapping.map(start, 1);
      const to = mapping.map(end, -1);
      if (to <= from) return [];
      const blockIndex = doc.resolve(from).index(0);
      const key = `${blockIndex}:${citation.sourceId}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [blockIndex === citation.blockIndex ? citation : { ...citation, blockIndex }];
    });
  }
  return current;
}
