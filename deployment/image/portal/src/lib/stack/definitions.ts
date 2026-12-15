import { enabledMcpTools } from "../mcp/registry";
import type { ToolDefinition } from "../runtime";
import { STRANDS_TOOLS } from "../tools/strands-tools";

/**
 * The tools allowed this turn, described for a runtime that builds its own tool list (Strands). Built-in tools are offered exactly as the Open WebUI
 * modules offer them (names, descriptions, arguments: tools/strands-tools.ts); connected (MCP) tools come from the organisation's registry. The runtime
 * only ever calls Digi's tool gateway with `gateway`, which checks the person may use that tool; it cannot reach a tool server directly.
 */
const safe = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);

export async function toolDefinitions(tenantId: string, toolIds: string[]): Promise<ToolDefinition[]> {
  const mcp = toolIds.some((t) => t.startsWith("mcp.")) ? await enabledMcpTools(tenantId) : [];
  const out: ToolDefinition[] = [];
  for (const id of toolIds) {
    const builtin = STRANDS_TOOLS.filter((t) => t.gateway === id);
    if (builtin.length) { for (const t of builtin) out.push({ name: t.name, gateway: t.gateway, description: t.description, inputSchema: t.input }); continue; }
    const m = mcp.find((x) => `mcp.${x.server}.${x.name}` === id);
    if (m) out.push({ name: safe(id), gateway: id, description: m.description || m.name, inputSchema: (m.input_schema?.type ? m.input_schema : { type: "object", properties: {} }) as Record<string, unknown> });
  }
  return out;
}
