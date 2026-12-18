import assert from "node:assert/strict";
import test from "node:test";
import { google } from "./google-login";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { verifyAccessToken } from "@/lib/auth-token";
import { db } from "@/lib/db";

const adapter = PrismaAdapter(db);
const byGoogle = (sub: string) => adapter.getUserByAccount!({ provider: "google", providerAccountId: sub });

test.before(() => {
  assert.match(process.env.DATABASE_URL ?? "", /^postgresql:\/\/urlsy_test@localhost\/postgres\?host=\/tmp\/urlsy-test\.\w+$/);
});
test.beforeEach(() => { process.env.URLSY_GOOGLE_ACCOUNT_SYNC = "true"; });

async function mobileId(response: Response) {
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.tokenType, "Bearer");
  assert.equal(data.expiresIn, 3600);
  return (await verifyAccessToken(data.accessToken)).sub;
}

test("disabled sync preserves current mobile login without inserting a provider account", async t => {
  delete process.env.URLSY_GOOGLE_ACCOUNT_SYNC;
  const login = google(t);
  const claims = { sub: "before", email: "before@gmail.com" };
  const id = await mobileId(await login(claims));
  assert.equal(await mobileId(await login(claims)), id);
  assert.equal(await byGoogle("before"), null);
});

test("mobile-first sign-in is readable by the web adapter and concurrent retries converge", async t => {
  const login = google(t);
  const claims = { sub: "new", email: "new@example.org" };
  const ids = await Promise.all([login(claims).then(mobileId), login(claims).then(mobileId)]);
  assert.equal(ids[0], ids[1]);
  assert.equal((await byGoogle("new"))?.id, ids[0]);
  const account = await db.account.findFirstOrThrow({ where: { providerAccountId: "new" } });
  assert.equal(account.type, "oidc");
  assert.equal(account.id_token, null);
  assert.equal(account.access_token, null);
});

test("web-first user keeps original ID and plan after a Google address change", async t => {
  const login = google(t);
  const user = await db.user.create({ data: {
    email: "old@example.org", planTier: "PRO", accounts: { create: {
      provider: "google", providerAccountId: "web-first", type: "oidc",
    } },
  } });
  assert.equal(await mobileId(await login({ sub: "web-first", email: "renamed@example.org" })), user.id);
  assert.equal(await db.user.count({ where: { email: "renamed@example.org" } }), 0);
  assert.equal((await db.user.findUniqueOrThrow({ where: { id: user.id } })).planTier, "PRO");
});

test("legacy verified Gmail user keeps their links on first provider association", async t => {
  const login = google(t);
  const claims = { sub: "gmail", email: "legacy@gmail.com" };
  const owner = await db.user.create({ data: {
    email: claims.email, links: { create: { code: claims.sub, targetUrl: "https://example.org" } },
  } });
  assert.equal(await mobileId(await login(claims)), owner.id);
  assert.equal((await byGoogle(claims.sub))?.id, owner.id);
  assert.equal(await db.link.count({ where: { ownerUserId: owner.id } }), 1);
});

test("a reassigned Workspace address cannot claim an existing unlinked account", async t => {
  const login = google(t);
  const email = "legacy@company.example";
  await db.user.create({ data: { email } });
  const result = await login({ sub: "workspace", email, hd: "company.example" });
  assert.equal(result.status, 409);
  assert.equal(await byGoogle("workspace"), null);
});

test("conflicting subjects, third-party legacy email and other providers cannot link", async t => {
  const login = google(t);
  for (const provider of ["google", "apple"]) {
    const email = provider + "-conflict@gmail.com";
    await db.user.create({ data: { email, name: "Original", accounts: { create: {
      provider, providerAccountId: "owner-" + provider, type: "oidc",
    } } } });
    const result = await login({ sub: "conflict-" + provider, email, name: "Changed" });
    assert.equal(result.status, 409);
    assert.equal((await db.user.findUniqueOrThrow({ where: { email } })).name, "Original");
    assert.equal(await byGoogle("conflict-" + provider), null);
  }
  const email = "existing@example.org";
  await db.user.create({ data: { email } });
  assert.equal((await login({ sub: "outside", email })).status, 409);
  assert.equal(await byGoogle("outside"), null);
});

test("invalid token, missing subject and unverified email never create users", async t => {
  const login = google(t);
  const email = "invalid@gmail.com";
  for (const claims of [null, { email }, { email, sub: "bad", email_verified: false }]) {
    assert.equal((await login(claims)).status, 401);
  }
  assert.equal(await db.user.count({ where: { email } }), 0);
});

test("concurrent conflicting subjects cannot both claim a legacy user", async t => {
  const login = google(t);
  const email = "race@gmail.com";
  const owner = await db.user.create({ data: { email } });
  const results = await Promise.all(["race-a", "race-b"].map(sub => login({ email, sub })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(await db.account.count({ where: { userId: owner.id } }), 1);
});
