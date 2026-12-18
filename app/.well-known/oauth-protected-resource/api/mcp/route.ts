import { config, supportedPermissions } from "@/lib/chatgpt/oauth";
import { json } from "@/lib/chatgpt/http";

export function GET() {
  const c = config();
  if (!c || c.exchangeSecret) return json({ error: "disabled" }, 404);
  return json({
    resource: c.resource, authorization_servers: [c.issuer],
    scopes_supported: supportedPermissions(), bearer_methods_supported: ["header"],
  });
}
