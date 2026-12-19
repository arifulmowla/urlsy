import posthog from "posthog-js";
import { analyticsAllowed } from "@/lib/browser-analytics";

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
if (key && analyticsAllowed() && !location.pathname.startsWith("/connect/chatgpt")) posthog.init(key, {
  api_host: "/ingest",
  ui_host: "https://eu.posthog.com",
  defaults: "2026-01-30",
  capture_pageview: false,
  persistence: "memory",
  autocapture: false,
  disable_session_recording: true,
  capture_pageleave: false,
  before_send: event => analyticsAllowed() && !location.pathname.startsWith("/connect/chatgpt") ? event : null,
  debug: process.env.NODE_ENV === "development",
});

window.addEventListener("storage", event => {
  if (event.key === "urlsy.analytics" || event.key === null) {
    if (!analyticsAllowed() && posthog.__loaded) posthog.opt_out_capturing();
  }
});
