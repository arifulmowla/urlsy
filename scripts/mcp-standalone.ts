import { createServer } from "node:http";
import { createHandler } from "../lib/chatgpt/mcp";

const resource = process.env.URLSY_MCP_RESOURCE ?? "";
const handle = createHandler({
  resource, issuer: (process.env.APP_BASE_URL ?? "").replace(/\/+$/, ""),
  createEnabled: process.env.URLSY_CHATGPT_CREATE_ENABLED === "true",
  exchangeSecret: process.env.URLSY_MCP_EXCHANGE_SECRET ?? "",
});
const base = new URL(resource).origin;

// Terminate HTTPS at the reverse proxy. Only accept local connections.
createServer(async (req, res) => {
  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value === "string") headers.set(key, value);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 65536) { res.writeHead(413).end(); return; }
      chunks.push(chunk);
    }
    const response = await handle(new Request(base + (req.url ?? "/"), {
      headers, method: req.method, body: size ? Buffer.concat(chunks) : undefined,
    }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch { res.writeHead(400).end(); }
}).listen(Number(process.env.PORT ?? 8787), "127.0.0.1");
