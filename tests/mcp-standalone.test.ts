import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandler, handleAuthorized } from "@/lib/chatgpt/mcp";

const resource = "https://mcp.urlsy.test/mcp";
const issuer = "https://urlsy.test";
const exchangeSecret = "s".repeat(40);
const options = { resource, issuer, exchangeSecret };
const access = "A".repeat(43);
const request = (method: string, params = {}, token = access) => new Request(resource, {
  method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream",
    authorization: "Bearer " + token },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
});

test("the web app can use the same tools with in-process delegation on localhost", async () => {
  const web = "http://localhost:3000";
  const grant = { access_token: "urlsy_api_short", scope: "links:read", resource: web + "/api/mcp" };
  const response = await handleAuthorized(request("tools/call", { name: "get_usage", arguments: {} }),
    web, grant, async (url, init) => {
      assert.equal(url, web + "/api/links?limit=1");
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer urlsy_api_short");
      return Response.json({ plan: "FREE", usage: { activeLinks: 1 }, links: [{ code: "private" }] });
    });
  assert.equal(response.status, 200);
  const { result } = await response.json();
  assert.deepEqual(result.structuredContent, { plan: "FREE", usage: { activeLinks: 1 } });
});

test("discovery is public but mobile tokens and unauthorized requests cannot use MCP", async () => {
  const handle = createHandler(options, async () => { throw Error("unexpected request"); });
  const challenge = await handle(request("tools/list", {}, "mobile.jwt.here"));
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get("www-authenticate")!, /oauth-protected-resource\/mcp/);
  const discovery = await handle(new Request("https://mcp.urlsy.test/.well-known/oauth-protected-resource/mcp"));
  assert.deepEqual((await discovery.json()).authorization_servers, [issuer]);
});

test("remote tools use only delegated credentials and respect scopes", async () => {
  const handle = createHandler(options, async (url, init) => {
    const headers = new Headers(init?.headers);
    assert.equal(init?.redirect, "error");
    if (url === issuer + "/oauth/delegate") {
      assert.equal(headers.get("authorization"), "Bearer " + exchangeSecret);
      assert.equal((init?.body as URLSearchParams).get("token"), access);
      return Response.json({ access_token: "urlsy_api_short", scope: "links:read", resource });
    }
    assert.equal(headers.get("authorization"), "Bearer urlsy_api_short");
    assert.equal(url, issuer + "/api/links?limit=1");
    return Response.json({ plan: "FREE", usage: { activeLinks: 1 }, links: [{ code: "ABC", targetUrl: "private" }] });
  });
  const list = await (await handle(request("tools/list"))).json();
  assert.deepEqual(list.result.tools.map((t: {name:string}) => t.name).sort(), ["get_usage", "list_links"]);
  const usage = await (await handle(request("tools/call", { name: "get_usage", arguments: {} }))).json();
  assert.deepEqual(usage.result.structuredContent, { plan: "FREE", usage: { activeLinks: 1 } });
  assert.doesNotMatch(JSON.stringify(usage), /private|urlsy_api_/);
  const denied = await (await handle(request("tools/call", { name: "get_link_analytics", arguments: { id: "x" } }))).json();
  assert.ok(denied.error || denied.result.isError);
});

test("create tools need both the feature switch and the delegated scope", async () => {
  for (const createEnabled of [false, true]) {
    const handle = createHandler({ ...options, createEnabled }, async () => Response.json({
      access_token: "urlsy_api_short", scope: "links:read links:create", resource,
    }));
    const response = await handle(request("tools/list"));
    const { result } = await response.json();
    const write = result.tools.find((t: { name: string }) => t.name === "create_link");
    assert.equal(Boolean(write), createEnabled);
    if (write) {
      assert.equal(write.annotations.readOnlyHint, false);
      assert.equal(write.annotations.openWorldHint, true);
    }
    const meta = await handle(new Request("https://mcp.urlsy.test/.well-known/oauth-protected-resource/mcp"));
    assert.equal((await meta.json()).scopes_supported.includes("links:create"), createEnabled);
  }
});
