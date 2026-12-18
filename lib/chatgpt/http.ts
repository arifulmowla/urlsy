import { config, same } from "./oauth";

export function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } });
}

export async function form(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") return null;
  const body = await request.text();
  if (body.length > 8192) return null;
  const params = new URLSearchParams(body);
  return new Set(params.keys()).size === params.size ? params : null;
}

export async function clientRequest(request: Request) {
  const c = config();
  if (!c) return json({ error: "disabled" }, 404);
  const p = await form(request);
  if (!p) return json({ error: "invalid_request" }, 400);
  const header = request.headers.get("authorization");
  let id = p.get("client_id"), secret = p.get("client_secret");
  if (header) {
    if (!header.startsWith("Basic ") || secret !== null) return json({ error: "invalid_client" }, 401);
    const raw = Buffer.from(header.slice(6), "base64").toString();
    const separator = raw.indexOf(":");
    if (separator < 1) return json({ error: "invalid_client" }, 401);
    const decode = (s: string) => new URLSearchParams("v=" + s).get("v");
    const basicId = decode(raw.slice(0, separator));
    if (id && id !== basicId) return json({ error: "invalid_client" }, 401);
    id = basicId;
    secret = decode(raw.slice(separator + 1));
  }
  if (id !== c.clientId || !secret || !same(secret, c.clientSecret)) return json({ error: "invalid_client" }, 401);
  return { p, c };
}
