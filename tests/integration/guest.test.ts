import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/shorten/route";
import { auth } from "../doubles";
import { db } from "@/lib/db";

test("guest review requires an anonymous browser and has a separate daily limit", async () => {
  assert.match(process.env.DATABASE_URL ?? "", /^postgresql:\/\/urlsy_test@localhost\/postgres\?host=\/tmp\/urlsy-test\.\w+$/);
  const origin = "http://localhost:3000";
  process.env.APP_BASE_URL = origin;
  delete process.env.URLSY_MCP_RESOURCE;
  delete process.env.URLSY_MCP_EXCHANGE_SECRET;
  delete process.env.URLSY_CHATGPT_GUEST_ENABLED;
  const shorten = (headers = {}, source = "chatgpt_guest", url = "https://example.test/guest") =>
    POST(new NextRequest(origin + "/api/shorten", {
      method: "POST", headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify({ source, url }),
    }));
  assert.equal((await shorten()).status, 400);
  process.env.URLSY_CHATGPT_GUEST_ENABLED = "true";
  assert.equal((await shorten()).status, 403);
  auth.mock.mockImplementation(async () => null);
  for (const header of [{ origin: "https://other.example" }, { authorization: "Bearer token" },
    { "x-guest-token": "another-browser" }, { "content-type": "text/plain" }])
    assert.equal((await shorten(header)).status, 403);
  assert.equal((await shorten({}, "chatgpt_guest", "https://private@example.test")).status, 400);
  const results = await Promise.all(Array.from({ length: 4 }, () => shorten()));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 200, 429]);
  assert.ok(Number(results.find(r => r.status === 429)?.headers.get("retry-after")) > 0);
  for (const response of results.filter(r => r.ok)) {
    const data = await response.json();
    assert.deepEqual(Object.keys(data).sort(), ["code", "shortUrl"]);
    assert.match(response.headers.get("set-cookie")!, /HttpOnly/i);
    const row = await db.link.findUniqueOrThrow({ where: { code: data.code } });
    assert.equal(row.guestToken, response.cookies.get("lm_guest_token")?.value);
    assert.equal(row.ownerUserId, null);
  }
  const mobile = await shorten({ "x-guest-token": "test-mobile" }, "mobile_guest");
  assert.equal(mobile.status, 200);
  assert.equal(mobile.headers.has("set-cookie"), false);
  assert.equal((await shorten({}, "homepage_hero")).status, 200);
});
