import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "@/app/api/mcp/route";
import { config, digest, disconnect, randomToken } from "@/lib/chatgpt/oauth";
import { db } from "@/lib/db";

test("localhost /api/mcp enforces grant ownership, body limits, flags and disconnect", async () => {
  assert.match(process.env.DATABASE_URL ?? "", /^postgresql:\/\/urlsy_test@localhost\/postgres\?host=\/tmp\/urlsy-test\.\w+$/);
  const origin = "http://localhost:3000";
  process.env.APP_BASE_URL = origin;
  delete process.env.URLSY_MCP_RESOURCE;
  delete process.env.URLSY_MCP_EXCHANGE_SECRET;
  process.env.URLSY_CHATGPT_CREATE_ENABLED = "false";
  const c = config()!;
  const token = randomToken();
  const user = await db.user.create({ data: { id: "local-mcp" } });
  await db.link.create({ data: { ownerUserId: user.id, targetUrl: "https://example.test", code: "LocalTest" } });
  await db.chatGptGrant.create({ data: {
    id: randomToken(), userId: user.id, clientId: c.clientId, resource: c.resource,
    scope: "links:read links:create", accessHash: digest(token),
    accessUntil: new Date(Date.now() + 60000), expiresAt: new Date(Date.now() + 60000),
  } });
  const call = (method: string, params = {}) => POST(new Request(origin + "/api/mcp", {
    method: "POST", headers: { origin, authorization: "Bearer " + token,
      "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }));
  async function names() {
    const response = await call("tools/list");
    assert.equal(response.status, 200);
    const { result } = await response.json();
    return result.tools.map((tool: { name: string }) => tool.name).sort();
  }
  assert.deepEqual(await names(), ["get_usage", "list_links"]);
  process.env.URLSY_CHATGPT_GUEST_ENABLED = "true";
  assert.deepEqual(await names(), ["get_link_analytics", "get_usage", "list_links", "prepare_guest_link", "view_guest_clicks"]);
  const missingScope = await call("tools/call", { name: "get_link_analytics", arguments: { id: "xyz" } });
  const challenge = (await missingScope.json()).result;
  assert.equal(challenge.isError, true);
  assert.match(challenge._meta["mcp/www_authenticate"][0], /scope="analytics:read"/);
  delete process.env.URLSY_CHATGPT_GUEST_ENABLED;
  const links = await call("tools/call", { name: "list_links", arguments: {} });
  const data = (await links.json()).result.structuredContent;
  assert.deepEqual(data.links.map((link: { code: string }) => link.code), ["LocalTest"]);
  assert.equal((await call("tools/list", { padding: "x".repeat(65536) })).status, 413);
  process.env.URLSY_CHATGPT_CREATE_ENABLED = "true";
  assert.deepEqual(await names(), ["create_link", "get_link_status", "get_usage", "list_links"]);
  await disconnect(user.id);
  assert.equal((await call("tools/list")).status, 401);
  process.env.URLSY_CHATGPT_GUEST_ENABLED = "true";
  assert.equal((await call("tools/list")).status, 401);
});
