import type { EditorDocument } from "./story";

export function blockPreview(node: EditorDocument["content"][number]): string {
  let text: string;
  if (node.type === "paragraph" || node.type === "heading") {
    text = (node.content ?? []).map((part) => part.text).join("");
  } else if (node.type === "blockquote") {
    text = (node.content ?? []).map((line) => (line.content ?? []).map((part) => part.text).join("")).join(" ");
  } else {
    text = (node.content ?? []).map((item) => (item.content ?? []).map((line) => (line.content ?? []).map((part) => part.text).join("")).join(" ")).join(" ");
  }
  return text.trim().slice(0, 100) || "Empty block";
}
