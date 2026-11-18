import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runDecisionConsultation } from "../../src/server/ai/decision";
import { toolDefinitions } from "../../src/server/ai/tools";

beforeEach(() => {
  vi.stubEnv(
    "MICROSOFT_DECISION_ENDPOINT",
    "https://test.services.ai.azure.com/providers/microsoft/v1/systemone",
  );
  vi.stubEnv("MICROSOFT_DECISION_API_KEY", "test");
  vi.stubEnv("MICROSOFT_DECISION_DEPLOYMENT", "Decision-1");
});
afterEach(() => vi.unstubAllEnvs());
test("Decision is a typed selection and runs only a registered read, never a simulated generative call", async () => {
  const execute = vi.fn(async () => ({ items: [] }));
  const transport: typeof fetch = async (url, init) => {
    expect(String(url)).toContain("/providers/microsoft/v1/systemone");
    expect(init?.redirect).toBe("error");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("Decision-1");
    expect(body.questions.route.type).toBe("choice");
    expect(body.questions.route.criteria.prepare_customer).toBeUndefined();
    return new Response(
      JSON.stringify({
        model: "microsoft-decision-1",
        answers: {
          route: {
            type: "choice",
            choice: "get_open_requests",
            confidence: 0.98,
          },
        },
        usage: { input_tokens: 100, output_tokens: 10 },
      }),
    );
  };
  const result = await runDecisionConsultation(
    "Demandas abertas?",
    { definitions: toolDefinitions, execute },
    transport,
  );
  expect(execute).toHaveBeenCalledExactlyOnceWith("get_open_requests", "{}");
  expect(result.traces).toHaveLength(2);
  expect(result.text).toContain("montada pela aplicação");
  expect(result.model).toBe("Decision-1");
});
test.each(["execute_sql", "prepare_customer", "another_tenant"])(
  "rejects out-of-catalog decision %s",
  async (choice) => {
    const execute = vi.fn(),
      transport: typeof fetch = async () =>
        new Response(
          JSON.stringify({ answers: { route: { type: "choice", choice } } }),
        );
    await expect(
      runDecisionConsultation(
        "x",
        { definitions: toolDefinitions, execute },
        transport,
      ),
    ).rejects.toThrow("AI_INVALID_RESPONSE");
    expect(execute).not.toHaveBeenCalled();
  },
);
test("NONE executes nothing and invalid endpoints receive no credentials", async () => {
  const execute = vi.fn(),
    transport = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            answers: { route: { type: "choice", choice: "NONE" } },
          }),
        ),
    );
  const result = await runDecisionConsultation(
    "Cadastre alguém",
    { definitions: toolDefinitions, execute },
    transport,
  );
  expect(result.traces).toHaveLength(1);
  expect(execute).not.toHaveBeenCalled();
  vi.stubEnv(
    "MICROSOFT_DECISION_ENDPOINT",
    "https://evil.example/providers/microsoft/v1/systemone",
  );
  await expect(
    runDecisionConsultation(
      "x",
      { definitions: toolDefinitions, execute },
      transport,
    ),
  ).rejects.toThrow("AI_ENDPOINT_INVALID");
  expect(transport).toHaveBeenCalledOnce();
});
