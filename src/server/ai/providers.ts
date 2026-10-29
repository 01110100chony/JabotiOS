import "server-only";
import { type ProviderConfiguration } from "./config";
import {
  AiError,
  array,
  object,
  string,
  tokens,
  type ModelProvider,
  type ModelTurn,
  type TurnInput,
} from "./types";

const MAX_RESPONSE_BYTES = 128_000;
export async function request(
  config: ProviderConfiguration,
  body: unknown,
  signal: AbortSignal,
  transport: typeof fetch,
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (config.id === "anthropic") {
    headers["x-api-key"] = config.key;
    headers["anthropic-version"] = "2023-06-01";
  } else if (config.id === "foundry") headers["api-key"] = config.key;
  else if (config.id === "gemini") headers["x-goog-api-key"] = config.key;
  else headers.authorization = `Bearer ${config.key}`;
  try {
    const response = await transport(config.url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal,
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new AiError(
        `AI_HTTP_${response.status}`,
        response.status === 429 || response.status >= 500,
      );
    }
    if (!response.body) throw new AiError("AI_INVALID_RESPONSE");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new AiError("AI_RESPONSE_TOO_LARGE");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return object(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (signal.aborted) throw new AiError("AI_TIMEOUT", true);
    if (
      error instanceof Error &&
      error.cause &&
      typeof error.cause === "object" &&
      "code" in error.cause &&
      [
        "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
        "SELF_SIGNED_CERT_IN_CHAIN",
        "CERT_HAS_EXPIRED",
      ].includes(String(error.cause.code))
    )
      throw new AiError("AI_TLS_ERROR");
    if (error instanceof SyntaxError) throw new AiError("AI_INVALID_RESPONSE");
    throw new AiError("AI_NETWORK_ERROR", true);
  }
}
function responseTurn(
  data: Record<string, unknown>,
  history: unknown[],
): ModelTurn {
  if (data.status !== "completed") throw new AiError("AI_INCOMPLETE_RESPONSE");
  const output = array(data.output);
  const usage = data.usage ? object(data.usage) : {};
  const result: ModelTurn = {
    text: "",
    calls: [],
    state: [...history, ...output],
    inputTokens: tokens(usage.input_tokens),
    outputTokens: tokens(usage.output_tokens),
  };
  for (const value of output) {
    const item = object(value);
    if (item.type === "function_call")
      result.calls.push({
        id: string(item.call_id),
        name: string(item.name),
        arguments: string(item.arguments),
      });
    if (item.type === "message")
      for (const value of array(item.content)) {
        const block = object(value);
        if (block.type === "output_text") result.text += string(block.text);
      }
  }
  return result;
}
export function createProvider(
  config: ProviderConfiguration,
  transport: typeof fetch = fetch,
): ModelProvider {
  return {
    id: config.id,
    model: config.model,
    async turn(input: TurnInput) {
      if (config.id === "foundry" || config.id === "openai") {
        const history = input.state
          ? [
              ...input.state,
              ...(input.results ?? []).map((result) => ({
                type: "function_call_output",
                call_id: result.id,
                output: result.output,
              })),
            ]
          : [{ role: "user", content: input.prompt }];
        const data = await request(
          config,
          {
            model: config.model,
            instructions: input.instructions,
            input: history,
            tools: input.tools.map((tool) => ({
              type: "function",
              ...tool,
              strict: true,
            })),
            max_output_tokens: config.maxOutputTokens,
            parallel_tool_calls: false,
            store: false,
          },
          input.signal,
          transport,
        );
        return responseTurn(data, history);
      }
      if (config.id === "anthropic") {
        const history = input.state
          ? [
              ...input.state,
              {
                role: "user",
                content: (input.results ?? []).map((result) => ({
                  type: "tool_result",
                  tool_use_id: result.id,
                  content: result.output,
                })),
              },
            ]
          : [{ role: "user", content: input.prompt }];
        const data = await request(
          config,
          {
            model: config.model,
            system: input.instructions,
            messages: history,
            max_tokens: config.maxOutputTokens,
            tools: input.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input_schema: tool.parameters,
            })),
          },
          input.signal,
          transport,
        );
        if (data.stop_reason !== "end_turn" && data.stop_reason !== "tool_use")
          throw new AiError("AI_INCOMPLETE_RESPONSE");
        const content = array(data.content),
          usage = data.usage ? object(data.usage) : {};
        const result: ModelTurn = {
          text: "",
          calls: [],
          state: [...history, { role: "assistant", content }],
          inputTokens: tokens(usage.input_tokens),
          outputTokens: tokens(usage.output_tokens),
        };
        for (const value of content) {
          const block = object(value);
          if (block.type === "text") result.text += string(block.text);
          if (block.type === "tool_use")
            result.calls.push({
              id: string(block.id),
              name: string(block.name),
              arguments: JSON.stringify(object(block.input)),
            });
        }
        return result;
      }
      const history = input.state
        ? [
            ...input.state,
            {
              role: "user",
              parts: (input.results ?? []).map((result) => ({
                functionResponse: {
                  id: result.id,
                  name: result.name,
                  response: { result: JSON.parse(result.output) },
                },
              })),
            },
          ]
        : [{ role: "user", parts: [{ text: input.prompt }] }];
      const data = await request(
        config,
        {
          systemInstruction: { parts: [{ text: input.instructions }] },
          contents: history,
          tools: [
            {
              functionDeclarations: input.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                parametersJsonSchema: tool.parameters,
              })),
            },
          ],
          generationConfig: { maxOutputTokens: config.maxOutputTokens },
        },
        input.signal,
        transport,
      );
      const candidate = object(array(data.candidates)[0]);
      if (candidate.finishReason !== "STOP")
        throw new AiError("AI_INCOMPLETE_RESPONSE");
      const content = object(candidate.content),
        usage = data.usageMetadata ? object(data.usageMetadata) : {};
      const result: ModelTurn = {
        text: "",
        calls: [],
        state: [...history, content],
        inputTokens: tokens(usage.promptTokenCount),
        outputTokens: tokens(usage.candidatesTokenCount),
      };
      for (const [index, value] of array(content.parts).entries()) {
        const part = object(value);
        if (typeof part.text === "string" && part.thought !== true)
          result.text += part.text;
        if (part.functionCall) {
          const call = object(part.functionCall);
          result.calls.push({
            id:
              typeof call.id === "string"
                ? call.id
                : `gemini_${history.length}_${index}`,
            name: string(call.name),
            arguments: JSON.stringify(object(call.args ?? {})),
          });
        }
      }
      return result;
    },
  };
}
