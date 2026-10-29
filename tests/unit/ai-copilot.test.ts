import { afterEach, describe, expect, test, vi } from "vitest";
import {
  availableProviders,
  pilotEnabled,
  providerConfiguration,
} from "../../src/server/ai/config";
import {
  AiError,
  type ModelProvider,
  type ModelTurn,
  object,
} from "../../src/server/ai/types";
import { createProvider } from "../../src/server/ai/providers";
import { runCopilot } from "../../src/server/ai/orchestrator";
import {
  toolDefinitions,
  validateToolArguments,
} from "../../src/server/ai/tools";
import {
  customerValues,
  signProposal,
  verifyProposal,
} from "../../src/server/ai/proposals";
import { reserveRequest } from "../../src/server/ai/budget";

const final = (): ModelTurn => ({
  text: "Checklist final pendente.",
  calls: [],
  state: [],
  inputTokens: 12,
  outputTokens: 8,
});
const call = (
  id = "call1",
  name = "get_demo_service_order",
  args = '{"order_reference":"TEST-001"}',
): ModelTurn => ({
  ...final(),
  text: "",
  calls: [{ id, name, arguments: args }],
});
const provider = (turns: ModelTurn[]): ModelProvider => ({
  id: "anthropic",
  model: "test",
  turn: vi.fn().mockImplementation(async () => turns.shift() ?? final()),
});
const tools = () => ({
  definitions: toolDefinitions,
  execute: vi.fn(async (name: string, raw: string) => {
    validateToolArguments(name, raw);
    return { pending_steps: ["Checklist final"] };
  }),
});
afterEach(() => vi.useRealTimers());

describe("COP-1 provider protocols", () => {
  test.each(["foundry", "openai", "anthropic", "gemini"] as const)(
    "%s preserves structured correlation and tool result",
    async (id) => {
      const bodies: Record<string, unknown>[] = [];
      const native =
        id === "gemini"
          ? {
              role: "model",
              parts: [
                {
                  functionCall: {
                    id: "call1",
                    name: "get_demo_service_order",
                    args: { order_reference: "TEST-001" },
                  },
                  thoughtSignature: "preserve-signature",
                },
              ],
            }
          : null;
      const first =
        id === "anthropic"
          ? {
              stop_reason: "tool_use",
              content: [
                {
                  type: "tool_use",
                  id: "call1",
                  name: "get_demo_service_order",
                  input: { order_reference: "TEST-001" },
                },
              ],
              usage: { input_tokens: 20, output_tokens: 5 },
            }
          : id === "gemini"
            ? {
                candidates: [{ finishReason: "STOP", content: native }],
                usageMetadata: {
                  promptTokenCount: 20,
                  candidatesTokenCount: 5,
                },
              }
            : {
                status: "completed",
                output: [
                  { type: "reasoning", id: "keep-reasoning" },
                  {
                    type: "function_call",
                    call_id: "call1",
                    name: "get_demo_service_order",
                    arguments: '{"order_reference":"TEST-001"}',
                  },
                ],
                usage: { input_tokens: 20, output_tokens: 5 },
              };
      const second =
        id === "anthropic"
          ? {
              stop_reason: "end_turn",
              content: [{ type: "text", text: "Checklist final pendente." }],
            }
          : id === "gemini"
            ? {
                candidates: [
                  {
                    finishReason: "STOP",
                    content: {
                      role: "model",
                      parts: [{ text: "Checklist final pendente." }],
                    },
                  },
                ],
              }
            : {
                status: "completed",
                output: [
                  {
                    type: "message",
                    content: [
                      {
                        type: "output_text",
                        text: "Checklist final pendente.",
                      },
                    ],
                  },
                ],
              };
      const transport: typeof fetch = async (_url, init) => {
        expect(init?.redirect).toBe("error");
        expect(JSON.stringify(init?.headers)).toContain(
          id === "foundry"
            ? "api-key"
            : id === "gemini"
              ? "x-goog-api-key"
              : id === "anthropic"
                ? "x-api-key"
                : "authorization",
        );
        bodies.push(object(JSON.parse(String(init?.body))));
        return new Response(
          JSON.stringify(bodies.length === 1 ? first : second),
        );
      };
      const model = createProvider(
        {
          id,
          model: "test",
          url: "https://example.invalid",
          key: "do-not-log",
          maxOutputTokens: 1024,
        },
        transport,
      );
      const executor = tools(),
        result = await runCopilot({
          prompt: "TEST-001?",
          provider: model,
          tools: executor,
        });
      expect(result.text).toContain("Checklist");
      expect(executor.execute).toHaveBeenCalledOnce();
      expect(bodies).toHaveLength(2);
      expect(JSON.stringify(bodies[1])).toContain("call1");
      expect(JSON.stringify(bodies[1])).toContain("pending_steps");
      if (id === "gemini")
        expect(JSON.stringify(bodies[1])).toContain("preserve-signature");
      if (id === "foundry" || id === "openai") {
        expect(JSON.stringify(bodies[1])).toContain("keep-reasoning");
        expect(bodies[0]?.store).toBe(false);
      }
    },
  );
  test.each([429, 500, 503, 401, 400])(
    "normalizes HTTP %s without provider body/secrets",
    async (status) => {
      const model = createProvider(
        {
          id: "anthropic",
          model: "test",
          key: "secret",
          url: "https://example.invalid",
          maxOutputTokens: 10,
        },
        async () => new Response("sensitive provider payload", { status }),
      );
      await expect(
        model.turn({
          prompt: "x",
          instructions: "x",
          tools: [],
          signal: new AbortController().signal,
        }),
      ).rejects.toMatchObject({
        code: `AI_HTTP_${status}`,
        transient: status === 429 || status >= 500,
      });
    },
  );
  test("rejects partial and excessive model responses", async () => {
    for (const body of [
      JSON.stringify({ status: "incomplete", output: [] }),
      "x".repeat(129000),
    ]) {
      const model = createProvider(
        {
          id: "foundry",
          model: "test",
          key: "secret",
          url: "https://example.invalid",
          maxOutputTokens: 10,
        },
        async () => new Response(body),
      );
      await expect(
        model.turn({
          prompt: "x",
          instructions: "x",
          tools: [],
          signal: new AbortController().signal,
        }),
      ).rejects.toBeInstanceOf(AiError);
    }
  });
  test("configuration isolates providers and rejects SSRF/redirect destinations", () => {
    const env = { ANTHROPIC_API_KEY: "x", ANTHROPIC_MODEL: "claude-test" };
    expect(availableProviders(env)).toEqual(["anthropic"]);
    expect(providerConfiguration("anthropic", env).model).toBe("claude-test");
    for (const endpoint of [
      "http://test.openai.azure.com",
      "https://evil.example",
      "https://test.openai.azure.com.evil.example",
      "https://test.openai.azure.com@evil.example",
      "https://test.openai.azure.com/other",
      "https://test.openai.azure.com/?key=secret",
    ]) {
      expect(() =>
        providerConfiguration("foundry", {
          FOUNDRY_API_KEY: "x",
          FOUNDRY_DEPLOYMENT: "test",
          FOUNDRY_ENDPOINT: endpoint,
        }),
      ).toThrow();
    }
    expect(
      pilotEnabled({ JABOTIOS_AI_ENABLED: "true", NODE_ENV: "production" }),
    ).toBe(false);
    expect(pilotEnabled({ JABOTIOS_AI_ENABLED: "true", VERCEL: "1" })).toBe(
      false,
    );
    expect(pilotEnabled({})).toBe(false);
  });
});

describe("COP-2 bounded orchestration", () => {
  test("fallback once before tools, never after tool execution", async () => {
    const alternate = provider([final()]);
    const primary: ModelProvider = {
      id: "anthropic",
      model: "test",
      turn: vi.fn().mockRejectedValue(new AiError("AI_HTTP_429", true)),
    };
    expect(
      (
        await runCopilot({
          prompt: "x",
          provider: primary,
          fallback: alternate,
          tools: tools(),
        })
      ).fallback,
    ).toBe(true);
    const afterTool: ModelProvider = {
      ...primary,
      turn: vi
        .fn()
        .mockResolvedValueOnce(call())
        .mockRejectedValue(new AiError("AI_HTTP_503", true)),
    };
    await expect(
      runCopilot({
        prompt: "x",
        provider: afterTool,
        fallback: alternate,
        tools: tools(),
      }),
    ).rejects.toThrow("AI_HTTP_503");
    expect(alternate.turn).toHaveBeenCalledTimes(1);
  });
  test("does not fallback on authorization or invalid response", async () => {
    const alternate = provider([final()]);
    for (const error of [
      new AiError("AI_HTTP_401"),
      new AiError("AI_INCOMPLETE_RESPONSE"),
    ]) {
      const primary: ModelProvider = {
        id: "anthropic",
        model: "test",
        turn: vi.fn().mockRejectedValue(error),
      };
      await expect(
        runCopilot({
          prompt: "x",
          provider: primary,
          fallback: alternate,
          tools: tools(),
        }),
      ).rejects.toThrow(error);
    }
    expect(alternate.turn).not.toHaveBeenCalled();
  });
  test.each([
    ["shell", "{}"],
    ["search_customers", '{"prefix":"Silva","organization_id":"B"}'],
    ["search_customers", "null"],
    ["search_customers", "{bad"],
    ["search_customers", '{"prefix":1}'],
    ["get_open_jobs", '{"userId":"other"}'],
  ])("rejects tool/arguments %s", async (name, args) => {
    await expect(
      runCopilot({
        prompt: "x",
        provider: provider([call("a", name, args)]),
        tools: tools(),
      }),
    ).rejects.toBeInstanceOf(AiError);
  });
  test("preserves all results of multiple calls and rejects duplicate call IDs", async () => {
    const batch = {
        ...call(),
        calls: [...call("a").calls, ...call("b").calls],
      },
      executor = tools();
    expect(
      (
        await runCopilot({
          prompt: "x",
          provider: provider([batch, final()]),
          tools: executor,
        })
      ).traces,
    ).toHaveLength(2);
    const duplicate = {
      ...batch,
      calls: [...call("a").calls, ...call("a").calls],
    };
    const other = tools();
    await expect(
      runCopilot({
        prompt: "x",
        provider: provider([duplicate]),
        tools: other,
      }),
    ).rejects.toThrow("AI_DUPLICATE_CALL");
    expect(other.execute).not.toHaveBeenCalled();
  });
  test("limits repeated rounds, oversized output and prompt", async () => {
    await expect(
      runCopilot({
        prompt: "x",
        provider: provider([call("1"), call("2"), call("3"), call("4")]),
        tools: tools(),
      }),
    ).rejects.toThrow("AI_TOOL_LIMIT");
    await expect(
      runCopilot({
        prompt: "x".repeat(4001),
        provider: provider([]),
        tools: tools(),
      }),
    ).rejects.toThrow("AI_MESSAGE_INVALID");
    await expect(
      runCopilot({
        prompt: "x",
        provider: provider([call()]),
        tools: {
          definitions: toolDefinitions,
          execute: async () => "x".repeat(16001),
        },
      }),
    ).rejects.toThrow("AI_TOOL_OUTPUT_LIMIT");
  });
  test("bounds a stuck tool using caller cancellation", async () => {
    const abort = new AbortController();
    const result = runCopilot({
      prompt: "x",
      provider: provider([call()]),
      tools: {
        definitions: toolDefinitions,
        execute: async () => new Promise(() => {}),
      },
      signal: abort.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    abort.abort();
    await expect(result).rejects.toThrow("AI_TIMEOUT");
  });
  test("local budget bounds concurrency and requests", () => {
    const key = crypto.randomUUID(),
      release = reserveRequest(key);
    expect(() => reserveRequest(key)).toThrow("AI_USAGE_LIMIT");
    release();
    for (let i = 1; i < 12; i++) reserveRequest(key)();
    expect(() => reserveRequest(key)).toThrow("AI_USAGE_LIMIT");
  });
});

describe("COP-3 human approval envelopes", () => {
  const key = "a".repeat(43),
    scope = { organizationId: "A", verifiedUserId: "U" };
  test("signature binds exact values, user, tenant, expiration and retry operation ID", () => {
    const proposal = signProposal(
      { displayName: "Cliente Teste", kind: "PERSON" },
      scope,
      key,
      1000,
    );
    const first = verifyProposal(proposal.token, scope, key, 1001);
    expect(first.displayName).toBe("Cliente Teste");
    expect(verifyProposal(proposal.token, scope, key, 1002).operationId).toBe(
      first.operationId,
    );
    for (const other of [
      { ...scope, organizationId: "B" },
      { ...scope, verifiedUserId: "V" },
    ])
      expect(() => verifyProposal(proposal.token, other, key, 1002)).toThrow(
        "AI_PROPOSAL_INVALID",
      );
    expect(() => verifyProposal(proposal.token, scope, key, 601001)).toThrow(
      "AI_PROPOSAL_INVALID",
    );
    expect(() =>
      verifyProposal(proposal.token.replace(/.$/u, "!"), scope, key, 1002),
    ).toThrow();
    const [body, signature] = proposal.token.split(".");
    if (!body) throw Error("fixture");
    const changed = Buffer.from(
      Buffer.from(body, "base64url")
        .toString()
        .replace("Cliente Teste", "Outro Cliente"),
    ).toString("base64url");
    expect(() =>
      verifyProposal(`${changed}.${signature}`, scope, key, 1002),
    ).toThrow("AI_PROPOSAL_INVALID");
  });
  test("rejects extra properties and inferred invalid customer kind", () => {
    expect(() =>
      customerValues({
        display_name: "Teste",
        kind: "OWNER",
        organizationId: "B",
      }),
    ).toThrow();
    expect(() => customerValues({ display_name: "Teste" })).toThrow();
  });
});
