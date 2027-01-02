"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MediaAsset } from "@/modules/media/contracts";

type ListedAsset = MediaAsset & { previewUrl: string };
type Props = {
  canReview: boolean;
  onSelect?: (asset: ListedAsset) => void;
  storyId?: string;
  compact?: boolean;
};

type MetadataForm = {
  alt: string;
  caption: string;
  sourceUrl: string;
  creator: string;
  copyrightOwner: string;
  credit: string;
  licence: string;
  usageRestrictions: string;
};

const emptyMetadata: MetadataForm = {
  alt: "",
  caption: "",
  sourceUrl: "",
  creator: "",
  copyrightOwner: "",
  credit: "",
  licence: "",
  usageRestrictions: "",
};

function formatBytes(value: number) {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value / 1024) + " KB";
}

export function NewsroomMediaLibrary({ canReview, onSelect, storyId, compact = false }: Props) {
  const [assets, setAssets] = useState<ListedAsset[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [visibility, setVisibility] = useState("");
  const [metadata, setMetadata] = useState(emptyMetadata);
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editMetadata, setEditMetadata] = useState<MetadataForm>(emptyMetadata);
  const uploadRequest = useRef<XMLHttpRequest | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("query", query.trim());
    if (status) params.set("approvalStatus", status);
    if (visibility) params.set("visibility", visibility);
    const response = await fetch(`/api/newsroom/media?${params}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.code ?? "MEDIA_LIBRARY_UNAVAILABLE");
    setAssets(result.assets as ListedAsset[]);
  }, [query, status, visibility]);

  useEffect(() => {
    let active = true;
    void fetch(
      `/api/newsroom/media?${new URLSearchParams({ ...(status ? { approvalStatus: status } : {}), ...(visibility ? { visibility } : {}), ...(query.trim() ? { query: query.trim() } : {}) })}`,
      { cache: "no-store" },
    )
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.code ?? "MEDIA_LIBRARY_UNAVAILABLE");
        if (active) setAssets(result.assets as ListedAsset[]);
      })
      .catch((error: unknown) => {
        if (active)
          setMessage(error instanceof Error ? error.message : "Media library unavailable.");
      });
    return () => {
      active = false;
    };
  }, [query, status, visibility]);

  async function upload() {
    if (!file || busy) return;
    setBusy(true);
    setProgress(0);
    setMessage("Preparing secure upload…");
    const data = new FormData();
    data.append("file", file);
    data.append("alt", metadata.alt);
    data.append("caption", metadata.caption);
    data.append("sourceUrl", metadata.sourceUrl);
    data.append("creator", metadata.creator);
    data.append("copyrightOwner", metadata.copyrightOwner);
    data.append("credit", metadata.credit);
    data.append("licence", metadata.licence);
    data.append("usageRestrictions", metadata.usageRestrictions);
    if (storyId) data.append("storyId", storyId);

    const xhr = new XMLHttpRequest();
    uploadRequest.current = xhr;
    xhr.open("POST", "/api/newsroom/media");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) setProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      const result = (() => {
        try {
          return JSON.parse(xhr.responseText) as { code?: string };
        } catch {
          return {};
        }
      })();
      if (xhr.status < 200 || xhr.status >= 300) {
        setMessage(result.code ?? `Upload failed (${xhr.status}).`);
      } else {
        setFile(null);
        setMetadata(emptyMetadata);
        setMessage("Upload complete. It stays private until you confirm we may use it.");
        void load();
      }
      uploadRequest.current = null;
      setBusy(false);
    };
    xhr.onerror = () => {
      setMessage("Upload interrupted. Retry when the connection is available.");
      uploadRequest.current = null;
      setBusy(false);
    };
    xhr.onabort = () => {
      setMessage("Upload cancelled. If it reached storage, it remains private until reviewed.");
      uploadRequest.current = null;
      setBusy(false);
    };
    xhr.send(data);
  }

  async function review(asset: ListedAsset, approved: boolean) {
    if (!reviewNote.trim()) {
      setMessage("First write what you checked.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/newsroom/media/${asset.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "review", approved, note: reviewNote }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? "MEDIA_REVIEW_FAILED");
      setReviewNote("");
      setMessage(
        approved
          ? "Saved. Readers see it only when its story is published."
          : "Rejected. It stays private.",
      );
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Media review failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveDetails(asset: ListedAsset) {
    setBusy(true);
    try {
      const response = await fetch(`/api/newsroom/media/${asset.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "details", ...editMetadata }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? "MEDIA_UPDATE_FAILED");
      setEditingId(null);
      setMessage("Media details saved. Any previous approval was reset for review.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Media update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function archive(asset: ListedAsset) {
    setBusy(true);
    try {
      const response = await fetch(`/api/newsroom/media/${asset.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "archive" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.code ?? "MEDIA_ARCHIVE_FAILED");
      setMessage("Archived. The file is kept.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not archive this asset.");
    } finally {
      setBusy(false);
    }
  }

  const input = (key: keyof MetadataForm, label: string, type = "text") => (
    <label>
      {label}
      <input
        type={type}
        value={metadata[key]}
        onChange={(event) => setMetadata((current) => ({ ...current, [key]: event.target.value }))}
      />
    </label>
  );

  return (
    <section className={`newsroom-media-library`} aria-label="Media library">
      <div className="newsroom-media-library-heading">
        {onSelect && <h2>Choose a picture</h2>}
        <p>New pictures stay private until you confirm we may use them.</p>
      </div>

      <details className="newsroom-media-upload">
        <summary>Upload a picture</summary>
        <div className="newsroom-media-upload-fields">
          <label className="newsroom-media-wide">
            Picture file
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <small>JPEG, PNG or WebP.</small>
          </label>
          {input("alt", "What the picture shows (for blind readers)")}
          {input("caption", "Caption")}
          {input("sourceUrl", "Where it comes from (link)", "url")}
          {input("creator", "Who made it")}
          {input("copyrightOwner", "Who owns it")}
          {input("credit", "Credit shown to readers")}
          {input("licence", "Licence or permission")}
          <label className="newsroom-media-wide">
            Limits on use
            <textarea
              rows={2}
              value={metadata.usageRestrictions}
              onChange={(event) =>
                setMetadata((current) => ({ ...current, usageRestrictions: event.target.value }))
              }
            />
          </label>
          <div className="newsroom-media-upload-actions newsroom-media-wide">
            <button type="button" disabled={!file || busy} onClick={() => void upload()}>
              {busy ? `Uploading ${progress}%` : "Upload"}
            </button>
            {busy && (
              <button type="button" onClick={() => uploadRequest.current?.abort()}>
                Cancel upload
              </button>
            )}
            {busy && <progress max={100} value={progress} aria-label="Upload progress" />}
          </div>
        </div>
      </details>

      <div className="newsroom-media-filters">
        <label>
          Search
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="File name, story or credit"
          />
        </label>
        <label>
          Permission
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All</option>
            <option value="pending">Not checked</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
        <label>
          Shown to readers
          <select value={visibility} onChange={(event) => setVisibility(event.target.value)}>
            <option value="">All</option>
            <option value="private">No</option>
            <option value="public">Yes</option>
          </select>
        </label>
      </div>

      <div className="newsroom-media-asset-grid">
        {assets.map((asset) => (
          <article className="newsroom-media-asset" key={asset.id}>
            <div className="newsroom-media-asset-image">
              {/* Authorized newsroom preview endpoint; never a direct bucket URL. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={asset.previewUrl} alt={asset.alt || "Private media preview"} />
            </div>
            <div className="newsroom-media-asset-body">
              <div className="newsroom-media-asset-heading">
                <strong title={asset.originalFilename}>{asset.originalFilename}</strong>
                <span data-status={asset.approvalStatus}>
                  {asset.approvalStatus === "pending"
                    ? "Not checked"
                    : asset.approvalStatus.replaceAll("_", " ")}
                </span>
              </div>
              <p>
                {asset.width} × {asset.height} · {formatBytes(asset.sizeBytes)}
              </p>
              <p>
                {asset.credit || "No credit saved"}
                {asset.licence ? ` · ${asset.licence}` : ""}
              </p>
              {asset.aiGenerated && (
                <p className="newsroom-media-ai-label">Made with AI. Check it before use.</p>
              )}
              {asset.reviewNote && <p>{asset.reviewNote}</p>}
              <div className="newsroom-media-asset-actions">
                {onSelect && (
                  <button type="button" disabled={busy} onClick={() => onSelect(asset)}>
                    {asset.approvalStatus === "approved" ? "Use this image" : "Add for review"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditingId(editingId === asset.id ? null : asset.id);
                    setEditMetadata({
                      alt: asset.alt,
                      caption: asset.caption ?? "",
                      sourceUrl: asset.sourceUrl ?? "",
                      creator: asset.creator ?? "",
                      copyrightOwner: asset.copyrightOwner ?? "",
                      credit: asset.credit ?? "",
                      licence: asset.licence ?? "",
                      usageRestrictions: asset.usageRestrictions ?? "",
                    });
                  }}
                >
                  Edit details
                </button>
                <button type="button" disabled={busy} onClick={() => void archive(asset)}>
                  Archive
                </button>
              </div>
              {editingId === asset.id && (
                <div className="newsroom-media-edit-form">
                  {Object.entries({
                    alt: "What the picture shows (for blind readers)",
                    caption: "Caption",
                    sourceUrl: "Where it comes from (link)",
                    creator: "Who made it",
                    copyrightOwner: "Who owns it",
                    credit: "Credit shown to readers",
                    licence: "Licence or permission",
                    usageRestrictions: "Limits on use",
                  }).map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <input
                        value={editMetadata[key as keyof MetadataForm]}
                        onChange={(event) =>
                          setEditMetadata((current) => ({ ...current, [key]: event.target.value }))
                        }
                      />
                    </label>
                  ))}
                  <button type="button" disabled={busy} onClick={() => void saveDetails(asset)}>
                    Save details
                  </button>
                </div>
              )}
              {canReview && asset.approvalStatus === "pending" && (
                <div className="newsroom-media-review">
                  <label>
                    What did you check?
                    <input
                      value={reviewNote}
                      onChange={(event) => setReviewNote(event.target.value)}
                      placeholder="For example: free to use, photo by the company"
                    />
                  </label>
                  <button type="button" disabled={busy} onClick={() => void review(asset, true)}>
                    We may use it
                  </button>
                  <button type="button" disabled={busy} onClick={() => void review(asset, false)}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
        {!assets.length && <p className="desk-empty">No pictures found.</p>}
      </div>
      <p className="newsroom-media-message" aria-live="polite">
        {message}
      </p>
    </section>
  );
}
