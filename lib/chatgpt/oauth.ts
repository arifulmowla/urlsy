import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { EncryptJWT, jwtDecrypt, jwtVerify, SignJWT } from "jose";
import { consumeRateLimit } from "@/lib/rate-limit";
import { db } from "@/lib/db";

export const callback = "https://chatgpt.com/connector_platform_oauth_redirect";
export const permissions = ["links:read", "analytics:read"] as const;
export const creationEnabled = () => process.env.URLSY_CHATGPT_CREATE_ENABLED === "true";
export const guestEnabled = () => process.env.URLSY_CHATGPT_GUEST_ENABLED === "true";
export const supportedPermissions = () => creationEnabled() ? [...permissions, "links:create"] : permissions;
export type Permission = typeof permissions[number] | "links:create";
export const cookieName = "__Host-urlsy-connect";
export const digest = (s: string) => createHash("sha256").update(s).digest("base64url");
export const randomToken = () => randomBytes(32).toString("base64url");
export const same = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));

export function config() {
  const { APP_BASE_URL, AUTH_SECRET, URLSY_CHATGPT_CLIENT_ID: clientId,
    URLSY_CHATGPT_CLIENT_SECRET: clientSecret, URLSY_MCP_EXCHANGE_SECRET: exchangeSecret,
    URLSY_MCP_RESOURCE: remoteResource } = process.env;
  if (process.env.URLSY_CHATGPT_ENABLED !== "true" || !APP_BASE_URL || !clientId ||
      !AUTH_SECRET || !clientSecret || AUTH_SECRET.length < 32 || clientSecret.length < 32 ||
      AUTH_SECRET === clientSecret) return null;
  const issuer = APP_BASE_URL.replace(/\/+$/, "");
  const base = URL.parse(issuer);
  if (!base || base.origin !== issuer) return null;
  const local = process.env.NODE_ENV !== "production" && base.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (!local && base.protocol !== "https:") return null;
  const resource = remoteResource || issuer + "/api/mcp";
  if (remoteResource || exchangeSecret) {
    const target = URL.parse(resource);
    if (!exchangeSecret || exchangeSecret.length < 32 || [AUTH_SECRET, clientSecret].includes(exchangeSecret) ||
        !target || target.protocol !== "https:" || resource !== target.origin + "/mcp" || local) return null;
  }
  const key = (use: string) => createHash("sha256").update("urlsy:" + use + ":" + AUTH_SECRET).digest();
  return { issuer, clientId, clientSecret, resource, exchangeSecret,
    cookieKey: key("consent"), apiKey: key("delegation") };
}
type Config = NonNullable<ReturnType<typeof config>>;

export function parseAuthorization(p: URLSearchParams, c: Config) {
  const state = p.get("state");
  const challenge = p.get("code_challenge");
  const scopes = (p.get("scope") ?? permissions.join(" ")).split(" ");
  if (new Set(p.keys()).size !== p.size || p.get("client_id") !== c.clientId ||
      p.get("redirect_uri") !== callback || p.get("resource") !== c.resource ||
      p.get("response_type") !== "code" || p.get("code_challenge_method") !== "S256" ||
      !state || state.length > 1024 || !challenge || !/^[\w-]{43}$/.test(challenge) ||
      scopes.some(s => !supportedPermissions().some(allowed => allowed === s))) return null;
  return { state, challenge, scope: [...new Set(scopes)].join(" ") };
}
type Consent = NonNullable<ReturnType<typeof parseAuthorization>>;
export async function seal(input: Consent, c: Config) {
  return new EncryptJWT(input).setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuer(c.issuer).setAudience(c.resource).setSubject(c.clientId)
    .setJti(randomUUID()).setExpirationTime("10m").encrypt(c.cookieKey);
}
export async function unseal(cookie: string, c: Config) {
  try {
    const { payload } = await jwtDecrypt<Consent>(cookie, c.cookieKey, {
      issuer: c.issuer, audience: c.resource, subject: c.clientId,
    });
    if (!payload.jti) return null;
    return { ...payload, id: payload.jti };
  } catch { return null; }
}

export async function decide(input: Consent & { id: string }, userId: string, allow: boolean, c: Config) {
  const url = new URL(callback);
  url.searchParams.set("iss", c.issuer);
  url.searchParams.set("state", input.state);
  if (!allow) {
    url.searchParams.set("error", "access_denied");
    return url;
  }
  const code = randomToken();
  await db.chatGptGrant.deleteMany({ where: { userId, expiresAt: { lte: new Date() } } });
  await db.chatGptGrant.create({ data: {
    id: input.id, userId, clientId: c.clientId, resource: c.resource,
    challenge: input.challenge, scope: input.scope, codeHash: digest(code),
    expiresAt: new Date(Date.now() + 120_000),
  } });
  url.searchParams.set("code", code);
  return url;
}

export const disconnect = (userId: string) => db.chatGptGrant.deleteMany({ where: { userId } });

export function active(c: Config) {
  const now = new Date();
  return { clientId: c.clientId, resource: c.resource, accessUntil: { gt: now }, expiresAt: { gt: now } };
}

// The REST API gets a separate, short-lived credential. The MCP token stays
// between the resource server and its authorization server.
export async function delegate(token: string, c: Config) {
  const accessHash = digest(token);
  const grant = await db.chatGptGrant.findFirst({ where: { ...active(c), accessHash } });
  if (!grant) return null;
  const budget = await consumeRateLimit({
    key: "chatgpt:" + grant.userId, endpoint: "mcp", windowMs: 60_000, limit: 60,
  });
  if (!budget.allowed) return "rate_limited";
  const jwt = await new SignJWT({ accessHash }).setProtectedHeader({ alg: "HS256" })
    .setIssuer(c.issuer).setAudience(c.issuer + "/api").setSubject(grant.id)
    .setExpirationTime("60s").sign(c.apiKey);
  return { access_token: "urlsy_api_" + jwt, scope: grant.scope, resource: grant.resource };
}

export async function delegatedUser(token: string, permission: Permission) {
  return (await delegatedGrant(token, permission))?.userId ?? null;
}

export async function delegatedGrant(token: string, permission: Permission) {
  if (!token.startsWith("urlsy_api_") || (permission === "links:create" && !creationEnabled())) return null;
  const c = config();
  if (!c) return null;
  const { payload } = await jwtVerify(token.slice("urlsy_api_".length), c.apiKey,
    { issuer: c.issuer, audience: c.issuer + "/api", algorithms: ["HS256"] });
  if (!payload.sub || typeof payload.accessHash !== "string") return null;
  const grant = await db.chatGptGrant.findFirst({
    where: { ...active(c), id: payload.sub, accessHash: payload.accessHash },
  });
  return grant?.scope.split(" ").includes(permission) ? grant : null;
}
