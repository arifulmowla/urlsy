// Only the development Git branch is subject to this preview policy.
const env = process.env;
if (env.VERCEL !== "1" || env.VERCEL_GIT_COMMIT_REF !== "development") process.exit(0);

function requireSetting(valid, label) {
  if (!valid) {
    console.error("Development preview blocked. Check " + label + ".");
    process.exit(1);
  }
}

requireSetting(env.VERCEL_ENV === "preview", "Vercel target");
const origin = "https://" + env.VERCEL_BRANCH_URL;
requireSetting(env.VERCEL_BRANCH_URL && ["APP_BASE_URL", "AUTH_URL", "NEXT_PUBLIC_APP_URL"]
  .every(key => env[key] === origin), "branch origin");

// Keep the expected direct hostname independent of both connection strings.
const host = env.URLSY_DEVELOPMENT_DB_HOST;
requireSetting(host && host.includes("."), "URLSY_DEVELOPMENT_DB_HOST");
for (const [key, expected] of [["DATABASE_URL", host.replace(".", "-pooler.")], ["DIRECT_URL", host]]) {
  const uri = URL.parse(env[key] ?? "");
  requireSetting(uri?.protocol === "postgresql:" && uri.hostname === expected &&
    uri.username === "urlsy_development_app" && uri.password && uri.pathname === "/urlsy_preview" &&
    uri.searchParams.get("sslmode") === "require", key);
}

requireSetting(env.URLSY_CHATGPT_ENABLED === "true" && env.URLSY_CHATGPT_CLIENT_ID &&
  env.URLSY_CHATGPT_CREATE_ENABLED === "false" && env.URLSY_GOOGLE_ACCOUNT_SYNC === "false" &&
  !env.URLSY_MCP_RESOURCE && !env.URLSY_MCP_EXCHANGE_SECRET, "read-only MCP settings");
const secrets = [env.AUTH_SECRET, env.MOBILE_JWT_SECRET, env.IP_HASH_SALT, env.URLSY_CHATGPT_CLIENT_SECRET];
requireSetting(secrets.every(value => value && value.length >= 32) &&
  new Set(secrets).size === secrets.length, "independent preview secrets");
console.log("Development preview configuration verified");
