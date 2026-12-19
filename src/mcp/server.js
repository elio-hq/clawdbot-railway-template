// Elio HQ MCP endpoint (Streamable HTTP, JSON responses only).
// Off unless ELIO_MCP_TOKEN is set. Methods live in ./methods/*.js and are registered in ./methods/index.js.
import crypto from "node:crypto";
import { methods as defaultMethods } from "./methods/index.js";

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "elio-hq", version: "0.1.0" };

function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function buildRegistry(methodModules) {
  const tools = new Map();
  for (const mod of methodModules) {
    for (const tool of mod.tools) {
      const name = `${mod.namespace}_${tool.name}`;
      if (tools.has(name)) throw new Error(`duplicate MCP tool: ${name}`);
      tools.set(name, { ...tool, name });
    }
  }
  return tools;
}

const rpcResult = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function handleRpc(msg, tools, ctx) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(msg?.id, -32600, "Invalid Request");
  }
  const isNotification = msg.id === undefined || msg.id === null;
  if (isNotification) return null;
  const { id, method, params = {} } = msg;
  switch (method) {
    case "initialize": {
      const requested = params.protocolVersion;
      const protocolVersion = PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0];
      return rpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: "Elio HQ: read-only context exported from the owner's personal assistant. Tools are grouped by prefix (career_ ...).",
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, {
        tools: [...tools.values()].map(({ name, description, inputSchema }) => ({
          name,
          description,
          inputSchema: inputSchema ?? { type: "object", properties: {}, additionalProperties: false },
          annotations: { readOnlyHint: true },
        })),
      });
    case "tools/call": {
      const tool = tools.get(params.name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${params.name}`);
      try {
        const text = await tool.run(params.arguments ?? {}, ctx);
        return rpcResult(id, { content: [{ type: "text", text: String(text) }] });
      } catch (err) {
        return rpcResult(id, { isError: true, content: [{ type: "text", text: String(err?.message ?? err) }] });
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}

// Mount: app.use("/mcp", createMcpRouter(...)). Auth: "Authorization: Bearer <token>" or /mcp/<token> (for clients that only take a URL).
export function createMcpHandler({ token = process.env.ELIO_MCP_TOKEN, exportDir = process.env.ELIO_MCP_EXPORT_DIR || "/data/elio-mcp/exports", methodModules = defaultMethods } = {}) {
  const tools = buildRegistry(methodModules);
  const ctx = { exportDir };
  return async (req, res) => {
    if (!token) return res.status(404).end();
    const header = req.get("authorization") || "";
    const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
    const pathToken = req.path.replace(/^\/+|\/+$/g, "");
    if (!(safeEqual(bearer, token) || (pathToken && safeEqual(pathToken, token)))) {
      return res.status(401).json(rpcError(null, -32001, "Unauthorized"));
    }
    if (req.method === "GET") return res.status(405).set("Allow", "POST").end();
    if (req.method === "DELETE") return res.status(200).end();
    if (req.method !== "POST") return res.status(405).set("Allow", "POST").end();
    const body = req.body;
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => handleRpc(m, tools, ctx)))).filter(Boolean);
      return out.length ? res.json(out) : res.status(202).end();
    }
    const out = await handleRpc(body, tools, ctx);
    return out ? res.json(out) : res.status(202).end();
  };
}
