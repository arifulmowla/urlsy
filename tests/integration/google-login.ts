import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { LoginTicket, OAuth2Client, type TokenPayload } from "google-auth-library";
import { POST } from "@/app/api/auth/mobile/route";

// Replace Google's network verification only. Use real route, Prisma, Auth.js
// adapter and URLsy token signing, with no external credentials or requests.
export function google(t: TestContext) {
  process.env.GOOGLE_IOS_CLIENT_ID = "ios-test";
  t.mock.method(OAuth2Client.prototype, "verifyIdToken", async ({ idToken, audience }: { idToken: string; audience: string[] }) => {
    assert.ok(audience.includes("ios-test"));
    if (idToken === "invalid") throw Error("Rejected by provider");
    return new LoginTicket("", JSON.parse(idToken));
  });
  return (claims: Partial<TokenPayload> | null) => POST(new NextRequest("https://urlsy.test/api/auth/mobile", {
    method: "POST",
    body: JSON.stringify({ provider: "google", idToken: claims ? JSON.stringify({
      email_verified: true, aud: "ios-test", iss: "https://accounts.google.com", ...claims,
    }) : "invalid" }),
  }));
}
