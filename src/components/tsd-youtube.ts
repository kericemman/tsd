import { Node } from "@tiptap/core";

export const TsdYoutube = Node.create({
  name: "youtube",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      videoId: { default: "" },
      title: { default: "" },
      attribution: { default: "" },
    };
  },
  renderHTML({ node }) {
    return [
      "figure",
      { class: "newsroom-inline-media" },
      [
        "a",
        {
          href: `https://www.youtube.com/watch?v=${encodeURIComponent(node.attrs.videoId)}`,
          target: "_blank",
          rel: "noopener noreferrer",
        },
        String(node.attrs.title),
      ],
      ["figcaption", {}, String(node.attrs.attribution)],
    ];
  },
});
