import { config, delegate, same } from "@/lib/chatgpt/oauth";
import { form, json } from "@/lib/chatgpt/http";

export async function POST(request: Request) {
  const c = config();
  if (!c?.exchangeSecret) return json({ error: "disabled" }, 404);
  const invalid = () => json({ error: "invalid_token" }, 401);
  if (!same(request.headers.get("authorization") ?? "", "Bearer " + c.exchangeSecret)) return invalid();
  const values = await form(request);
  const token = values?.get("token");
  if (!token || values?.get("resource") !== c.resource) return invalid();
  const result = await delegate(token, c);
  if (result === "rate_limited") return json({ error: result }, 429);
  return result ? json(result) : invalid();
}
