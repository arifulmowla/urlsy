import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { auth } from "../doubles";
import { db } from "@/lib/db";
import { POST as tokenEndpoint } from "@/app/oauth/token/route";
import { POST as delegateEndpoint } from "@/app/oauth/delegate/route";
import { config, decide, delegate, digest, disconnect, parseAuthorization, randomToken } from "@/lib/chatgpt/oauth";
import { POST as publish } from "@/app/api/links/route";
import { POST as prepare, GET as status } from "@/app/api/chatgpt/links/route";

const origin = "https://urlsy.test";
const owner = "writer";
const destination = "https://example.org/campaign?a=1";
test.before(async () => {
  assert.match(process.env.DATABASE_URL ?? "", /^postgresql:\/\/urlsy_test@localhost\/postgres\?host=\/tmp\/urlsy-test\.\w+$/);
  process.env.URLSY_CHATGPT_CREATE_ENABLED = "true";
  await db.user.create({ data: { id: owner } });
});

async function session(scope = "links:create") {
  const c = config()!;
  const token = randomToken();
  await db.chatGptGrant.create({ data: {
    id: randomToken(), userId: owner, clientId: c.clientId, resource: c.resource, scope,
    accessHash: digest(token), accessUntil: new Date(Date.now() + 3600000), expiresAt: new Date(Date.now() + 86400000),
  } });
  const result = await delegate(token, c);
  assert.ok(result && result !== "rate_limited");
  return result.access_token;
}

function request(path: string, token?: string, data?: object) {
  const headers = new Headers({ origin, "content-type": "application/json" });
  if (token) headers.set("authorization", "Bearer " + token);
  return new NextRequest(origin + path, { method: data ? "POST" : "GET", headers,
    body: data ? JSON.stringify(data) : undefined });
}
const draft = (token: string, data = {}) => prepare(request("/api/chatgpt/links", token, { url: destination, ...data }));
const check = (token: string, id: string) => status(request("/api/chatgpt/links?id=" + id, token));
const confirm = (chatGptDraftId: string, extra = {}, token?: string) =>
  publish(request("/api/links", token, { chatGptDraftId, ...extra }));

test("write permission is explicit and can be disabled independently", async () => {
  const c = config()!;
  const query = new URLSearchParams({ client_id: c.clientId, resource: c.resource, state: "state",
    redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect",
    response_type: "code", code_challenge_method: "S256", code_challenge: digest("v") });
  assert.doesNotMatch(parseAuthorization(query, c)!.scope, /create/);
  query.set("scope", "links:create");
  assert.equal(parseAuthorization(query, c)?.scope, "links:create");
  assert.equal((await draft(await session("links:read"))).status, 401);
  const writer = await session();
  process.env.URLSY_CHATGPT_CREATE_ENABLED = "false";
  try {
    assert.equal(parseAuthorization(query, c), null);
    assert.equal((await draft(writer)).status, 404);
  } finally { process.env.URLSY_CHATGPT_CREATE_ENABLED = "true"; }
});

test("MCP creates only a review request and the owner's confirmation publishes once", async () => {
  const cfg = config()!;
  const verifier = randomToken();
  const redirect_uri = "https://chatgpt.com/connector_platform_oauth_redirect";
  const request = parseAuthorization(new URLSearchParams({
    client_id: cfg.clientId, resource: cfg.resource, state: "create", redirect_uri, scope: "links:create",
    response_type: "code", code_challenge_method: "S256", code_challenge: digest(verifier),
  }), cfg)!;
  const callback = await decide({ ...request, id: randomToken() }, owner, true, cfg);
  const grant = await tokenEndpoint(new Request(origin + "/oauth/token", {
    method: "POST", body: new URLSearchParams({
      client_id: cfg.clientId, client_secret: cfg.clientSecret, resource: cfg.resource,
      code: callback.searchParams.get("code")!, redirect_uri, code_verifier: verifier, grant_type: "authorization_code",
    }),
  }));
  assert.equal(grant.status, 200);
  const { access_token } = await grant.json();
  const delegation = { method: "POST", headers: { authorization: "Bearer " + cfg.exchangeSecret },
    body: new URLSearchParams({ token: access_token, resource: cfg.resource }) };
  const token = (await (await delegateEndpoint(new Request(origin + "/oauth/delegate", delegation))).json()).access_token;
  const { createHandler } = await import("@/lib/chatgpt/mcp");
  const handle = createHandler({ issuer: origin, resource: cfg.resource, exchangeSecret: cfg.exchangeSecret!,
    createEnabled: true }, async (url: string, init: RequestInit) => {
    if (url === origin + "/oauth/delegate") return delegateEndpoint(new Request(url, init));
    const req = new NextRequest(url, { ...init, signal: undefined });
    assert.equal(req.nextUrl.pathname, "/api/chatgpt/links");
    return req.method === "POST" ? prepare(req) : status(req);
  });
  async function invoke(name: string, args: object) {
    const response = await handle(new Request(cfg.resource, {
      method: "POST", headers: { authorization: "Bearer " + access_token, accept: "application/json, text/event-stream",
        "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }));
    assert.equal(response.status, 200);
    const { result } = await response.json();
    assert.ok(result && !result.isError, JSON.stringify(result));
    return result.structuredContent;
  }
  const first = await invoke("create_link", { url: destination });
  const id = first.requestId;
  assert.equal(first.status, "pending");
  assert.equal(first.reviewUrl, origin + "/connect/chatgpt/links/" + id);
  assert.equal((await invoke("create_link", { url: destination })).requestId, id);
  assert.equal(await db.link.count({ where: { ownerUserId: owner } }), 0);
  assert.equal((await check(await session(), id)).status, 404);
  assert.equal((await confirm(id, {}, token)).status, 401);
  auth.mock.mockImplementation(async () => ({ user: { id: "another-user" } }));
  assert.equal((await confirm(id)).status, 404);
  auth.mock.mockImplementation(async () => ({ user: { id: owner } }));
  assert.equal((await confirm(id, { url: "https://different.example" })).status, 400);
  const responses = await Promise.all([confirm(id), confirm(id)]);
  const saved = await Promise.all(responses.map(r => r.json()));
  assert.ok(saved[0].shortUrl);
  assert.equal(saved[0].targetUrl, destination);
  assert.equal(saved[0].shortUrl, saved[1].shortUrl);
  assert.equal(await db.link.count({ where: { ownerUserId: owner } }), 1);
  assert.equal((await db.usageMonthly.findFirstOrThrow({ where: { userId: owner } })).createdLinks, 1);
  const completed = await invoke("get_link_status", { requestId: id });
  assert.equal(completed.status, "created");
  assert.equal(completed.shortUrl, saved[0].shortUrl);
});

test("invalid inputs, expiry, plan changes and revoked grants prevent publication", async () => {
  const token = await session();
  auth.mock.mockImplementation(async () => ({ user: { id: owner } }));
  for (const url of ["https://user:pass@example.org", "javascript:alert(1)", "ftp://example.org"]) {
    assert.equal((await draft(token, { url })).status, 400);
  }
  assert.equal((await draft(token, { alias: "SummerSale" })).status, 402);
  await db.user.update({ where: { id: owner }, data: { planTier: "PRO" } });
  assert.equal((await draft(token, { alias: "LOGIN" })).status, 400);
  const pro = await (await draft(token, { alias: "SummerSale" })).json();
  await db.user.update({ where: { id: owner }, data: { planTier: "FREE" } });
  assert.equal((await confirm(pro.requestId)).status, 402);
  const expired = await (await draft(token, { url: "https://example.org/expired" })).json();
  await db.chatGptDraft.update({ where: { id: expired.requestId }, data: { validUntil: new Date(0) } });
  assert.equal((await confirm(expired.requestId)).status, 404);
  const pending = await (await draft(token)).json();
  await disconnect(owner);
  assert.equal((await confirm(pending.requestId)).status, 404);
  assert.equal((await check(token, pending.requestId)).status, 401);
  assert.equal(await db.link.count({ where: { ownerUserId: owner } }), 1);
});

test("cancellation, bearer credentials, cross-origin submissions and tampering cannot publish", async () => {
  const token = await session();
  auth.mock.mockImplementation(async () => ({ user: { id: owner } }));
  const { requestId } = await (await draft(token, { url: "https://example.org/cancel" })).json();
  const foreign = request("/api/links", undefined, { chatGptDraftId: requestId });
  foreign.headers.set("origin", "https://example.org");
  assert.equal((await publish(foreign)).status, 403);
  const { signAccessToken } = await import("@/lib/auth-token");
  assert.equal((await confirm(requestId, {}, await signAccessToken({ userId: owner }))).status, 403);
  assert.equal((await draft(token, { confirmed: true })).status, 400);
  const cancelled = await (await confirm(requestId, { cancel: true })).json();
  assert.equal(cancelled.status, "cancelled");
  assert.equal((await confirm(requestId)).status, 404);
  assert.equal((await check(token, requestId)).status, 404);
  assert.equal(await db.link.count({ where: { ownerUserId: owner, targetUrl: "https://example.org/cancel" } }), 0);
});

test("Pro alias and expiry survive review, retries, collisions and deletion", async () => {
  await db.user.update({ where: { id: owner }, data: { planTier: "PRO" } });
  const token = await session();
  auth.mock.mockImplementation(async () => ({ user: { id: owner } }));
  const expiresAt = "2099-01-01T00:00:00.000Z";
  const alias = "ReviewSale";
  const { requestId } = await (await draft(token, { alias, expiresAt })).json();
  const attempts = await Promise.all([confirm(requestId), confirm(requestId)]);
  for (const result of attempts) {
    const data = await result.json();
    assert.equal(data.shortUrl, origin + "/" + alias);
    assert.equal(data.expiresAt, expiresAt);
  }
  const other = await (await draft(token, { alias, url: "https://example.org/different" })).json();
  assert.equal((await confirm(other.requestId)).status, 409);
  await db.link.delete({ where: { code: alias } });
  assert.equal((await confirm(requestId)).status, 404);
  assert.equal((await check(token, requestId)).status, 404);
  assert.equal(await db.link.count({ where: { code: alias } }), 0);
});

test("two simultaneous approvals cannot exceed the last Free slot", async () => {
  const token = await session();
  auth.mock.mockImplementation(async () => ({ user: { id: owner } }));
  await db.user.update({ where: { id: owner }, data: { planTier: "FREE" } });
  const count = await db.link.count({ where: { ownerUserId: owner } });
  await db.link.createMany({ data: Array.from({ length: 49 - count }, (_, i) => ({
    code: "quota" + i, ownerUserId: owner, targetUrl: "https://example.org",
  })) });
  const requests = await Promise.all(["a", "b"].map(async suffix => {
    const response = await draft(token, { url: "https://example.org/quota-" + suffix });
    return (await response.json()).requestId;
  }));
  const results = await Promise.all(requests.map(id => confirm(id)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 403]);
  assert.equal(await db.link.count({ where: { ownerUserId: owner } }), 50);
});
