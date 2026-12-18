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
  process.env.APP_BASE_URL = origin;
  process.env.URLSY_CHATGPT_ENABLED = "true";
  process.env.URLSY_CHATGPT_CLIENT_ID = "test-client";
  process.env.URLSY_CHATGPT_CLIENT_SECRET = "test-client-secret-01234567890123456789";
  process.env.AUTH_SECRET = "test-session-secret-01234567890123456789";
  delete process.env.URLSY_MCP_RESOURCE;
  delete process.env.URLSY_MCP_EXCHANGE_SECRET;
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
