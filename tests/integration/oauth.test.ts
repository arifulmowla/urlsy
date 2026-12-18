import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { google } from "./google-login";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { db } from "@/lib/db";
import { signAccessToken } from "@/lib/auth-token";
import { config, parseAuthorization, decide, seal, unseal } from "@/lib/chatgpt/oauth";
import { POST as token } from "@/app/oauth/token/route";
import { POST as delegate } from "@/app/oauth/delegate/route";
import { NextRequest, NextResponse } from "next/server";
import { GET as list, POST as create } from "@/app/api/links/route";
import { GET as detail } from "@/app/api/analytics/link/[id]/route";
import { GET as me } from "@/app/api/me/route";
import { GET as metadata } from "@/app/.well-known/oauth-authorization-server/route";


test.before(() => {
  assert.match(process.env.DATABASE_URL ?? "", /^postgresql:\/\/urlsy_test@localhost\/postgres\?host=\/tmp\/urlsy-test\.\w+$/);
});

const origin = "https://urlsy.test";
const audience = "https://mcp.urlsy.test/mcp";
const redirect_uri = "https://chatgpt.com/connector_platform_oauth_redirect";
const client_id = "test-client";
const client_secret = process.env.URLSY_CHATGPT_CLIENT_SECRET!;
const verifier = "A".repeat(64);
const params = {
  redirect_uri, client_id, resource: audience, scope: "links:read analytics:read",
  state: "state-123", response_type: "code", code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
};
function exchange(values: Record<string, string>) {
  return token(new Request(origin + "/oauth/token", {
    method: "POST", body: new URLSearchParams({ client_id, client_secret, resource: audience, ...values }),
  }));
}
function credentials(token: string, secret = process.env.URLSY_MCP_EXCHANGE_SECRET) {
  return delegate(new Request(origin + "/oauth/delegate", {
    method: "POST", headers: { authorization: "Bearer " + secret },
    body: new URLSearchParams({ token, resource: audience }),
  }));
}
function api(token: string, path = "/api/links", method = "GET") {
  return new NextRequest(origin + path, { method, headers: { authorization: "Bearer " + token } });
}

test("discovery is opt-in and authorization rejects untrusted input", async () => {
  process.env.URLSY_CHATGPT_ENABLED = "false";
  assert.equal(metadata().status, 404);
  assert.equal((await credentials("fake")).status, 404);
  process.env.URLSY_CHATGPT_ENABLED = "true";
  assert.equal((await metadata().json()).issuer, origin);

  for (const change of [
    { client_id: "other" }, { redirect_uri: redirect_uri + ".evil" }, { resource: origin },
    { code_challenge_method: "plain" }, { scope: "links:write" }, { state: "" },
  ]) assert.equal(parseAuthorization(new URLSearchParams({ ...params, ...change }), config()!), null);
  const challenge = await credentials(await signAccessToken({ userId: "alice" }));
  assert.equal(challenge.status, 401);

});

test("consent, PKCE, atomic exchange, ownership, rotation and disconnect", async () => {
  await db.user.createMany({ data: [{ id: "alice" }, { id: "bob" }] });
  await db.link.createMany({ data: ["alice", "bob"].map(ownerUserId => ({
    id: ownerUserId, code: ownerUserId, targetUrl: "https://example.org/" + ownerUserId, ownerUserId,
  })) });
  const cfg = config()!;
  const input = parseAuthorization(new URLSearchParams(params), cfg)!;
  const cookie = await seal(input, cfg);
  assert.equal(await unseal("x" + cookie, cfg), null);
  const pending = (await unseal(cookie, cfg))!;
  const denied = await decide(pending, "alice", false, cfg);
  assert.equal(denied.searchParams.get("error"), "access_denied");
  assert.equal(denied.searchParams.get("iss"), origin);
  assert.equal(await db.chatGptGrant.count({ where: { userId: "alice" } }), 0);
  const callback = await decide(pending, "alice", true, cfg);
  assert.equal(callback.searchParams.get("state"), params.state);
  assert.equal(callback.searchParams.get("iss"), origin);
  const code = callback.searchParams.get("code")!;
  const fields = { code, redirect_uri, code_verifier: verifier, grant_type: "authorization_code" };
  for (const change of [{ code_verifier: "B".repeat(64) }, { resource: origin }, { redirect_uri: origin }]) {
    assert.equal((await exchange({ ...fields, ...change } as Record<string, string>)).status, 400);
  }
  assert.equal((await exchange({ ...fields, client_secret: "wrong" })).status, 401);
  const results = await Promise.all([exchange(fields), exchange(fields)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  const first = await results.find(r => r.ok)!.json();
  const stored = JSON.stringify(await db.chatGptGrant.findMany());
  for (const secret of [code, first.access_token, first.refresh_token]) assert.ok(!stored.includes(secret));
  assert.equal((await credentials(first.access_token, "wrong")).status, 401);
  assert.equal((await list(api(first.access_token))).status, 401);
  const delegated = (await (await credentials(first.access_token)).json()).access_token;
  const result = await (await list(api(delegated))).json();
  assert.deepEqual(result.links.map((link: { code: string }) => link.code), ["alice"]);
  assert.equal((await me(api(delegated, "/api/me"))).status, 401);
  assert.equal((await create(api(delegated, "/api/links", "POST"))).status, 401);
  const analytics = () => detail(api(delegated, "/api/analytics/link/bob"), { params: Promise.resolve({ id: "bob" }) });
  assert.equal((await analytics()).status, 402);
  await db.user.update({ where: { id: "alice" }, data: { planTier: "PRO" } });
  assert.equal((await analytics()).status, 404);
  assert.equal((await detail(api(delegated, "/api/analytics/link/alice"), { params: Promise.resolve({ id: "alice" }) })).status, 200);
  const refresh = { grant_type: "refresh_token", refresh_token: first.refresh_token };
  const second = await (await exchange(refresh)).json();
  assert.equal((await exchange(refresh)).status, 400);
  assert.equal((await credentials(first.access_token)).status, 401);
  assert.equal((await credentials(second.access_token)).status, 200);
  assert.equal((await list(api(delegated))).status, 401);
  const { disconnect } = await import("@/lib/chatgpt/oauth");
  await disconnect("alice");
  assert.equal((await credentials(second.access_token)).status, 401);
  assert.equal((await exchange({ ...refresh, refresh_token: second.refresh_token })).status, 400);
});

test("mobile-first user reads their link through MCP and retains mobile access after revocation", async t => {
  process.env.URLSY_GOOGLE_ACCOUNT_SYNC = "true";
  const mobile = await google(t)({ sub: "reader-sub", email: "reader@gmail.com" });
  assert.equal(mobile.status, 200);
  const { accessToken } = await mobile.json();
  const created = await create(new NextRequest(origin + "/api/links", {
    method: "POST", headers: { authorization: "Bearer " + accessToken },
    body: JSON.stringify({ url: "https://example.org/reader" }),
  }));
  assert.equal(created.status, 200);
  const link = await created.json();
  const user = await PrismaAdapter(db).getUserByAccount!({ provider: "google", providerAccountId: "reader-sub" });
  assert.ok(user);
  assert.equal((await (await me(api(accessToken, "/api/me"))).json()).user.id, user.id);
  const { GET: authorize } = await import("@/app/oauth/authorize/route");
  const { POST: revoke } = await import("@/app/oauth/revoke/route");
  const cfg = config()!;
  const query = new URLSearchParams({ ...params, scope: "links:read" });
  const start = await authorize(new Request(origin + "/oauth/authorize?" + query));
  assert.equal(start.status, 303);
  assert.equal(start.headers.get("location"), origin + "/connect/chatgpt");
  assert.ok(start instanceof NextResponse);
  const cookie = start.cookies.get("__Host-urlsy-connect")!;
  assert.ok(cookie.secure && cookie.httpOnly);
  const pending = (await unseal(cookie.value, cfg))!;
  const approval = await decide(pending, user.id, true, cfg);
  const basic = "Basic " + Buffer.from(client_id + ":" + client_secret).toString("base64");
  const issued = await token(new Request(origin + "/oauth/token", {
    method: "POST", headers: { authorization: basic }, body: new URLSearchParams({
      code: approval.searchParams.get("code")!, redirect_uri, code_verifier: verifier,
      grant_type: "authorization_code", resource: audience,
    }),
  }));
  assert.equal(issued.status, 200);
  const { access_token } = await issued.json();
  const delegated = (await (await credentials(access_token)).json()).access_token;
  assert.equal((await detail(api(delegated, "/api/analytics/link/" + link.id), { params: Promise.resolve({ id: link.id }) })).status, 401);

  // Exercise the optional standalone adapter with in-process API calls.
  const { createHandler } = await import("@/lib/chatgpt/mcp");
  const handle = createHandler({ issuer: origin, resource: audience, exchangeSecret: cfg.exchangeSecret! },
    async (url: string, init: RequestInit) => {
      const request = new NextRequest(url, { ...init, signal: undefined });
      if (url === origin + "/oauth/delegate") return delegate(request);
      assert.equal(request.nextUrl.pathname, "/api/links");
      return list(request);
    });
  const invoke = (name: string) => handle(new Request(audience, {
    method: "POST", headers: { authorization: "Bearer " + access_token,
      accept: "application/json, text/event-stream", "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }),
  }));
  const links = (await (await invoke("list_links")).json()).result.structuredContent.links;
  assert.deepEqual(links.map((link: { code: string }) => link.code), [link.code]);
  const usage = (await (await invoke("get_usage")).json()).result.structuredContent;
  assert.equal(usage.usage.activeLinks, 1);
  assert.equal(usage.links, undefined);
  const revoked = await revoke(new Request(origin + "/oauth/revoke", {
    method: "POST", headers: { authorization: basic }, body: new URLSearchParams({ token: access_token }),
  }));
  assert.equal(revoked.status, 200);
  assert.equal((await invoke("list_links")).status, 401);
  assert.equal((await (await list(api(accessToken))).json()).links[0].id, link.id);
});
