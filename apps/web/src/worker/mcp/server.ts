import { errorMessage } from "../lib/ai";
import { isRecord } from "../lib/http";
import { ToolInputError } from "./args";
import { TOOLS, type ToolResult } from "./tools";

/**
 * Stateless MCP Streamable HTTP endpoint: JSON-RPC 2.0 over POST, JSON responses only.
 * https://modelcontextprotocol.io/specification/2025-06-18/basic/transports
 */
const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const LATEST_VERSION = "2025-06-18";
const MAX_BODY_BYTES = 4 * 1024 * 1024;

type JsonRpcId = string | number | null;
interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const INSTRUCTIONS =
  "Thumbnail library + editor. Search the owner's library of great YouTube thumbnails (search_thumbnails, list_tags), inspect one with its image and recreate recipe (get_thumbnail), then build a thumbnail as an editor project (get_editor_format, create_project) and share the returned URL.";

const rpcError = (id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse => ({
  jsonrpc: "2.0",
  id,
  error: { code, message, ...(data !== undefined ? { data } : {}) },
});

async function callTool(env: Env, params: Record<string, unknown>): Promise<ToolResult | JsonRpcResponse["error"]> {
  const name = params.name;
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { code: -32602, message: `Unknown tool: ${String(name)}` };
  const args = isRecord(params.arguments) ? params.arguments : {};
  try {
    return await tool.run(env, args);
  } catch (err) {
    if (!(err instanceof ToolInputError)) console.error(`mcp tool ${tool.name} failed`, err);
    return { content: [{ type: "text", text: `Error: ${errorMessage(err)}` }], isError: true };
  }
}

async function handleMessage(env: Env, msg: unknown): Promise<JsonRpcResponse | null> {
  if (!isRecord(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    // Responses from the client (no method) need no reply.
    if (isRecord(msg) && msg.jsonrpc === "2.0" && ("result" in msg || "error" in msg)) return null;
    return rpcError(null, -32600, "Invalid Request");
  }
  const isNotification = !("id" in msg);
  const id = (msg.id ?? null) as JsonRpcId;
  const params = isRecord(msg.params) ? msg.params : {};
  if (isNotification) return null;

  switch (msg.method) {
    case "initialize": {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : LATEST_VERSION;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : LATEST_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "thumbnail-library", title: "Thumbnail Library", version: "1.0.0" },
          instructions: INSTRUCTIONS,
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
            name,
            title,
            description,
            inputSchema,
            ...(annotations ? { annotations } : {}),
          })),
        },
      };
    case "tools/call": {
      const out = await callTool(env, params);
      if (out && "code" in out) return rpcError(id, out.code, out.message);
      return { jsonrpc: "2.0", id, result: out };
    }
    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: [] } };
    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: [] } };
    default:
      return rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function handleMcpRequest(request: Request, env: Env): Promise<Response> {
  if (request.method === "GET" || request.method === "DELETE") {
    return new Response(null, { status: 405, headers: { allow: "POST" } });
  }
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) {
    return Response.json(rpcError(null, -32600, "Request too large"), { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return Response.json(rpcError(null, -32700, "Parse error"), { status: 400 });
  }
  const messages = Array.isArray(body) ? body : [body];
  const responses = (await Promise.all(messages.map((m) => handleMessage(env, m)))).filter(
    (r): r is JsonRpcResponse => r !== null,
  );
  if (responses.length === 0) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? responses : responses[0]);
}
