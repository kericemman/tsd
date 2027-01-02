"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { notify, send, useAction } from "@/components/newsroom-action";
import { actionMessage } from "@/modules/newsroom/action-messages";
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
  const { busy, act } = useAction();
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editMetadata, setEditMetadata] = useState<MetadataForm>(emptyMetadata);
  const uploadRequest = useRef<XMLHttpRequest | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams();
      if (query.trim()) params.set("query", query.trim());
      if (status) params.set("approvalStatus", status);
      if (visibility) params.set("visibility", visibility);
      try {
        const response = await fetch(`/api/newsroom/media?${params}`, {
          cache: "no-store",
          signal,
        });
        const result = (await response.json().catch(() => ({}))) as {
          assets?: ListedAsset[];
          code?: string;
        };
        if (response.ok && result.assets) setAssets(result.assets);
        else notify("error", actionMessage(result.code, response.status));
      } catch {
        if (signal?.aborted) return;
        notify("error", "The pictures could not be loaded. Check your internet, then reload.");
      }
      setLoading(false);
    },
    [query, status, visibility],
  );

  useEffect(() => {
    const search = new AbortController();
    // A short wait, so that typing a word does not search for every letter.
    const timer = window.setTimeout(() => void load(search.signal), 250);
    return () => {
      window.clearTimeout(timer);
      search.abort();
    };
  }, [load]);

  function upload() {
    if (!file) return;
    void act(async () => {
      setProgress(0);
      const data = new FormData();
      data.append("file", file);
      for (const [key, value] of Object.entries(metadata)) data.append(key, value);
      if (storyId) data.append("storyId", storyId);
      // Only this older kind of request can report how much of the file was sent.
      const xhr = new XMLHttpRequest();
      uploadRequest.current = xhr;
      setUploading(true);
      try {
        await new Promise<void>((resolve, reject) => {
          xhr.open("POST", "/api/newsroom/media");
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) setProgress(Math.round((event.loaded / event.total) * 100));
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) return resolve();
            let code: string | undefined;
            try {
              code = (JSON.parse(xhr.responseText) as { code?: string }).code;
            } catch {
              // No usable answer; the status is explained instead.
            }
            reject(new Error(actionMessage(code, xhr.status)));
          };
          xhr.onerror = () =>
            reject(new Error("The upload was cut off. Check your internet and try again."));
          xhr.onabort = () => reject(new Error("You stopped the upload."));
          xhr.send(data);
        });
      } finally {
        uploadRequest.current = null;
        setUploading(false);
      }
      setFile(null);
      setMetadata(emptyMetadata);
      await load();
      return "Uploaded. It stays private until you confirm we may use it.";
    });
  }

  function review(asset: ListedAsset, approved: boolean) {
    if (!reviewNote.trim()) {
      notify("error", "First write what you checked.");
      return;
    }
    void act(async () => {
      await send(`/api/newsroom/media/${asset.id}`, { type: "review", approved, note: reviewNote });
      setReviewNote("");
      await load();
      return approved
        ? "Saved. Readers see it only when its story is published."
        : "Rejected. It stays private.";
    });
  }

  const saveDetails = (asset: ListedAsset) =>
    void act(async () => {
      await send(
        `/api/newsroom/media/${asset.id}`,
        { type: "details", ...editMetadata },
        { method: "PATCH" },
      );
      setEditingId(null);
      await load();
      return "Saved. Confirm again that we may use this picture.";
    });

  const archive = (asset: ListedAsset) =>
    void act(async () => {
      await send(`/api/newsroom/media/${asset.id}`, { type: "archive" });
      await load();
      return "Archived. The file is kept.";
    });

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
            <button type="button" disabled={!file || busy} onClick={upload}>
              {uploading ? `Uploading ${progress}%` : "Upload"}
            </button>
            {uploading && (
              <button type="button" onClick={() => uploadRequest.current?.abort()}>
                Cancel upload
              </button>
            )}
            {uploading && <progress max={100} value={progress} aria-label="Upload progress" />}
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
                <button type="button" disabled={busy} onClick={() => archive(asset)}>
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
                  <button type="button" disabled={busy} onClick={() => saveDetails(asset)}>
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
                  <button type="button" disabled={busy} onClick={() => review(asset, true)}>
                    We may use it
                  </button>
                  <button type="button" disabled={busy} onClick={() => review(asset, false)}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
        {!assets.length && (
          <p className="desk-empty">{loading ? "Loading pictures…" : "No pictures found."}</p>
        )}
      </div>
    </section>
  );
}
