import { db } from "@/lib/db";
import { callback, digest, randomToken } from "@/lib/chatgpt/oauth";
import { clientRequest, json } from "@/lib/chatgpt/http";

export async function POST(request: Request) {
  const auth = await clientRequest(request);
  if (auth instanceof Response) return auth;
  const { p, c } = auth;
  const refresh = p.get("grant_type") === "refresh_token";
  if (!refresh && p.get("grant_type") !== "authorization_code") return json({ error: "unsupported_grant_type" }, 400);
  const invalid = () => json({ error: "invalid_grant" }, 400);
  const verifier = p.get("code_verifier") ?? "";
  const value = p.get(refresh ? "refresh_token" : "code");
  if (!value || (!refresh && (p.get("redirect_uri") !== callback || !/^[\w.~-]{43,128}$/.test(verifier))) ||
      ((!refresh || p.has("resource")) && p.get("resource") !== c.resource)) return invalid();

  const where = {
    clientId: c.clientId, resource: c.resource, expiresAt: { gt: new Date() },
    ...(refresh ? { refreshHash: digest(value) } : { codeHash: digest(value), challenge: digest(verifier) }),
  };
  const access = randomToken(), next = randomToken();
  // One conditional update consumes a code or refresh token exactly once.
  const [grant] = await db.chatGptGrant.updateManyAndReturn({
    where: { ...where, ...(p.has("scope") ? { scope: p.get("scope")! } : {}) },
    data: {
      codeHash: null, challenge: null, accessHash: digest(access), refreshHash: digest(next),
      accessUntil: new Date(Date.now() + 3600_000),
      ...(!refresh ? { expiresAt: new Date(Date.now() + 30 * 86400_000) } : {}),
    },
    select: { scope: true, expiresAt: true },
  });
  if (!grant) return invalid();
  return json({ access_token: access, token_type: "Bearer", refresh_token: next,
    expires_in: Math.min(3600, Math.floor((grant.expiresAt.getTime() - Date.now()) / 1000)), scope: grant.scope });
}
