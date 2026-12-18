import type { CompletionResult, ModelMessage, TokenUsage } from "@/lib/types";

export type UsageLine = TokenUsage & {
  provider: string;
  model: string;
};

/** Transparent fallback: about one token per four characters. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function messageText(messages: ModelMessage[]): string {
  return messages
    .map((message) => {
      if (message.role === "assistant" && message.toolCalls?.length) {
        return message.content + message.toolCalls.map((call) => call.name + JSON.stringify(call.arguments)).join("");
      }
      return message.content;
    })
    .join("\n");
}

export function resultText(result: Pick<CompletionResult, "text" | "toolCalls">): string {
  return result.text + result.toolCalls.map((call) => call.name + JSON.stringify(call.arguments)).join("");
}

export function usageFromResult(
  result: CompletionResult,
  provider: string,
  model: string,
  messages: ModelMessage[],
): UsageLine {
  if (result.usage) {
    return {
      provider,
      model,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      estimated: result.usage.estimated,
    };
  }
  return {
    provider,
    model,
    inputTokens: estimateTokens(messageText(messages)),
    outputTokens: estimateTokens(resultText(result)),
    estimated: true,
  };
}
