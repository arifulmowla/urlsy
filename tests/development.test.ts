import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const origin = "https://urlsy-git-development-example.vercel.app";
const development = {
  VERCEL: "1", VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "development",
  VERCEL_BRANCH_URL: new URL(origin).host, APP_BASE_URL: origin, AUTH_URL: origin,
  NEXT_PUBLIC_APP_URL: origin, URLSY_DEVELOPMENT_DB_HOST: "ep-dev.example.test",
  DATABASE_URL: "postgresql://urlsy_development_app:test@ep-dev-pooler.example.test/urlsy_preview?sslmode=require",
  DIRECT_URL: "postgresql://urlsy_development_app:test@ep-dev.example.test/urlsy_preview?sslmode=require",
  URLSY_CHATGPT_ENABLED: "true", URLSY_CHATGPT_CREATE_ENABLED: "false",
  URLSY_GOOGLE_ACCOUNT_SYNC: "false", URLSY_CHATGPT_CLIENT_ID: "dev",
  URLSY_CHATGPT_CLIENT_SECRET: "a".repeat(48), AUTH_SECRET: "b".repeat(48),
  MOBILE_JWT_SECRET: "c".repeat(48), IP_HASH_SALT: "d".repeat(48),
};

function check(settings: Record<string, string | undefined>) {
  const env: NodeJS.ProcessEnv = { NODE_ENV: "production", ...settings };
  return spawnSync(process.execPath, ["scripts/check-development.mjs"], { env, encoding: "utf8" });
}

test("the development guard allows local builds and leaves other branches alone", () => {
  for (const env of [{}, { VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main" },
    { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "other" }, development]) {
    const result = check(env);
    assert.equal(result.status, 0, result.stderr);
  }
});

test("development rejects unsafe targets, write access and missing or shared secrets", () => {
  for (const change of [
    { VERCEL_ENV: "production" }, { APP_BASE_URL: "https://urlsy.cc" }, { AUTH_URL: "" },
    { NEXT_PUBLIC_APP_URL: "https://urlsy.cc" }, { URLSY_DEVELOPMENT_DB_HOST: "" },
    { DATABASE_URL: development.DATABASE_URL.replace("ep-dev", "ep-prod") },
    { DIRECT_URL: development.DIRECT_URL.replace("urlsy_preview", "neondb") },
    { DIRECT_URL: development.DIRECT_URL.replace("urlsy_development_app", "owner") },
    { DATABASE_URL: development.DATABASE_URL.replace("require", "disable") },
    { URLSY_CHATGPT_CREATE_ENABLED: "true" }, { URLSY_GOOGLE_ACCOUNT_SYNC: "true" },
    { URLSY_CHATGPT_ENABLED: "false" }, { URLSY_MCP_RESOURCE: "https://other.example/mcp" },
    { URLSY_MCP_EXCHANGE_SECRET: "unexpected" }, { MOBILE_JWT_SECRET: "" },
    { URLSY_CHATGPT_CLIENT_SECRET: development.AUTH_SECRET },
  ]) {
    const result = check({ ...development, ...change });
    assert.equal(result.status, 1, Object.keys(change).join());
    assert.match(result.stderr, /Development preview/);
    assert.doesNotMatch(result.stderr, /postgresql|ep-prod|a{32}|b{32}/);
  }
});
