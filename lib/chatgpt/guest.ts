import { normalizeUrl } from "@/lib/url";

export const guestPath = "/connect/chatgpt/guest";
export const guestLimit = 3;

// Shared by the tool, the review screen and the final shortening request.
export function guestDestination(input: string) {
  const raw = input.trim();
  if (raw.length > 2048 || /^[a-z][\w+.-]*:(?!\/\/)/i.test(raw)) return null;
  const result = normalizeUrl(raw);
  if (!result.ok || result.url.length > 2048) return null;
  const url = new URL(result.url);
  return url.username || url.password ? null : url.href;
}
