import { publicMediaPath, type MediaAsset } from "@/modules/media/contracts";
import type { StoryInput } from "@/modules/newsroom/story";

/** Whether a source's picture is large and wide enough for a cover, and not a site's logo. */
export function suitsCover(url: string, width = 0, height = 0): boolean {
  if (/logo|favicon|placeholder|default[-_]?(image|share|og|social)/i.test(new URL(url).pathname))
    return false;
  const shape = width / height;
  return width >= 600 && shape >= 1.2 && shape <= 2.4;
}

/** Puts a picture after the first paragraph and keeps every citation on its own paragraph. */
export function withSourcePicture(story: StoryInput, asset: MediaAsset): StoryInput {
  const first = story.document.content.findIndex((block) => block.type === "paragraph");
  const position = first + 1;
  const content = [...story.document.content];
  content.splice(position, 0, {
    type: "image",
    attrs: {
      mediaAssetId: asset.id,
      src: publicMediaPath(asset.id),
      alt: asset.alt,
      width: asset.width!,
      height: asset.height!,
      caption: asset.caption || asset.alt,
      credit: asset.credit!,
    },
  });
  return {
    ...story,
    document: { type: "doc", content },
    citations: story.citations.map((citation) =>
      citation.blockIndex >= position
        ? { ...citation, blockIndex: citation.blockIndex + 1 }
        : citation,
    ),
  };
}
