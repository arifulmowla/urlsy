import { z } from "zod";
import { db } from "@/lib/db";
import { creationEnabled, delegatedGrant, digest } from "@/lib/chatgpt/oauth";
import { draftResult } from "@/lib/chatgpt/drafts";
import { json } from "@/lib/chatgpt/http";
import { validateLink } from "@/lib/link-creation";

const schema = z.object({
  url: z.string().trim().min(1).max(2048),
  alias: z.string().trim().min(1).max(64).optional(),
  expiresAt: z.string().datetime({ offset: true }).optional(),
}).strict();

async function authorize(request: Request) {
  if (!creationEnabled()) return json({ error: "disabled" }, 404);
  const token = request.headers.get("authorization")?.match(/^Bearer (urlsy_api_\S+)$/)?.[1];
  const grant = token && await delegatedGrant(token, "links:create").catch(() => null);
  return grant || json({ error: "unauthorized" }, 401);
}

export async function POST(request: Request) {
  const grant = await authorize(request);
  if (grant instanceof Response) return grant;
  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success) return json({ error: "invalid_request" }, 400);
  const { url } = input.data;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:\/\//i.test(url)) return json({ error: "invalid_url" }, 400);
  const checked = await validateLink(db, grant.userId, input.data);
  if (checked instanceof Response) return checked;
  const parsed = new URL(checked.targetUrl);
  if (parsed.username || parsed.password) return json({ error: "invalid_url" }, 400);

  const grantId = grant.id;
  const fingerprint = digest(JSON.stringify(checked));
  const now = Date.now();
  await db.chatGptDraft.deleteMany({ where: { validUntil: { lte: new Date(now) } } });
  // Identical requests on this grant reuse one review for ten minutes.
  const draft = await db.chatGptDraft.upsert({
    where: { grantId_fingerprint: { grantId, fingerprint } },
    create: { grantId, fingerprint, targetUrl: checked.targetUrl, alias: checked.alias,
      expiresAt: checked.expiresAt, validUntil: new Date(now + 600_000) },
    update: { fingerprint },
  });
  return draftResult(db, draft, grant.userId);
}

export async function GET(request: Request) {
  const grant = await authorize(request);
  if (grant instanceof Response) return grant;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return json({ error: "invalid_request" }, 400);
  const draft = await db.chatGptDraft.findFirst({ where: { id, grantId: grant.id, validUntil: { gt: new Date() } } });
  return draft ? draftResult(db, draft, grant.userId) : json({ error: "not_found" }, 404);
}
