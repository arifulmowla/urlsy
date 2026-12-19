// The browser uses a synthetic session for an ephemeral user, never a real login.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { request as httpRequest } from "node:http";
import { createServer as tcpServer } from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { encode } from "next-auth/jwt";
import { PrismaClient } from "@prisma/client";

const dir = process.argv[2];
assert.match(dir, /^\/tmp\/urlsy-test\.\w+$/);
assert.equal(process.env.DATABASE_URL, "postgresql://urlsy_test@localhost/postgres?host=" + dir);
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");
const db = new PrismaClient();
const servers = [], children = [];
const local = "127.0.0.1";
const tls = { cert: readFileSync(dir + "/cert.pem"), key: readFileSync(dir + "/key.pem") };
let browser, client;

async function portFor(server) {
  server.listen(0, local);
  await once(server, "listening");
  return server.address().port;
}

async function proxy() {
  const temp = tcpServer();
  const port = await portFor(temp);
  temp.close();
  const server = createServer(tls, (req, res) => {
    const upstream = httpRequest({ hostname: local, port, path: req.url, method: req.method,
      headers: { ...req.headers, "x-forwarded-proto": "https", "x-forwarded-host": req.headers.host } },
    incoming => {
      res.writeHead(incoming.statusCode, incoming.headers);
      incoming.pipe(res);
    });
    upstream.on("error", () => res.writeHead(502).end());
    req.pipe(upstream);
  });
  servers.push(server);
  return { port, origin: "https://" + local + ":" + await portFor(server) };
}

function launch(cwd, args, env) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "ignore", "inherit"] });
  children.push(child);
}

async function ready(url) {
  for (let i = 0; i < 80; i++) {
    const response = await fetch(url);
    if (response.status === 200) return response.json();
    if (response.status !== 502 || children.some(child => child.exitCode !== null))
      throw Error("Local server failed at " + new URL(url).pathname + " (" + response.status + ")");
    await delay(150);
  }
  throw Error("Local server startup timed out");
}

try {
  const web = await proxy();
  const issuer = web.origin, resource = issuer + "/api/mcp";
  const create = process.env.URLSY_CHATGPT_CREATE_ENABLED === "true";
  const mixed = process.env.URLSY_CHATGPT_GUEST_ENABLED === "true";
  launch(dir + "/web", ["node_modules/next/dist/bin/next", "start", "-H", local, "-p", String(web.port)],
    { ...process.env, APP_BASE_URL: issuer, AUTH_URL: issuer });
  const discovery = await ready(issuer + "/.well-known/oauth-protected-resource/api/mcp");
  assert.deepEqual(discovery.authorization_servers, [issuer]);
  const oauth = await ready(issuer + "/.well-known/oauth-authorization-server");
  assert.equal(oauth.issuer, issuer);
  assert.equal(discovery.resource, resource);
  assert.deepEqual(discovery.scopes_supported, oauth.scopes_supported);
  assert.deepEqual(oauth.code_challenge_methods_supported, ["S256"]);
  assert.equal(oauth.authorization_endpoint, issuer + "/oauth/authorize");
  assert.equal(oauth.token_endpoint, issuer + "/oauth/token");
  const anonymous = await fetch(resource, { method: "POST", redirect: "error",
    headers: mixed ? { authorization: "Bearer invalid" } : {} });
  assert.equal(anonymous.status, 401);
  assert.ok(anonymous.headers.get("www-authenticate")?.includes(issuer + "/.well-known/oauth-protected-resource/api/mcp"));
  console.log("HTTPS discovery passed for the Next.js /api/mcp route");

  const user = await db.user.create({ data: { email: "stage@example.test", name: "Test User", planTier: "PRO" } });
  const name = "__Secure-authjs.session-token";
  const value = await encode({ token: { sub: user.id, email: user.email, name: user.name },
    secret: process.env.AUTH_SECRET, salt: name, maxAge: 600 });
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const redirect = "https://chatgpt.com/connector_platform_oauth_redirect";
  let callback;
  const guestTracking = [];
  const analytics = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/ingest") || url.hostname.endsWith(".posthog.com")) analytics.push(url.pathname);
    if (route.request().frame().url().startsWith(issuer + "/connect/chatgpt/guest") &&
        (url.pathname.startsWith("/ingest") || url.hostname.endsWith(".posthog.com"))) guestTracking.push(url.pathname);
    if (url.origin === issuer && !url.pathname.startsWith("/ingest")) return route.continue();
    if (url.origin + url.pathname === redirect) {
      callback = url;
      return route.fulfill({ status: 200, body: "Local callback captured" });
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  for (const [path, topics] of [
    ["privacy", ["ChatGPT", "click", "retention", "deletion"]],
    ["terms", ["guest", "billing", "abuse", "ChatGPT"]],
    ["cookies", ["lm_guest_token", "PostHog", "30 days", "10 minutes"]],
  ]) {
    const response = await page.goto(issuer + "/" + path);
    assert.equal(response.status(), 200);
    const copy = await page.locator("main").innerText();
    assert.doesNotMatch(copy, /placeholder|final legal copy/i);
    for (const topic of topics) assert.ok(copy.toLowerCase().includes(topic.toLowerCase()), topic);
    assert.ok(copy.includes("support@urlsy.cc"));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  assert.deepEqual(analytics, []);
  if (mixed) {
    await page.getByRole("button", { name: "Allow analytics" }).click();
    await page.getByText("Optional analytics are on.").waitFor();
    await page.getByRole("button", { name: "Decline analytics" }).click();
    await page.getByText("Optional analytics are off.").waitFor();
    await page.reload();
    await page.getByText("Optional analytics are off.").waitFor();
  }
  console.log("Public policies, mobile layout and optional analytics controls passed");
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(16).toString("hex");
  const params = new URLSearchParams({ client_id: process.env.URLSY_CHATGPT_CLIENT_ID, resource,
    response_type: "code", redirect_uri: redirect, state, scope: discovery.scopes_supported.join(" "),
    code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") });
  const button = label => page.getByRole("button", { name: label, exact: true });
  await page.goto(oauth.authorization_endpoint + "?" + params);
  await button("Sign in with Google").waitFor();
  await context.addCookies([{ name, value, url: issuer, secure: true, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(issuer + "/connect/chatgpt");
  await button("Cancel").click();
  await page.getByText("Local callback captured").waitFor();
  assert.equal(callback.searchParams.get("error"), "access_denied");
  assert.equal(callback.searchParams.get("state"), state);
  assert.equal(callback.searchParams.has("code"), false);
  assert.equal(await db.chatGptGrant.count(), 0);
  console.log("Anonymous challenge and declined consent passed");
  callback = undefined;
  await page.goto(oauth.authorization_endpoint + "?" + params);
  await button(create ? "Allow access" : "Allow read access").click();
  await page.getByText("Local callback captured").waitFor();
  assert.equal(callback.searchParams.get("state"), state);
  assert.equal(callback.searchParams.get("iss"), issuer);
  const exchange = await fetch(oauth.token_endpoint, { method: "POST", body: new URLSearchParams({
    client_id: process.env.URLSY_CHATGPT_CLIENT_ID, client_secret: process.env.URLSY_CHATGPT_CLIENT_SECRET,
    grant_type: "authorization_code", code: callback.searchParams.get("code"), code_verifier: verifier,
    redirect_uri: redirect, resource,
  }) });
  assert.equal(exchange.status, 200);
  const { access_token } = await exchange.json();
  console.log("Browser consent and PKCE exchange passed");
  const headers = { Authorization: "Bearer " + access_token };
  client = new Client({ name: "urlsy-local-test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), { requestInit: { headers } }));
  const names = (await client.listTools()).tools.map(t => t.name).sort();
  const accountTools = create ? ["create_link", "get_link_analytics", "get_link_status", "get_usage", "list_links"]
    : ["get_link_analytics", "get_usage", "list_links"];
  assert.deepEqual(names, mixed ? [...accountTools, "prepare_guest_link", "view_guest_clicks"] : accountTools);
  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, name + " returned an error");
    return result.structuredContent;
  }
  assert.equal((await call("get_usage")).usage.activeLinks, 0);
  let checkAfterDisconnect;
  if (!create) {
    assert.deepEqual(discovery.scopes_supported, ["links:read", "analytics:read"]);
    assert.equal((await call("list_links")).links.length, 0);
    const link = await db.link.create({ data: { code: "Existing", ownerUserId: user.id, targetUrl: "https://example.org/" } });
    assert.equal((await call("get_link_analytics", { id: link.id })).uniqueVisitors, 0);
    assert.equal((await client.callTool({ name: "create_link", arguments: { url: "https://example.org/" } })).isError, true);
    assert.equal(await db.chatGptDraft.count(), 0);
    console.log("Read-only account permissions and blocked account creation passed");
  } else {
    const target = "https://example.org/campaign?test=local";
    const draft = await call("create_link", { url: target, alias: "StageDemo" });
    assert.equal(draft.status, "pending");
    assert.equal(new URL(draft.reviewUrl).origin, issuer);
    const guest = await fetch(draft.reviewUrl, { redirect: "error" });
    const guestHtml = await guest.text();
    assert.match(guestHtml, /Sign in with Google/);
    assert.ok(!guestHtml.includes(target) && !guestHtml.includes("StageDemo"));
    await page.goto(draft.reviewUrl);
    await page.getByText(target, { exact: true }).waitFor();
    assert.equal(await db.link.count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await button("Create public link").click();
    await page.getByRole("status").filter({ hasText: "Short link created" }).waitFor();
    const saved = await call("get_link_status", { requestId: draft.requestId });
    assert.equal(saved.shortUrl, issuer + "/StageDemo");
    assert.equal((await call("list_links")).links.length, 1);
    const visit = await fetch(saved.shortUrl, { redirect: "manual" });
    assert.equal(visit.status, 307);
    assert.equal(visit.headers.get("location"), target);
    assert.equal((await call("get_link_analytics", { id: saved.id })).uniqueVisitors, 1);
    console.log("All five tools, mobile-width review, redirect and analytics passed");
    if (process.env.URLSY_TEST_MOBILE === "1") {
      const { checkMobile } = await import("./mobile.mjs");
      checkAfterDisconnect = await checkMobile({ issuer, user, saved, db, call, accessToken: access_token });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    const cancel = await call("create_link", { url: target + "2" });
    assert.equal(new URL(cancel.reviewUrl).origin, issuer);
    await page.goto(cancel.reviewUrl);
    await button("Cancel request").click();
    await page.getByText("Request cancelled.").waitFor();
    assert.equal(await db.link.count(), 1);
  }
  await page.goto(issuer + "/connect/chatgpt");
  await button("Disconnect ChatGPT").click();
  await page.getByText(/No active connection/).waitFor();
  const revoked = await fetch(resource, { method: "POST", headers });
  assert.equal(revoked.status, 401);
  console.log("Account revocation passed");
  await checkAfterDisconnect?.();
  if (mixed) {
    await client.close();
    client = new Client({ name: "urlsy-guest-test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(new URL(resource)));
    assert.equal((await client.callTool({ name: "get_usage", arguments: {} })).isError, true);
    const url = "https://example.test/guest?a=1&b=2#section";
    const review = await call("prepare_guest_link", { url });
    const totals = await call("view_guest_clicks");
    const count = () => db.link.count({ where: { source: "chatgpt_guest" } });
    await context.clearCookies();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(review.reviewUrl);
    await page.getByText(url, { exact: true }).waitFor();
    assert.equal(await count(), 0);
    assert.equal(page.url(), totals.url);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await button("Create public link").click();
    const status = page.getByRole("status").filter({ hasText: "Short link created" });
    const short = await status.getByRole("link").getAttribute("href");
    assert.equal(new URL(short).origin, issuer);
    assert.equal(await count(), 1);
    const visit = await fetch(short, { redirect: "manual" });
    assert.equal(visit.status, 307);
    assert.equal(visit.headers.get("location"), url);
    await page.goto(totals.url);
    await page.getByText("1 click", { exact: true }).waitFor();
    const cookie = (await context.cookies()).find(c => c.name === "lm_guest_token");
    assert.ok(cookie.httpOnly && cookie.secure);
    assert.ok(!(await page.content()).includes(cookie.value));
    const other = await fetch(totals.url);
    assert.ok(!(await other.text()).includes(short));
    await db.link.updateMany({ where: { source: "chatgpt_guest" }, data: { ownerUserId: user.id, guestToken: null } });
    await page.reload();
    assert.ok(!(await page.content()).includes(short));
    assert.deepEqual(guestTracking, []);
    console.log("Guest confirmation, redirect, click totals, browser isolation and claim passed");
  } else {
    assert.equal((await fetch(issuer + "/connect/chatgpt/guest")).status, 404);
  }
} finally {
  await client?.close();
  await browser?.close();
  await db.$disconnect();
  for (const child of children) child.kill();
  for (const server of servers) { server.closeAllConnections(); server.close(); }
}
