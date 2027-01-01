import { Node, mergeAttributes } from "@tiptap/core";

export const TsdMediaImage = Node.create({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      mediaAssetId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-tsd-media-id"),
      },
      src: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-tsd-media-src"),
      },
      alt: {
        default: "",
        parseHTML: (element) => element.querySelector("img")?.getAttribute("alt") ?? "",
      },
      width: {
        default: null,
        parseHTML: (element) => Number(element.querySelector("img")?.getAttribute("width")) || null,
      },
      height: {
        default: null,
        parseHTML: (element) =>
          Number(element.querySelector("img")?.getAttribute("height")) || null,
      },
      caption: {
        default: "",
        parseHTML: (element) => element.querySelector("figcaption")?.textContent ?? "",
      },
      credit: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-tsd-credit") ?? "",
      },
    };
  },

  parseHTML() {
    return [{ tag: "figure[data-tsd-media-id]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const assetId = String(node.attrs.mediaAssetId ?? "");
    const previewSrc = assetId ? `/api/newsroom/media/${assetId}/preview` : "";
    return [
      "figure",
      mergeAttributes(HTMLAttributes, {
        "data-tsd-media-id": assetId,
        "data-tsd-media-src": node.attrs.src,
        "data-tsd-credit": node.attrs.credit,
        class: "newsroom-inline-media",
      }),
      [
        "img",
        {
          src: previewSrc,
          alt: node.attrs.alt,
          width: node.attrs.width,
          height: node.attrs.height,
        },
      ],
      ["figcaption", {}, node.attrs.caption],
    ];
  },
});
