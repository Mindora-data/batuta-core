import type { JsonObject, ModelMessage, ToolCall, ToolDef } from "@/lib/types";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseToolCall(value: unknown): ToolCall | null {
  if (!isRecord(value)) return null;
  if (typeof value.name !== "string" || !value.name.trim()) return null;
  if (typeof value.id !== "string" || !value.id.trim()) return null;
  if (!isRecord(value.arguments)) return null;
  return { id: value.id, name: value.name, arguments: value.arguments };
}

export function parseMessages(value: unknown): ModelMessage[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 40) return null;
  const messages: ModelMessage[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.content !== "string" || item.content.length > 200_000) return null;
    if (item.role === "system" || item.role === "user") {
      messages.push({ role: item.role, content: item.content });
      continue;
    }
    if (item.role === "assistant") {
      let toolCalls: ToolCall[] | undefined;
      if (item.toolCalls !== undefined) {
        if (!Array.isArray(item.toolCalls) || item.toolCalls.length > 8) return null;
        toolCalls = [];
        for (const call of item.toolCalls) {
          const parsed = parseToolCall(call);
          if (!parsed) return null;
          toolCalls.push(parsed);
        }
      }
      messages.push(toolCalls ? { role: "assistant", content: item.content, toolCalls } : { role: "assistant", content: item.content });
      continue;
    }
    if (item.role === "tool") {
      if (typeof item.toolCallId !== "string" || typeof item.name !== "string") return null;
      messages.push({ role: "tool", content: item.content, toolCallId: item.toolCallId, name: item.name });
      continue;
    }
    return null;
  }
  return messages;
}

export function parseTools(value: unknown): ToolDef[] | undefined | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 12) return null;
  const tools: ToolDef[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    if (typeof item.name !== "string" || typeof item.description !== "string") return null;
    if (!isRecord(item.parameters)) return null;
    tools.push({ name: item.name, description: item.description, parameters: item.parameters as JsonObject });
  }
  return tools;
}
