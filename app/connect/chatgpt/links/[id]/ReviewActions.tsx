"use client";

import { useState } from "react";

const errors: Record<string, string> = {
  alias_taken: "This alias is taken. Ask ChatGPT to prepare a different one.",
  free_limit_reached: "You’ve reached your active link limit.",
  invalid_expires_at: "The link expiry has passed. Request a later time.",
  pro_required: "Your current plan doesn’t support this alias or expiry.",
  not_found: "This request expired or is no longer available.",
  unauthorized: "Sign in again and reopen this request.",
};

export function ReviewActions({ id, validUntil }: { id: string; validUntil: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");

  async function submit(cancel: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/links", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatGptDraftId: id, ...(cancel ? { cancel: true } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) setError(errors[data.error] ?? "Couldn’t confirm the request. Check your dashboard before retrying.");
      else setResult(data.status === "cancelled" ? "Request cancelled." : "Short link created — " + data.shortUrl);
    } catch {
      setError("Connection interrupted. Refresh to check the result.");
    } finally { setBusy(false); }
  }

  if (result) return <p role="status" className="brutal-card brutal-card-hero break-all font-bold">{result}</p>;
  return <div className="grid gap-3">
    <p className="text-sm">Anyone with the short link can follow it. Confirm by {validUntil}.</p>
    {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
    <button className="brutal-btn brutal-btn-md brutal-btn-accent focus-ring" disabled={busy}
      onClick={() => submit(false)}>Create public link</button>
    <button className="brutal-btn brutal-btn-md brutal-btn-secondary focus-ring" disabled={busy}
      onClick={() => submit(true)}>Cancel request</button>
  </div>;
}
