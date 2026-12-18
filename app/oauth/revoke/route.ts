import { db } from "@/lib/db";
import { digest } from "@/lib/chatgpt/oauth";
import { clientRequest, json } from "@/lib/chatgpt/http";

export async function POST(request: Request) {
  const auth = await clientRequest(request);
  if (auth instanceof Response) return auth;
  const token = auth.p.get("token");
  if (!token) return json({ error: "invalid_request" }, 400);
  const hash = digest(token);
  await db.chatGptGrant.deleteMany({ where: {
    clientId: auth.c.clientId, resource: auth.c.resource, OR: [{ accessHash: hash }, { refreshHash: hash }],
  } });
  return json({});
}
