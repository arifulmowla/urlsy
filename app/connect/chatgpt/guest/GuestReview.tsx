"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { guestDestination, guestLimit } from "@/lib/chatgpt/guest";

export function GuestReview() {
  const router = useRouter();
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [short, setShort] = useState("");
  useEffect(() => {
    function review() {
      if (!location.hash) return;
      const url = guestDestination(new URLSearchParams(location.hash.slice(1)).get("url") ?? "");
      history.replaceState(history.state, "", location.pathname);
      setShort("");
      setTarget(url ?? "");
      setError(url ? "" : "Invalid destination. Request a new review in ChatGPT.");
    }
    review();
    window.addEventListener("hashchange", review);
    return () => window.removeEventListener("hashchange", review);
  }, []);

  async function create() {
    if (!target || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/shorten", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: target, source: "chatgpt_guest" }),
      });
      if (response.status === 429) return setError("Guest limit reached. Try again after midnight UTC.");
      if (response.status === 403) return setError("Open the review in a signed-out browser.");
      if (!response.ok) throw Error();
      const { shortUrl } = await response.json();
      setShort(shortUrl);
      setTarget("");
      router.refresh();
    } catch {
      setError("Couldn’t confirm creation. Refresh and check your recent links before trying again.");
    } finally { setBusy(false); }
  }

  if (short) return <p role="status" className="brutal-card brutal-card-hero mt-4 break-all font-bold">
    Short link created — <a className="underline" href={short} rel="noreferrer">{short}</a>
  </p>;
  return <div className="mt-4 grid gap-3">
    {error && <p role="alert" className="font-bold text-red-700">{error}</p>}
    {target && <>
      <h2 className="font-bold">Review the destination</h2>
      <p dir="ltr" className="break-all border-2 border-black bg-[var(--surface-2)] p-3 font-mono text-sm">{target}</p>
      <p className="text-sm">Anyone with the short link can follow it. Keep private details out of the URL.
        Guests can make up to {guestLimit} requests per IP address each day, resetting at midnight UTC.</p>
      <button className="brutal-btn brutal-btn-md brutal-btn-accent focus-ring" disabled={busy}
        onClick={create}>Create public link</button>
      <button className="brutal-btn brutal-btn-md brutal-btn-secondary focus-ring" disabled={busy}
        onClick={() => { setTarget(""); setError(""); }}>Cancel request</button>
    </>}
  </div>;
}
