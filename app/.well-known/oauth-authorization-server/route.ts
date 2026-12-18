import { config, supportedPermissions } from "@/lib/chatgpt/oauth";
import { json } from "@/lib/chatgpt/http";

export function GET() {
  const c = config();
  if (!c) return json({ error: "disabled" }, 404);
  return json({
    issuer: c.issuer, authorization_endpoint: c.issuer + "/oauth/authorize",
    token_endpoint: c.issuer + "/oauth/token", revocation_endpoint: c.issuer + "/oauth/revoke",
    authorization_response_iss_parameter_supported: true,
    response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
    code_challenge_methods_supported: ["S256"], scopes_supported: supportedPermissions(),
  });
}
