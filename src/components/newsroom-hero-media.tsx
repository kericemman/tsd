import { useState } from "react";
import type { StoryInput } from "@/modules/newsroom/story";
import type { MediaAsset } from "@/modules/media/contracts";
import { publicMediaPath } from "@/modules/media/contracts";
import { NewsroomMediaLibrary } from "./newsroom-media-library";

type Hero = NonNullable<StoryInput["hero"]>;

export function NewsroomHeroMedia({
  hero,
  canWrite,
  canApprove,
  storyId,
  onChange,
}: {
  hero?: Hero;
  canWrite: boolean;
  canApprove: boolean;
  storyId?: string;
  onChange: (hero?: Hero) => void;
}) {
  const [newImageUrl, setNewImageUrl] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);
  const update = <K extends keyof Hero>(key: K, value: Hero[K]) =>
    hero && onChange({ ...hero, [key]: value });
  const candidateUrl = (() => {
    try {
      const url = new URL(newImageUrl);
      return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
    } catch {
      return "";
    }
  })();
  return (
    <section className="newsroom-media-fields" aria-label="Cover picture">
      <div className="newsroom-field-row">
        <div>
          <h2>Cover picture</h2>
          <p className="newsroom-note">Use a picture you own or have permission to use.</p>
        </div>
        {canWrite && hero && (
          <button type="button" onClick={() => onChange(undefined)}>
            Remove picture
          </button>
        )}
      </div>
      <div className="newsroom-media-preview">
        {hero ? (
          // External editorial assets are reviewed before publication; this is a private preview.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={hero.mediaAssetId ? `/api/newsroom/media/${hero.mediaAssetId}/preview` : hero.src}
            alt={hero.alt || "Cover picture"}
          />
        ) : (
          <p>No cover picture yet</p>
        )}
      </div>
      {!hero && canWrite && (
        <div className="newsroom-field-row">
          <label>
            Link to a picture
            <input
              type="url"
              value={newImageUrl}
              onChange={(event) => setNewImageUrl(event.target.value)}
              placeholder="https://example.com/image.jpg"
            />
          </label>
          <button
            type="button"
            disabled={!candidateUrl}
            onClick={() => {
              onChange({
                src: candidateUrl,
                originUrl: candidateUrl,
                alt: "Description pending",
                width: 1200,
                height: 675,
                caption: "Caption pending",
                credit: "Credit pending",
                rightsStatus: "pending",
              });
              setNewImageUrl("");
            }}
          >
            Add picture from the web
          </button>
        </div>
      )}
      {canWrite && (
        <div className="newsroom-media-picker-actions">
          <button type="button" onClick={() => setLibraryOpen((open) => !open)}>
            {libraryOpen ? "Close" : "Choose from Pictures"}
          </button>
        </div>
      )}
      {libraryOpen && canWrite && (
        <NewsroomMediaLibrary
          compact
          canReview={canApprove}
          storyId={storyId}
          onSelect={(asset: MediaAsset) => {
            const source = asset.sourceUrl ?? "https://techstoriesdaily.com";
            onChange({
              src: publicMediaPath(asset.id),
              mediaAssetId: asset.id,
              alt: asset.alt || "Description pending",
              width: asset.width ?? 1200,
              height: asset.height ?? 675,
              caption: asset.caption || asset.originalFilename,
              credit: asset.credit || "Credit pending",
              rightsStatus:
                canApprove && asset.approvalStatus === "approved" ? "approved" : "pending",
              originUrl: source,
              creator: asset.creator || asset.copyrightOwner || "Tech Stories Daily",
              licence: asset.licence || "Review required",
              verificationNote:
                asset.reviewNote || "Confirm the source, licence and publication context.",
              generated: asset.aiGenerated,
            });
            setLibraryOpen(false);
          }}
        />
      )}
      {hero && (
        <details open={hero.rightsStatus !== "approved" || undefined}>
          <summary>
            Credit and rights:{" "}
            {hero.rightsStatus === "approved" ? "approved" : `${hero.rightsStatus}, needs a check`}
          </summary>
          <div className="newsroom-media-grid">
            <label>
              Link to a picture
              <input
                type="url"
                disabled={!canWrite}
                value={hero.src}
                onChange={(event) => update("src", event.target.value)}
              />
            </label>
            <label>
              Original source URL
              <input
                type="url"
                disabled={!canWrite}
                value={hero.originUrl ?? ""}
                onChange={(event) => update("originUrl", event.target.value)}
              />
            </label>
            <label>
              Alt text
              <input
                disabled={!canWrite}
                value={hero.alt}
                onChange={(event) => update("alt", event.target.value)}
              />
            </label>
            <label>
              Caption
              <input
                disabled={!canWrite}
                value={hero.caption}
                onChange={(event) => update("caption", event.target.value)}
              />
            </label>
            <label>
              Creator
              <input
                disabled={!canWrite}
                value={hero.creator ?? ""}
                onChange={(event) => update("creator", event.target.value)}
              />
            </label>
            <label>
              Credit line
              <input
                disabled={!canWrite}
                value={hero.credit}
                onChange={(event) => update("credit", event.target.value)}
              />
            </label>
            <label>
              Licence or permission
              <input
                disabled={!canWrite}
                value={hero.licence ?? ""}
                onChange={(event) => update("licence", event.target.value)}
              />
            </label>
            <label>
              Rights status
              <select
                disabled={!canWrite || !canApprove}
                value={hero.rightsStatus}
                onChange={(event) =>
                  update("rightsStatus", event.target.value as Hero["rightsStatus"])
                }
              >
                <option value="pending">Pending review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="expired">Expired</option>
              </select>
            </label>
            <label>
              Width (px)
              <input
                type="number"
                min="1"
                disabled={!canWrite}
                value={hero.width}
                onChange={(event) => update("width", Number(event.target.value))}
              />
            </label>
            <label>
              Height (px)
              <input
                type="number"
                min="1"
                disabled={!canWrite}
                value={hero.height}
                onChange={(event) => update("height", Number(event.target.value))}
              />
            </label>
            <label className="newsroom-media-wide">
              Verification note
              <textarea
                rows={2}
                disabled={!canWrite}
                value={hero.verificationNote ?? ""}
                onChange={(event) => update("verificationNote", event.target.value)}
                placeholder="How was this image's origin and context verified?"
              />
            </label>
            <label className="newsroom-media-check">
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={hero.generated ?? false}
                onChange={(event) => update("generated", event.target.checked)}
              />{" "}
              Conceptual or generated art
            </label>
            {hero.generated && (
              <p className="newsroom-note newsroom-media-wide">
                Label the public caption as an illustration or conceptual image. Do not present it
                as event photography.
              </p>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
