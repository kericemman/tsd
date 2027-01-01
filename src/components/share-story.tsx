"use client";

import { useState } from "react";

export function ShareStory({ url, headline }: { url: string; headline: string }) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied");
    } catch {
      setMessage("Copy the link from your browser's address bar");
    }
  }
  return (
    <div className="share-story">
      <button type="button" onClick={copy}>
        Copy link
      </button>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(`${headline} ${url}`)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Share on WhatsApp
      </a>
      <span role="status">{message}</span>
    </div>
  );
}
