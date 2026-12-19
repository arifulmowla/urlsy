"use client";

import posthog from "posthog-js";
import { analyticsAllowed } from "@/lib/browser-analytics";
import { usePathname } from "next/navigation";
import { ReactNode, useEffect, useRef } from "react";

export function PostHogProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    if (!posthog.__loaded || !analyticsAllowed() || !pathname || pathname.startsWith("/connect/chatgpt")) return;
    if (lastPath.current === pathname) return;
    posthog.capture("$pageview", { $current_url: window.location.origin + pathname });
    lastPath.current = pathname;
  }, [pathname]);

  return <>{children}</>;
}
