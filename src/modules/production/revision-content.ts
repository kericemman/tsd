import type { StoryInput, StoryRecord } from "@/modules/newsroom/story";

/** Keep approved media blocks in their relative positions when replacing prose. */
export function preserveRevisionMedia(input: StoryInput, previous: StoryRecord): StoryInput {
  const content = [...input.document.content];
  const citations = input.citations.map((citation) => ({ ...citation }));
  let textBefore = 0;
  let inserted = 0;
  previous.document.content.forEach((block) => {
    if (block.type !== "image" && block.type !== "youtube") {
      textBefore++;
      return;
    }
    const index = Math.min(textBefore + inserted, content.length);
    content.splice(index, 0, block);
    citations.forEach((citation) => {
      if (citation.blockIndex >= index) citation.blockIndex++;
    });
    inserted++;
  });
  return {
    ...input,
    slug: previous.slug,
    document: { type: "doc", content },
    citations,
    ...(previous.hero ? { hero: previous.hero } : {}),
  };
}
