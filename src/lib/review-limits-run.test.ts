import { describe, expect, it } from "vitest";
import { MAX_REVIEW_ROUNDS } from "@/lib/review-limits";
import { runOrchestration } from "@/lib/orchestration";
import type { ModelCaller, ModelMessage, ToolCall, Worker } from "@/lib/types";

const leader = { provider: "openai", model: "gpt-4.1", instructions: "" };
const claude: Worker = { id: "w1", name: "Claude · Redactor", provider: "anthropic", model: "claude-sonnet-4-20250514", role: "Redacta.", enabled: true };

function tool(name: string, args: ToolCall["arguments"] = {}, id = name) {
  return { text: "", toolCalls: [{ id, name, arguments: args }] };
}

function isReview(messages: ModelMessage[]): boolean {
  const user = messages.find((message) => message.role === "user");
  return user?.role === "user" && user.content.includes("Objetivo:");
}

const CODE = "export const total = (a: number, b: number) => a + b;\n";
const CODE_FIXED = "export const total = (a: number, b: number) => Number((a + b).toFixed(2));\n";

/** A Director that writes code, finishes, fixes whatever the review said, and finishes again. */
function scriptedDirector() {
  return (messages: ModelMessage[], state: { turn: number }) => {
    state.turn += 1;
    const reviewed = messages.some((message) => message.role === "tool" && message.name === "finish" && message.content.includes("review"));
    if (reviewed && !messages.some((message) => message.role === "tool" && message.name === "write_file" && message.content.includes("Arreglo"))) {
      return tool("write_file", { filename: "total.ts", content: CODE_FIXED, summary: "Arreglo" }, "w2");
    }
    if (state.turn === 1) return tool("write_file", { filename: "total.ts", content: CODE, summary: "Primera versión" }, "w1");
    return tool("finish", { message: "Hecho." }, "f" + state.turn);
  };
}

describe("review rounds", () => {
  it("runs one review round by default and does not ask again after the fixes", async () => {
    const seen = { review: 0, prompts: [] as string[] };
    const direct = scriptedDirector();
    const state = { turn: 0 };
    const rounds: [number, number][] = [];
    const result = await runOrchestration({
      userMessage: "Haz total.ts",
      files: [],
      leader,
      workers: [claude],
      reviewWithSecondModel: true,
      observe: { review: (info) => rounds.push([info.round, info.max]) },
      callModel: async ({ role, messages }) => {
        if (role === "worker") {
          seen.review += 1;
          const user = messages.find((message) => message.role === "user");
          seen.prompts.push(user && user.role === "user" ? user.content : "");
          return { text: Array.from({ length: 8 }, (_, index) => "- fallo " + (index + 1)).join("\n"), toolCalls: [] };
        }
        return direct(messages, state);
      },
    });
    expect(MAX_REVIEW_ROUNDS).toBe(1);
    expect(seen.review).toBe(1);
    expect(result.reviewRounds).toBe(1);
    expect(result.stoppedReason).toBe("finish");
    expect(result.message).toBe("Hecho.");
    expect(rounds).toEqual([[1, 1]]);
    expect(seen.prompts[0]).toContain("como máximo 5 fallos");
    expect(result.files[0]?.content).toBe(CODE_FIXED);
  });

  it("hands the Director at most five faults", async () => {
    const direct = scriptedDirector();
    const state = { turn: 0 };
    let notes = "";
    await runOrchestration({
      userMessage: "Haz total.ts",
      files: [],
      leader,
      workers: [claude],
      reviewWithSecondModel: true,
      callModel: async ({ role, messages }) => {
        if (role === "worker") return { text: Array.from({ length: 9 }, (_, index) => "- fallo " + (index + 1)).join("\n"), toolCalls: [] };
        const finish = [...messages].reverse().find((message) => message.role === "tool" && message.name === "finish");
        if (finish && !notes) notes = (JSON.parse(finish.content) as { review: string }).review;
        return direct(messages, state);
      },
    });
    expect(notes.split("\n")).toHaveLength(5);
    expect(notes).toContain("fallo 5");
    expect(notes).not.toContain("fallo 6");
  });

  it("finishes straight away when the reviewer says OK", async () => {
    let reviews = 0;
    let turn = 0;
    const result = await runOrchestration({
      userMessage: "Haz total.ts",
      files: [],
      leader,
      workers: [claude],
      reviewWithSecondModel: true,
      callModel: async ({ role }) => {
        if (role === "worker") {
          reviews += 1;
          return { text: "OK", toolCalls: [] };
        }
        turn += 1;
        return turn === 1 ? tool("write_file", { filename: "total.ts", content: CODE, summary: "v1" }, "w1") : tool("finish", { message: "Hecho." }, "f1");
      },
    });
    expect(reviews).toBe(1);
    expect(turn).toBe(2);
    expect(result.stoppedReason).toBe("finish");
    expect(result.reviewRounds).toBe(1);
  });

  it("allows more rounds only when the limit is raised on purpose", async () => {
    let reviews = 0;
    let turn = 0;
    const result = await runOrchestration({
      userMessage: "Haz total.ts",
      files: [],
      leader,
      workers: [claude],
      reviewWithSecondModel: true,
      maxReviewRounds: 2,
      callModel: async ({ role, messages }) => {
        if (role === "worker") {
          reviews += 1;
          return { text: reviews === 1 ? "- falta redondear" : "OK", toolCalls: [] };
        }
        turn += 1;
        if (turn === 1) return tool("write_file", { filename: "total.ts", content: CODE, summary: "v1" }, "w1");
        const blocked = messages.some((message) => message.role === "tool" && message.name === "finish" && message.content.includes("review"));
        if (blocked && turn === 3) return tool("write_file", { filename: "total.ts", content: CODE_FIXED, summary: "v2" }, "w2");
        return tool("finish", { message: "Hecho." }, "f" + turn);
      },
    });
    expect(reviews).toBe(2);
    expect(result.reviewRounds).toBe(2);
    expect(result.stoppedReason).toBe("finish");
  });

  it("skips the review for a plain text answer or a short note", async () => {
    let reviews = 0;
    let turn = 0;
    const result = await runOrchestration({
      userMessage: "Escribe una nota",
      files: [],
      leader,
      workers: [claude],
      reviewWithSecondModel: true,
      callModel: async ({ role }) => {
        if (role === "worker") {
          reviews += 1;
          return { text: "OK", toolCalls: [] };
        }
        turn += 1;
        return turn === 1 ? tool("write_file", { filename: "nota.md", content: "Vendemos café de barrio.", summary: "nota" }, "w1") : tool("finish", { message: "Hecho." }, "f1");
      },
    });
    expect(reviews).toBe(0);
    expect(result.reviewRounds).toBe(0);
    expect(result.stoppedReason).toBe("finish");

    reviews = 0;
    const chat = await runOrchestration({
      userMessage: "Hola",
      files: [],
      leader,
      workers: [claude],
      reviewWithSecondModel: true,
      callModel: async ({ role }) => {
        if (role === "worker") reviews += 1;
        return { text: "¡Hola! ¿En qué te ayudo?", toolCalls: [] };
      },
    });
    expect(reviews).toBe(0);
    expect(chat.stoppedReason).toBe("message");
  });

  it("does not review at all when the second-model review is off (Económico default)", async () => {
    let reviews = 0;
    let turn = 0;
    const result = await runOrchestration({
      userMessage: "Haz total.ts",
      files: [],
      leader,
      workers: [claude],
      callModel: async ({ role }) => {
        if (role === "worker") reviews += 1;
        turn += 1;
        return turn === 1 ? tool("write_file", { filename: "total.ts", content: CODE, summary: "v1" }, "w1") : tool("finish", { message: "Hecho." }, "f1");
      },
    });
    expect(reviews).toBe(0);
    expect(result.reviewRounds).toBe(0);
  });

  it("closes honestly, after one retry, when the reviewer cannot answer", async () => {
    let reviews = 0;
    let turn = 0;
    const result = await runOrchestration({
      userMessage: "Haz total.ts",
      files: [],
      leader,
      workers: [claude],
      reviewWithSecondModel: true,
      callModel: async ({ role }) => {
        if (role === "worker") {
          reviews += 1;
          return { text: "", toolCalls: [] };
        }
        turn += 1;
        return turn === 1 ? tool("write_file", { filename: "total.ts", content: CODE, summary: "v1" }, "w1") : tool("finish", { message: "Hecho." }, "f" + turn);
      },
    });
    expect(reviews).toBe(2);
    expect(result.stoppedReason).toBe("finish");
    expect(result.message).toContain("no se comprobó");
  });
});

describe("stop when passes stop changing", () => {
  const draft = Array.from({ length: 60 }, (_, index) => "frase" + index).join(" ");

  it("stops when a teammate answers almost the same twice, and only lets the Director finish", async () => {
    const stops: string[] = [];
    let delegated = 0;
    let toolsAtClose: string[] = [];
    const result = await runOrchestration({
      userMessage: "Mejora el texto",
      files: [],
      leader,
      workers: [claude],
      observe: { stopped: (reason) => stops.push(reason) },
      callModel: async ({ role, messages, tools }) => {
        if (role === "worker") return { text: draft + (delegated > 1 ? " ajuste" : ""), toolCalls: [] };
        const stopped = messages.some((message) => message.role === "tool" && message.content.includes("\"stop\":true"));
        if (stopped) {
          toolsAtClose = (tools ?? []).map((item) => item.name);
          return tool("finish", { message: "Cierro con lo que hay." }, "fin");
        }
        delegated += 1;
        return tool("delegate_to_worker", { worker_id: "w1", instruction: "mejóralo, ronda " + delegated, file_names: [] }, "d" + delegated);
      },
    });
    expect(delegated).toBe(2);
    expect(stops).toEqual(["no_change"]);
    expect(toolsAtClose).toEqual(["finish"]);
    expect(result.stopRule).toBe("no_change");
    expect(result.stoppedReason).toBe("finish");
    expect(result.activities.some((item) => item.label === "Parado: sin cambios relevantes")).toBe(true);
  });

  it("stops when the Director saves nearly the same file twice, and skips the review", async () => {
    let reviews = 0;
    let turn = 0;
    const result = await runOrchestration({
      userMessage: "Mejora datos.csv",
      files: [],
      leader,
      workers: [claude],
      reviewWithSecondModel: true,
      callModel: async ({ role, messages }) => {
        if (role === "worker") {
          reviews += 1;
          return { text: "OK", toolCalls: [] };
        }
        turn += 1;
        const stopped = messages.some((message) => message.role === "tool" && message.content.includes("\"stop\":true"));
        if (stopped) return tool("finish", { message: "Hecho." }, "fin");
        const csv = Array.from({ length: 80 }, (_, index) => "fila" + index + "," + index).join("\n");
        return tool("write_file", { filename: "datos.csv", content: turn === 1 ? csv : csv.replace("fila3,3", "fila3,3 "), summary: "ronda " + turn }, "w" + turn);
      },
    });
    expect(reviews).toBe(0);
    expect(result.stopRule).toBe("no_change");
    expect(result.stoppedReason).toBe("finish");
  });

  it("does not stop while each pass changes something real", async () => {
    let delegated = 0;
    const result = await runOrchestration({
      userMessage: "Mejora el texto",
      files: [],
      leader,
      workers: [claude],
      callModel: async ({ role }) => {
        if (role === "worker") return { text: Array.from({ length: 40 }, (_, index) => "v" + delegated + "palabra" + index).join(" "), toolCalls: [] };
        delegated += 1;
        return delegated <= 3 ? tool("delegate_to_worker", { worker_id: "w1", instruction: "ronda " + delegated, file_names: [] }, "d" + delegated) : tool("finish", { message: "Hecho." }, "f");
      },
    });
    expect(result.stopRule).toBeUndefined();
    expect(result.stoppedReason).toBe("finish");
  });

  it("reports the step cap as a stop, without a new service or setting", async () => {
    const stops: string[] = [];
    let n = 0;
    const result = await runOrchestration({
      userMessage: "Sigue",
      files: [],
      leader,
      workers: [claude],
      maxSteps: 2,
      observe: { stopped: (reason) => stops.push(reason) },
      callModel: async ({ role }) => {
        if (role === "worker") return { text: "respuesta " + n * 977, toolCalls: [] };
        n += 1;
        return tool("delegate_to_worker", { worker_id: "w1", instruction: "paso " + n, file_names: [] }, "d" + n);
      },
    });
    expect(result.stoppedReason).toBe("step_limit");
    expect(result.stopRule).toBe("limit");
    expect(stops).toEqual(["limit"]);
  });

  it("reports the spend cap as a stop", async () => {
    const stops: string[] = [];
    const result = await runOrchestration({
      userMessage: "Hola",
      files: [],
      leader,
      workers: [],
      budgetCapUsd: 0,
      observe: { stopped: (reason) => stops.push(reason) },
      callModel: async () => ({ text: "no", toolCalls: [] }),
    });
    expect(result.stopRule).toBe("limit");
    expect(stops).toEqual(["limit"]);
  });
});
