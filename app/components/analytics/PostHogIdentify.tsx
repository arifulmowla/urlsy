"use client";

import posthog from "posthog-js";
import { analyticsAllowed } from "@/lib/browser-analytics";
import { useEffect, useRef } from "react";

type PostHogIdentifyProps = {
  userId: string;
  email?: string | null;
  name?: string | null;
};

export function PostHogIdentify({ userId, email, name }: PostHogIdentifyProps) {
  const identifiedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!posthog.__loaded || !analyticsAllowed()) return;
    if (!userId || identifiedRef.current === userId) return;

    posthog.identify(userId, {
      ...(email ? { email } : {}),
      ...(name ? { name } : {}),
    });
    identifiedRef.current = userId;
  }, [userId, email, name]);

  return null;
}
