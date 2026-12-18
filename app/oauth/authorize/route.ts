import { NextResponse } from "next/server";
import { config, cookieName, parseAuthorization, seal } from "@/lib/chatgpt/oauth";
import { json } from "@/lib/chatgpt/http";

export async function GET(request: Request) {
  const c = config();
  if (!c) return json({ error: "disabled" }, 404);
  const input = parseAuthorization(new URL(request.url).searchParams, c);
  if (!input) return json({ error: "invalid_request" }, 400);
  // Keep the authorization parameters out of the login URL and page analytics.
  const response = NextResponse.redirect(c.issuer + "/connect/chatgpt", 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.set(cookieName, await seal(input, c), {
    path: "/", secure: true, httpOnly: true, sameSite: "lax", maxAge: 600,
  });
  return response;
}
