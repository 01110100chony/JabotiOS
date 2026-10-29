import "server-only";

export type ProviderId = "anthropic" | "foundry" | "openai" | "gemini";
export type ToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};
export type ToolCall = { id: string; name: string; arguments: string };
export type ToolResult = { id: string; name: string; output: string };
export type ModelTurn = {
  text: string;
  calls: ToolCall[];
  state: unknown[];
  inputTokens: number;
  outputTokens: number;
};
export type TurnInput = {
  prompt: string;
  instructions: string;
  tools: ToolDefinition[];
  state?: unknown[] | undefined;
  results?: ToolResult[] | undefined;
  signal: AbortSignal;
};
export interface ModelProvider {
  id: ProviderId;
  model: string;
  turn(input: TurnInput): Promise<ModelTurn>;
}
export class AiError extends Error {
  constructor(
    readonly code: string,
    readonly transient = false,
  ) {
    super(code);
    this.name = "AiError";
  }
}
function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function object(value: unknown): Record<string, unknown> {
  if (!isObject(value)) throw new AiError("AI_INVALID_RESPONSE");
  return value;
}
export function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new AiError("AI_INVALID_RESPONSE");
  return value;
}
export function string(value: unknown): string {
  if (typeof value !== "string") throw new AiError("AI_INVALID_RESPONSE");
  return value;
}
export function tokens(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}
