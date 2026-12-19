import { handleAuthorized } from "@/lib/chatgpt/mcp";
import { NextRequest } from "next/server";
import { GET as listLinks } from "@/app/api/links/route";
import { GET as analytics } from "@/app/api/analytics/link/[id]/route";
import { GET as status, POST as prepare } from "@/app/api/chatgpt/links/route";
import { config, delegate, guestEnabled, supportedPermissions } from "@/lib/chatgpt/oauth";
import { json } from "@/lib/chatgpt/http";

export const runtime = "nodejs";

function routes(issuer: string) {
  return async (url: string, init: RequestInit) => {
    // Never forward browser cookies, mobile credentials or the original OAuth token.
    const target = new URL(url);
    if (target.origin !== issuer) return new Response(null, { status: 403 });
    const req = new NextRequest(url, { method: init.method, headers: init.headers, body: init.body });
    if (target.pathname === "/api/chatgpt/links" && req.method === "POST") return prepare(req);
    if (req.method !== "GET") return new Response(null, { status: 405 });
    if (target.pathname === "/api/links") return listLinks(req);
    if (target.pathname === "/api/chatgpt/links") return status(req);
    const id = target.pathname.match(/^\/api\/analytics\/link\/([\w-]{1,128})$/)?.[1];
    if (id) return analytics(req, { params: Promise.resolve({ id }) });
    return new Response(null, { status: 404 });
  };
}

export async function POST(request: Request) {
  const c = config();
  if (!c || c.exchangeSecret) return json({ error: "disabled" }, 404);
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if (host !== new URL(c.issuer).host || (origin && origin !== c.issuer && origin !== "https://chatgpt.com"))
    return json({ error: "forbidden" }, 403);

  const scopes = supportedPermissions();
  const metadata = c.issuer + "/.well-known/oauth-protected-resource/api/mcp";
  const challenge = () => new Response(null, { status: 401, headers: {
    "WWW-Authenticate": `Bearer resource_metadata="${metadata}", scope="${scopes.join(" ")}"`,
    "Cache-Control": "no-store",
  } });
  const token = request.headers.get("authorization")?.match(/^Bearer ([\w-]{43})$/i)?.[1];
  const mixed = guestEnabled();
  if (!token && (!mixed || request.headers.has("authorization"))) return challenge();
  try {
    const grant = token ? await delegate(token, c) : null;
    if (grant === "rate_limited") return json({ error: grant }, 429);
    if (token && grant?.resource !== c.resource) return challenge();
    const allowed = grant ? scopes.filter(s => grant.scope.split(" ").includes(s)) : scopes;
    if (!allowed.length) return challenge();

    // Bound chunked requests as well as requests with a Content-Length.
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 65536) {
        await reader.cancel();
        return json({ error: "payload_too_large" }, 413);
      }
      chunks.push(value);
    }
    const headers = new Headers();
    for (const key of ["accept", "content-type", "mcp-protocol-version"]) {
      const value = request.headers.get(key);
      if (value) headers.set(key, value);
    }
    const rpc = new Request(c.resource, { method: "POST", headers, body: Buffer.concat(chunks) });
    return await handleAuthorized(rpc, c.issuer, grant && { ...grant, scope: allowed.join(" ") },
      routes(c.issuer), mixed ? scopes : undefined);
  } catch {
    return json({ error: "urlsy_unavailable" }, 503);
  }
}
