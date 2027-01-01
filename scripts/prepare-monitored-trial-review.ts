import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const folder = "/private/tmp/tsd-monitored-review";
async function main() {
  const trial = JSON.parse(await readFile("/private/tmp/tsd-owner-trial-3.json", "utf8"));
  if (
    trial.productionId !== "484874c6-5ba9-4bc8-bc31-f364e43324f2" ||
    !trial.draft?.sections?.length
  )
    throw new Error("TRIAL_INVALID");
  const image = await readFile("/private/tmp/tsd-ministry-cover-candidate.jpg");
  if (image[0] !== 255 || image[1] !== 216) throw new Error("IMAGE_INVALID");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await copyFile("/private/tmp/tsd-ministry-cover-candidate.jpg", folder + "/cover-candidate.jpg");
  const source =
    "https://ict.go.ke/index.php/kenya-strengthens-youth-capacity-cybersecurity-through-next-gen-simulation";
  const imageUrl = "https://ict.go.ke/sites/default/files/2026-12/9.jpg";
  const manifest = {
    productionId: trial.productionId,
    status: "private_review_only",
    draft: trial.draft,
    cover: {
      file: "cover-candidate.jpg",
      source,
      imageUrl,
      credit: "Ministry of Information, Communications and the Digital Economy (Kenya)",
      rightsStatus: "pending_permission",
      sha256: createHash("sha256").update(image).digest("hex"),
    },
    inlineMedia: [],
    publication: "disabled",
  };
  await writeFile(folder + "/review.json", JSON.stringify(manifest, null, 2), { mode: 0o600 });
  const markdown = [
    "# " + trial.draft.headline,
    trial.draft.standfirst,
    ...trial.draft.sections.map(
      (s: { heading?: string; text: string }) => "## " + (s.heading ?? "Section") + "\n\n" + s.text,
    ),
    "## Cover candidate",
    "![Private cover candidate](cover-candidate.jpg)",
    "Source: " + source,
    "Reuse permission pending. No additional distinct source images verified. No publication.",
  ].join("\n\n");
  await writeFile(folder + "/review.md", markdown, { mode: 0o600 });
  console.log(
    JSON.stringify({
      review: folder + "/review.md",
      manifest: folder + "/review.json",
      cover: folder + "/cover-candidate.jpg",
      status: manifest.status,
    }),
  );
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : "FAILED");
  process.exitCode = 1;
});
