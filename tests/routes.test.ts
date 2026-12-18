import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { SignJWT } from "jose";
import { auth, db } from "./doubles";
import { auth as resolvedAuth } from "@/auth";
import { db as resolvedDb } from "@/lib/db";
import { signAccessToken } from "@/lib/auth-token";
import { GET as list, POST as create } from "@/app/api/links/route";
import { GET as detail } from "@/app/api/links/[id]/route";
import { GET as analytics } from "@/app/api/analytics/link/[id]/route";
import { GET as redirect } from "@/app/[code]/route";

// Fail before invoking any route if the test module mappings are missing.
assert.equal(resolvedDb, db);
assert.equal(resolvedAuth, auth);
process.env.MOBILE_JWT_SECRET = "test-only-signing-key-never-use-in-production";
process.env.APP_BASE_URL = "https://urlsy.test/";
process.env.IP_HASH_SALT = "test";

function assertIncludes(actual: unknown, expected: unknown) {
  if (!expected || typeof expected !== "object" || Array.isArray(expected)) {
    return assert.deepEqual(actual, expected);
  }
  assert.ok(actual && typeof actual === "object");
  for (const [key, value] of Object.entries(expected)) {
    assert.ok(Object.hasOwn(actual, key), "Missing field " + key);
    assertIncludes((actual as Record<string, unknown>)[key], value);
  }
}

const request = (path = "/api/links", token?: string) =>
  new NextRequest("https://urlsy.test" + path, {
    headers: token ? { authorization: "Bearer " + token } : {},
  });
const post = (body: object) => create(new NextRequest("https://urlsy.test/api/links", {
  method: "POST", body: JSON.stringify(body),
}));
const expiry = "2099-01-01T00:00:00.000Z";
const targetUrl = "https://example.org/";
const context = { params: Promise.resolve({ id: "L1" }) };

beforeEach(() => {
  for (const model of [db.link, db.user, db.linkClick, db.usageMonthly]) {
    for (const query of Object.values(model)) {
      query.mock.resetCalls();
      query.mock.mockImplementation(() => { throw new Error("Unexpected query"); });
    }
  }
  db.$transaction.mock.resetCalls();
  auth.mock.resetCalls();
  auth.mock.mockImplementation(async () => ({ user: { id: "alice" } }));
  db.user.findUnique.mock.mockImplementation(() => ({ planTier: "FREE" }));
  db.link.count.mock.mockImplementation(() => 49);
});

test("signed-out users cannot list or create dashboard links", async () => {
  auth.mock.mockImplementation(async () => null);
  assert.equal((await list(request())).status, 401);
  assert.equal((await post({ url: targetUrl })).status, 401);
  assert.equal(db.user.findUnique.mock.callCount(), 0);
});

test("valid mobile token selects its owner even with another web session", async () => {
  const token = await signAccessToken({ userId: "bob" });
  db.link.findFirst.mock.mockImplementation(() => null);
  assert.equal((await detail(request("/api/links/L1", token), context)).status, 404);
  assertIncludes(db.link.findFirst.mock.calls[0].arguments[0], {
    where: { ownerUserId: "bob", id: "L1" },
  });
  assert.equal(auth.mock.callCount(), 0);
});

test("expired and malformed mobile tokens cannot fall back to a web session", async () => {
  const expired = await new SignJWT({ sub: "bob" }).setProtectedHeader({ alg: "HS256" })
    .setExpirationTime(1).sign(new TextEncoder().encode(process.env.MOBILE_JWT_SECRET));
  for (const token of [expired, "bad.token"]) {
    assert.equal((await list(request("/api/links", token))).status, 401);
  }
  assert.equal(auth.mock.callCount(), 0);
});

test("dashboard list scopes links and counts to the session and paginates", async () => {
  const row = { id: "L1", code: "abc", targetUrl, createdAt: new Date(), expiresAt: null, _count: { clicks: 4 } };
  db.link.findMany.mock.mockImplementation(() => [row, { ...row, id: "L2" }]);
  db.linkClick.count.mock.mockImplementation(() => 4);
  db.usageMonthly.findUnique.mock.mockImplementation(() => null);
  const result = await (await list(request("/api/links?limit=1"))).json();
  assert.equal(result.nextCursor, "L1");
  assert.equal(result.links.length, 1);
  assert.equal(result.links[0].clickCount, 4);
  assert.equal(result.usage.activeLinksLimit, 50);
  assert.equal(result.usage.trackedClicksLimit, 1000);
  assertIncludes(db.link.findMany.mock.calls[0].arguments[0], {
    where: { ownerUserId: "alice" }, take: 2,
  });
  for (const call of db.linkClick.count.mock.calls) {
    assertIncludes(call.arguments[0], { where: { link: { ownerUserId: "alice" } } });
  }
});

for (const [planTier, count, input, status, error] of [
  ["FREE", 0, { url: "ftp://example.org" }, 400, "invalid_url"],
  ["FREE", 50, {}, 403, "free_limit_reached"],
  ["FREE", 0, { alias: "Summer" }, 402, "pro_required"],
  ["FREE", 0, { expiresAt: expiry }, 402, "pro_required"],
  ["PRO", 0, { alias: "LoGiN" }, 400, "invalid_alias"],
  ["PRO", 0, { alias: "summer-sale" }, 400, "invalid_alias"],
  ["PRO", 0, { expiresAt: "2001-01-01" }, 400, "invalid_expires_at"],
] as const) {
  test(planTier + " rejects " + JSON.stringify(input) + " with " + error, async () => {
    db.user.findUnique.mock.mockImplementation(() => ({ planTier }));
    db.link.count.mock.mockImplementation(() => count);
    const response = await post(Object.assign({ url: targetUrl }, input));
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error });
    assert.equal(db.link.create.mock.callCount(), 0);
  });
}

for (const planTier of ["FREE", "PRO"]) {
  test(planTier + " saves normalized URL under session owner and increments usage", async () => {
    const pro = planTier === "PRO";
    db.user.findUnique.mock.mockImplementation(() => ({ planTier }));
    db.link.count.mock.mockImplementation(() => pro ? 51 : 49);
    db.link.create.mock.mockImplementation(args => ({ id: "L1", ...(args as { data: object }).data }));
    db.usageMonthly.upsert.mock.mockImplementation(() => ({}));
    const extra = pro ? { alias: "SummerSale", expiresAt: expiry } : {};
    const response = await post({ url: " example.org ", ownerUserId: "bob", ...extra });
    assert.equal(response.status, 200);
    const result = await response.json();
    if (pro) assert.equal(result.code, "SummerSale");
    else assert.match(result.code, /^[a-zA-Z0-9]{7}$/);
    assert.equal(result.shortUrl, "https://urlsy.test/" + result.code);
    assert.equal(result.expiresAt, pro ? expiry : null);
    assertIncludes(db.link.create.mock.calls[0].arguments[0], {
      data: { ownerUserId: "alice", targetUrl, code: result.code, guestToken: null },
    });
    assertIncludes(db.usageMonthly.upsert.mock.calls[0].arguments[0], {
      create: { userId: "alice", createdLinks: 1 }, update: { createdLinks: { increment: 1 } },
    });
    assert.equal(db.$transaction.mock.callCount(), 1);
  });
}

test("duplicate custom alias returns conflict without retries", async () => {
  db.user.findUnique.mock.mockImplementation(() => ({ planTier: "PRO" }));
  db.link.create.mock.mockImplementation(() => { throw { code: "P2002" }; });
  const result = await post({ url: targetUrl, alias: "Taken" });
  assert.equal(result.status, 409);
  assert.deepEqual(await result.json(), { error: "alias_taken" });
  assert.equal(db.link.create.mock.callCount(), 1);
});

test("analytics checks plan and ownership before fetching clicks", async () => {
  assert.equal((await analytics(request(), context)).status, 402);
  db.user.findUnique.mock.mockImplementation(() => ({ planTier: "PRO" }));
  db.link.findFirst.mock.mockImplementation(() => null);
  assert.equal((await analytics(request(), context)).status, 404);
  assertIncludes(db.link.findFirst.mock.calls[0].arguments[0], {
    where: { ownerUserId: "alice", id: "L1" },
  });
  assert.equal(db.linkClick.findMany.mock.callCount(), 0);
});

test("Pro analytics aggregates repeat clicks and strips visitor details", async () => {
  db.user.findUnique.mock.mockImplementation(() => ({ planTier: "PRO" }));
  db.link.findFirst.mock.mockImplementation(() => ({ id: "L1" }));
  const click = { clickedAt: new Date(), ipHash: "private-hash", referrer: "https://example.org/secret" };
  db.linkClick.findMany.mock.mockImplementation(() => [click, click]);
  const result = await (await analytics(request("/api/analytics/link/L1?window=7"), context)).json();
  assert.equal(result.uniqueVisitors, 1);
  assert.equal(result.timeSeries[0].clicks, 2);
  assert.deepEqual(result.topReferrers, [{ name: "example.org", clicks: 2 }]);
  assert.doesNotMatch(JSON.stringify(result), /secret|private-hash/);
});

const visit = (code: string) => redirect(request("/" + code), { params: Promise.resolve({ code }) });

test("reserved codes skip lookup and redirects require active, unexpired links", async () => {
  assert.equal((await visit("API")).status, 404);
  assert.equal(db.link.findFirst.mock.callCount(), 0);
  db.link.findFirst.mock.mockImplementation(() => null);
  assert.equal((await visit("old")).status, 404);
  const args = db.link.findFirst.mock.calls[0].arguments[0] as { where: { OR: unknown[] } };
  assertIncludes(args, { where: { code: "old", isActive: true } });
  const now = (args.where.OR[1] as { expiresAt: { gt: Date } }).expiresAt.gt;
  assert.ok(Math.abs(Date.now() - now.getTime()) < 5000);
  assert.deepEqual(args.where.OR, [{ expiresAt: null }, { expiresAt: { gt: now } }]);
  assert.equal(db.linkClick.create.mock.callCount(), 0);
});

for (const trackedClicks of [999, 1000]) {
  test("free redirect at " + trackedClicks + " tracked clicks", async () => {
    db.link.findFirst.mock.mockImplementation(() => ({
      id: "L1", code: "abc", targetUrl, ownerUserId: "alice", owner: { planTier: "FREE" },
    }));
    db.usageMonthly.findUnique.mock.mockImplementation(() => ({ trackedClicks }));
    db.linkClick.create.mock.mockImplementation(() => ({}));
    db.usageMonthly.upsert.mock.mockImplementation(() => ({}));
    const result = await visit("abc");
    assert.equal(result.status, 307);
    assert.equal(result.headers.get("location"), targetUrl);
    const writes = trackedClicks === 999 ? 1 : 0;
    assert.equal(db.linkClick.create.mock.callCount(), writes);
    assert.equal(db.usageMonthly.upsert.mock.callCount(), writes);
    assert.equal(db.$transaction.mock.callCount(), writes);
  });
}

test("QR route resolves async parameters and returns a PNG for an active code", async () => {
  const { GET } = await import("@/app/q/[code]/route");
  db.link.findFirst.mock.mockImplementation(() => ({ code: "short" }));
  const result = await GET(request("/q/short"), { params: Promise.resolve({ code: "short" }) });
  assert.equal(result.status, 200);
  assertIncludes(db.link.findFirst.mock.calls[0].arguments[0], { where: { code: "short", isActive: true } });
  assert.equal(result.headers.get("content-type"), "image/png");
  assert.equal(Buffer.from(await result.arrayBuffer()).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
});
