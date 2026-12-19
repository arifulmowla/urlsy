"use client";

import { useState, useSyncExternalStore } from "react";
import { analyticsAllowed } from "@/lib/browser-analytics";

const subscribe = () => () => {};

export function CookieChoice() {
  const allowed = useSyncExternalStore(subscribe, analyticsAllowed, () => false);
  const [failed, setFailed] = useState(false);
  function choose(value: "yes" | "no") {
    try {
      localStorage.setItem("urlsy.analytics", value);
      location.reload();
    } catch { setFailed(true); }
  }
  return <div className="space-y-3">
    <p role="status">Optional analytics are {allowed ? "on" : "off"}.</p>
    <div className="flex flex-wrap gap-3">
      <button className="brutal-btn brutal-btn-md brutal-btn-secondary" onClick={() => choose("yes")}>Allow analytics</button>
      <button className="brutal-btn brutal-btn-md brutal-btn-secondary" onClick={() => choose("no")}>Decline analytics</button>
    </div>
    {failed && <p role="alert">Your browser blocked saving this choice. Check site storage settings.</p>}
  </div>;
}
