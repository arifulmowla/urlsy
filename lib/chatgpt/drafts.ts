import { Prisma, type ChatGptDraft } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { linkWrites, validateLink } from "@/lib/link-creation";
import { generateShortCode } from "@/lib/short-code";
import { config, creationEnabled } from "./oauth";
import { json } from "./http";

const missing = () => json({ error: "not_found" }, 404);
const confirmation = z.object({ chatGptDraftId: z.string().uuid(), cancel: z.literal(true).optional() }).strict();

export async function ownerDraft(client: Prisma.TransactionClient, id: string, userId: string) {
  const c = config();
  if (!c || !creationEnabled()) return null;
  const now = new Date();
  const draft = await client.chatGptDraft.findFirst({
    where: { id, validUntil: { gt: now }, grant: {
      userId, clientId: c.clientId, resource: c.resource, expiresAt: { gt: now }, accessHash: { not: null },
    } },
    include: { grant: { select: { scope: true } } },
  });
  return draft?.grant.scope.split(" ").includes("links:create") ? draft : null;
}

export async function draftResult(client: Prisma.TransactionClient, draft: ChatGptDraft, userId: string) {
  const c = config();
  if (!c || !creationEnabled()) return missing();
  const requestId = draft.id;
  if (!draft.linkId) {
    return json({
      status: "pending", requestId, targetUrl: draft.targetUrl, alias: draft.alias,
      expiresAt: draft.expiresAt, validUntil: draft.validUntil,
      reviewUrl: c.issuer + "/connect/chatgpt/links/" + requestId,
    });
  }
  // An old approval must not reveal a later destination edit or recreate a deleted link.
  const link = await client.link.findFirst({
    where: { id: draft.linkId, ownerUserId: userId, targetUrl: draft.targetUrl, isActive: true },
    select: { id: true, code: true, targetUrl: true, expiresAt: true },
  });
  if (!link) return missing();
  return json({ status: "created", requestId, ...link, shortUrl: c.issuer + "/" + link.code });
}

// Invoked only by the existing authenticated POST /api/links handler.
// Reject bearer credentials, cross-origin submissions and changes to the draft.
export async function confirmDraft(request: Request, userId: string, body: unknown) {
  const c = config();
  if (!c || !creationEnabled()) return missing();
  if (request.headers.has("authorization") || request.headers.get("origin") !== c.issuer ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return json({ error: "forbidden" }, 403);
  }
  const input = confirmation.safeParse(body);
  if (!input.success) return json({ error: "invalid_request" }, 400);
  const { chatGptDraftId, cancel } = input.data;

  for (let attempt = 0; attempt < 5; attempt++) {
    let customAlias = false;
    try {
      return await db.$transaction(async tx => {
        const draft = await ownerDraft(tx, chatGptDraftId, userId);
        if (!draft) return missing();
        if (draft.linkId) return draftResult(tx, draft, userId);
        if (cancel) {
          await tx.chatGptDraft.delete({ where: { id: draft.id } });
          return json({ status: "cancelled" });
        }
        const checked = await validateLink(tx, userId, {
          url: draft.targetUrl, alias: draft.alias ?? undefined, expiresAt: draft.expiresAt?.toISOString(),
        });
        if (checked instanceof Response) return checked;
        customAlias = Boolean(checked.alias);
        const [save, usage] = linkWrites(tx, userId, checked, checked.alias ?? generateShortCode(7), "chatgpt");
        const link = await save;
        await usage;
        await tx.chatGptDraft.update({ where: { id: draft.id }, data: { linkId: link.id } });
        return draftResult(tx, { ...draft, linkId: link.id }, userId);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2034") continue;
        if (error.code === "P2025") return missing();
        if (error.code === "P2002") {
          if (!customAlias) continue;
          // A simultaneous confirmation may have just committed this alias.
          const current = await ownerDraft(db, chatGptDraftId, userId);
          if (current?.linkId) return draftResult(db, current, userId);
          return json({ error: "alias_taken" }, 409);
        }
      }
      return json({ error: "server_error" }, 500);
    }
  }
  return json({ error: "retry_later" }, 503);
}
