import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { config } from "@/lib/chatgpt/oauth";
import { POST } from "@/app/api/mcp/route";
import { POST as exchange } from "@/app/oauth/delegate/route";
import { GET as discover } from "@/app/.well-known/oauth-protected-resource/api/mcp/route";

const origin = "http://localhost:3000";
const request = (from = origin) => new Request(origin + "/api/mcp", {
  method: "POST", headers: { origin: from, "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
});
beforeEach(() => {
  delete process.env.URLSY_CHATGPT_GUEST_ENABLED;
  process.env.APP_BASE_URL = origin;
  process.env.URLSY_CHATGPT_ENABLED = "true";
  process.env.URLSY_CHATGPT_CLIENT_ID = "test-client";
  process.env.URLSY_CHATGPT_CLIENT_SECRET = "test-client-secret-01234567890123456789";
  process.env.AUTH_SECRET = "test-session-secret-01234567890123456789";
  delete process.env.URLSY_MCP_RESOURCE;
  delete process.env.URLSY_MCP_EXCHANGE_SECRET;
});

test("guest discovery offers a review and challenges account calls without accessing a user's data", async () => {
  process.env.URLSY_CHATGPT_GUEST_ENABLED = "true";
  process.env.URLSY_CHATGPT_CREATE_ENABLED = "false";
  const rpc = (method: string, params = {}, headers = {}) => POST(new Request(origin + "/api/mcp", {
    method: "POST", headers: { origin, accept: "application/json, text/event-stream",
      "content-type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", method, id: 1, params }),
  }));
  const response = await rpc("tools/list");
  assert.equal(response.status, 200);
  const { result } = await response.json();
  const schemes = Object.fromEntries(result.tools.map((t: {name: string; _meta: { securitySchemes: unknown }}) =>
    [t.name, t._meta.securitySchemes]));
  assert.deepEqual(schemes.prepare_guest_link, [{ type: "noauth" }]);
  assert.deepEqual(schemes.get_usage, [{ type: "oauth2", scopes: ["links:read"] }]);
  assert.equal(schemes.create_link, undefined);
  const invoke = async (name: string, args = {}) => (await (await rpc("tools/call",
    { name, arguments: args }, { cookie: "lm_guest_token=private" })).json()).result;
  for (const [name, args] of [["list_links", {}], ["get_usage", {}], ["get_link_analytics", { id: "xyz" }]] as const) {
    const denied = await invoke(name, args);
    assert.equal(denied.isError, true);
    assert.ok(denied._meta["mcp/www_authenticate"][0].includes(origin + "/.well-known/oauth-protected-resource/api/mcp"));
    const scope = name === "get_link_analytics" ? "analytics:read" : "links:read";
    assert.ok(denied._meta["mcp/www_authenticate"][0].endsWith('scope="' + scope + '"'));
    assert.equal(denied.structuredContent, undefined);
  }
  const guest = await invoke("prepare_guest_link", { url: "urlsy.cc" });
  assert.equal(guest.structuredContent.status, "pending");
  assert.equal(guest.structuredContent.shortUrl, undefined);
  assert.equal(new URL(guest.structuredContent.reviewUrl).origin, origin);
  assert.ok(!JSON.stringify(guest).includes("private"));
  for (const url of ["https://user:pass@example.org", "javascript:alert(1)", "file:///test"])
    assert.equal((await invoke("prepare_guest_link", { url })).isError, true);
  assert.equal((await rpc("tools/list", {}, { authorization: "Bearer mobile" })).status, 401);
  assert.equal((await rpc("tools/list", {}, { origin: "https://other.example" })).status, 403);
  assert.equal((await rpc("tools/list", { padding: "x".repeat(65536) })).status, 413);
  process.env.URLSY_CHATGPT_CREATE_ENABLED = "true";
  const create = await invoke("create_link", { url: "https://example.test/" });
  assert.equal(create.isError, true);
  assert.ok(create._meta["mcp/www_authenticate"][0].endsWith('scope="links:create"'));
  delete process.env.URLSY_CHATGPT_CREATE_ENABLED;
});

test("MCP uses the Next.js origin for discovery and the authentication challenge", async () => {
  assert.equal(config()?.resource, origin + "/api/mcp");
  const metadata = discover();
  assert.equal(metadata.status, 200);
  const info = await metadata.json();
  assert.equal(info.resource, origin + "/api/mcp");
  assert.deepEqual(info.authorization_servers, [origin]);
  assert.equal((await exchange(request())).status, 404);
  const prompt = await POST(request());
  assert.equal(prompt.status, 401);
  assert.ok(prompt.headers.get("www-authenticate")?.includes(origin + "/.well-known/oauth-protected-resource/api/mcp"));
});

test("MCP rejects foreign origins and rejects insecure non-loopback configuration", async () => {
  assert.equal((await POST(request("https://other.example"))).status, 403);
  const wrongHost = request();
  wrongHost.headers.set("host", "other.example");
  assert.equal((await POST(wrongHost)).status, 403);
  const mobile = request();
  mobile.headers.set("authorization", "Bearer mobile.jwt.here");
  assert.equal((await POST(mobile)).status, 401);
  for (const host of ["http://localhost.example", "http://urlsy.cc", "http://0.0.0.0:3000"]) {
    process.env.APP_BASE_URL = host;
    assert.equal(config(), null);
  }
  process.env.APP_BASE_URL = "https://urlsy.test/";
  assert.equal(config()?.resource, "https://urlsy.test/api/mcp");
});

test("disabled MCP never authorizes or exposes account data", async () => {
  process.env.URLSY_CHATGPT_ENABLED = "false";
  assert.equal((await POST(request())).status, 404);
  assert.equal(discover().status, 404);
});

test("production requires HTTPS even for localhost", () => {
  const previous = process.env.NODE_ENV;
  try {
    Object.assign(process.env, { NODE_ENV: "production" });
    assert.equal(config(), null);
  } finally {
    if (previous === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Object.assign(process.env, { NODE_ENV: previous });
  }
});
