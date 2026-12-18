import assert from "node:assert/strict";
import { resolve } from "node:path";

// Load the mobile app's own API modules. Only the test process sees this base URL.
export async function checkMobile({ issuer, user, saved, db, call, accessToken }) {
  assert.match(issuer, /^https:\/\/127\.0\.0\.1:\d+$/);
  process.env.EXPO_PUBLIC_API_BASE_URL = issuer;
  process.env.TSX_TSCONFIG_PATH = resolve("../urlsy-app/tsconfig.json");
  const { require: load } = await import("tsx/cjs/api");
  const app = path => load("../../../urlsy-app/src/" + path + ".ts", import.meta.url);
  assert.equal(app("config/env").API_BASE_URL, issuer);
  const { signAccessToken } = load("../../lib/auth-token.ts", import.meta.url);
  const { createLink, fetchLinks, getLink, updateLink, deleteLink } = app("api/links");
  const { fetchAnalytics, fetchLinkAnalytics } = app("api/analytics");
  const { fetchMe } = app("api/me");
  const { createGuestShortLink } = app("api/shorten");
  const token = await signAccessToken({ userId: user.id, email: user.email });
  async function data(pending) {
    const response = await pending;
    assert.equal(response.status, 200, new URL(response.url).pathname);
    return response.json();
  }

  assert.equal((await data(fetchMe(token))).user.id, user.id);
  assert.equal((await fetchLinks(accessToken)).status, 401);
  assert.equal((await fetch(issuer + "/api/mcp", {
    method: "POST", headers: { authorization: "Bearer " + token },
  })).status, 401);
  const list = await data(fetchLinks(token));
  assert.equal(list.plan, "PRO");
  assert.equal(list.usage.activeLinksLimit, null);
  assert.equal(list.usage.trackedClicksLimit, null);
  assert.equal(list.links[0].id, saved.id);
  assert.equal(list.links[0].clickCount, 1);
  assert.equal((await data(fetchAnalytics(token))).uniqueVisitors, 1);
  assert.equal((await data(fetchLinkAnalytics(token, saved.id))).uniqueVisitors, 1);
  const expiresAt = new Date(Date.now() + 86400000).toISOString();
  const link = await data(createLink(token, {
    url: "https://example.test/phone", alias: "PhoneTest", expiresAt,
  }));
  assert.equal(link.shortUrl, issuer + "/PhoneTest");
  assert.equal((await data(getLink(token, link.id))).expiresAt, expiresAt);
  const updated = await data(updateLink(token, link.id, { url: "https://example.test/edit", expiresAt: null }));
  assert.equal(updated.expiresAt, null);
  const fromMcp = (await call("list_links")).links.find(item => item.id === link.id);
  assert.equal(fromMcp.targetUrl, "https://example.test/edit");
  assert.equal((await deleteLink(token, link.id)).status, 204);
  assert.equal((await getLink(token, link.id)).status, 404);
  console.log("Mobile profile, Pro links, analytics, shared ownership and token separation passed");

  return async () => {
    assert.equal((await data(fetchLinks(token))).links[0].id, saved.id);
    const free = await db.user.create({ data: { email: "free@example.test" } });
    const other = await signAccessToken({ userId: free.id, email: free.email });
    assert.equal((await getLink(other, saved.id)).status, 404);
    assert.equal((await deleteLink(other, saved.id)).status, 404);
    assert.equal((await fetchAnalytics(other)).status, 402);
    const url = "https://example.test/free";
    assert.equal((await createLink(other, { url, alias: "ProOnly" })).status, 402);
    const own = await data(createLink(other, { url }));
    assert.equal((await fetchLinkAnalytics(other, own.id)).status, 402);
    await db.link.createMany({ data: Array.from({ length: 20 }, (_, i) => ({
      code: "PhonePage" + i, ownerUserId: free.id, targetUrl: url,
    })) });
    const first = await data(fetchLinks(other));
    assert.equal(first.links.length, 20);
    assert.ok(first.nextCursor);
    const last = await data(fetchLinks(other, first.nextCursor));
    assert.equal(last.nextCursor, null);
    assert.equal(new Set([...first.links, ...last.links].map(item => item.id)).size, 21);
    const guest = await data(createGuestShortLink(url, crypto.randomUUID()));
    assert.equal(guest.shortUrl, issuer + "/" + guest.code);
    assert.equal((await data(fetchLinks(other))).usage.activeLinks, 21);
    console.log("Mobile after disconnect, Free limits, pagination, account isolation and guest creation passed");
  };
}
