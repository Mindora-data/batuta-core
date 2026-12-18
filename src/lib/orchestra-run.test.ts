import { describe, expect, it } from "vitest";
import { DIRECTOR_ID, type MemberState } from "@/lib/orchestra";
import { runOrchestration } from "@/lib/orchestration";
import type { ModelCaller, ToolCall, Worker } from "@/lib/types";

const leader = { provider: "openai", model: "gpt-4.1", instructions: "" };
const claude: Worker = { id: "w1", name: "Claude · Redactor", provider: "anthropic", model: "claude-sonnet-4-20250514", role: "Redacta.", enabled: true };
const gemini: Worker = { id: "w2", name: "Gemini · Analista", provider: "gemini", model: "gemini-2.5-pro", role: "Analiza.", enabled: true };

function tool(name: string, args: ToolCall["arguments"] = {}, id = name) {
  return { text: "", toolCalls: [{ id, name, arguments: args }] };
}

describe("orchestration with the orchestra strip", () => {
  it("switches Director when the main AI fails, tells the person, and keeps going", async () => {
    const calls: string[] = [];
    let newDirectorTurns = 0;
    const callModel: ModelCaller = async ({ role, worker, messages }) => {
      calls.push(role + ":" + (worker?.id ?? "leader"));
      if (role === "leader") throw new Error("La clave de OpenAI no responde");
      const directing = messages[0]?.role === "system" && messages[0].content.startsWith("Eres el Director");
      if (worker?.id === "w1" && directing) {
        newDirectorTurns += 1;
        return newDirectorTurns === 1 ? tool("delegate_to_worker", { worker_id: "w2", instruction: "Resume el brief", file_names: [] }, "d1") : tool("finish", { message: "Hecho." }, "f1");
      }
      return { text: "Resumen corto.", toolCalls: [] };
    };
    const states: [string, MemberState][] = [];
    const changes: string[] = [];
    const result = await runOrchestration({
      userMessage: "Hazme un resumen",
      files: [],
      leader,
      workers: [claude, gemini],
      backupDirectors: [claude],
      callModel,
      observe: {
        state: (id, state) => states.push([id, state]),
        directorChange: (change) => changes.push(change.fromName + "→" + change.toWorkerId),
      },
    });
    expect(result.stoppedReason).toBe("finish");
    expect(result.message).toBe("Hecho.");
    expect(changes).toEqual(["GPT→w1"]);
    const card = result.activities.find((activity) => activity.card === "director-change");
    expect(card?.label).toContain("Hemos cambiado de Director");
    expect(card?.label).toContain("Claude");
    expect(card?.detail).toContain("sin conexión");
    expect(calls[0]).toBe("leader:leader");
    expect(calls).toContain("worker:w2");
    expect(states).toContainEqual(["w2", "working"]);
    expect(states).toContainEqual(["w2", "done"]);
    expect(states.filter(([id]) => id === DIRECTOR_ID).map(([, state]) => state)).toContain("working");
  });

  it("stops with the old error and marks the Director offline when nobody can take over", async () => {
    const states: [string, MemberState][] = [];
    const result = await runOrchestration({
      userMessage: "Hola",
      files: [],
      leader,
      workers: [],
      callModel: async () => {
        throw new Error("sin saldo");
      },
      observe: { state: (id, state) => states.push([id, state]) },
    });
    expect(result.stoppedReason).toBe("error");
    expect(result.message).toBe("sin saldo");
    expect(states).toContainEqual([DIRECTOR_ID, "offline"]);
  });

  it("reports spend per AI with the member that made each call", async () => {
    const usage: string[] = [];
    let leaderTurns = 0;
    await runOrchestration({
      userMessage: "Haz algo",
      files: [],
      leader,
      workers: [claude],
      callModel: async ({ role }) => {
        if (role === "worker") return { text: "ok", toolCalls: [], usage: { inputTokens: 10, outputTokens: 5, estimated: false } };
        leaderTurns += 1;
        return leaderTurns === 1
          ? { ...tool("delegate_to_worker", { worker_id: "w1", instruction: "Escribe", file_names: [] }, "d1"), usage: { inputTokens: 20, outputTokens: 5, estimated: false } }
          : { ...tool("finish", { message: "Listo." }, "f1"), usage: { inputTokens: 20, outputTokens: 5, estimated: false } };
      },
      observe: { usage: (id, line) => usage.push(id + ":" + line.provider) },
    });
    expect(usage).toEqual(["director:openai", "w1:anthropic", "director:openai"]);
  });
});
