import { authenticityHeading, whyItMattersHeading } from "./story-headings";
import type { ArticleBlock } from "./repository";

export type StoryLayout = {
  /** A short "why it matters" section, shown at the top beside the summary. */
  matters: ArticleBlock[];
  body: ArticleBlock[];
  /** What we know about the sources, shown in its own box after the story. */
  confidence: ArticleBlock[];
};

const words = (blocks: ArticleBlock[]) =>
  blocks
    .flatMap((block) => ("parts" in block ? block.parts : []))
    .map((part) => part.text)
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;

const normalise = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[?:.]+$/, "");

/** Lifts a section, its heading left out, when it holds nothing but paragraphs. */
function lift(blocks: ArticleBlock[], matches: (heading: string) => boolean) {
  const start = blocks.findIndex(
    (block) => block.kind === "heading" && matches(normalise(block.text)),
  );
  if (start < 0) return undefined;
  const next = blocks.findIndex((block, index) => index > start && block.kind === "heading");
  const end = next < 0 ? blocks.length : next;
  const section = blocks.slice(start + 1, end);
  if (!section.length || section.some((block) => block.kind !== "paragraph")) return undefined;
  return { section, rest: [...blocks.slice(0, start), ...blocks.slice(end)] };
}

/**
 * Finds the two sections the story page shows in boxes. They are ordinary headings in the editor,
 * so an editor can add, change or remove them like any other text.
 */
export function layoutStory(blocks: ArticleBlock[]): StoryLayout {
  const confident = lift(blocks, (heading) => heading === normalise(authenticityHeading));
  const afterConfidence = confident?.rest ?? blocks;
  const why = lift(
    afterConfidence,
    (heading) => heading === normalise(whyItMattersHeading) || heading === "why it matters",
  );
  // Long sections, and a story that is nothing else, read better in place.
  const usable = why && words(why.section) <= 90 && why.rest.length > 0 ? why : undefined;
  return {
    matters: usable?.section ?? [],
    body: usable?.rest ?? afterConfidence,
    confidence: confident?.section ?? [],
  };
}
