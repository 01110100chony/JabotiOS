import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { afterAll, expect, test } from "vitest";
import { createProvider } from "../../src/server/ai/providers";
import { providerConfiguration } from "../../src/server/ai/config";
import { runCopilot } from "../../src/server/ai/orchestrator";
import {
  demoOrder,
  toolDefinitions,
  validateToolArguments,
  createTools,
} from "../../src/server/ai/tools";
import { copilotFixture } from "../support/copilot";
import { runDecisionConsultation } from "../../src/server/ai/decision";

const evidence: unknown[] = [];
afterAll(() => {
  mkdirSync("docs/implementation/evidence/COP", { recursive: true });
  const path = "docs/implementation/evidence/COP/provider-smoke.json";
  const previous: unknown[] = existsSync(path)
    ? JSON.parse(readFileSync(path, "utf8"))
    : [];
  writeFileSync(
    "docs/implementation/evidence/COP/provider-smoke.json",
    JSON.stringify([...previous, ...evidence], null, 2) + "\n",
  );
});
test("Foundry direct inference", async () => {
  const model = createProvider(providerConfiguration("foundry"));
  const start = Date.now();
  const result = await model.turn({
    prompt: "Responda apenas: conexão confirmada",
    instructions: "Responda brevemente em português.",
    tools: [],
    signal: AbortSignal.timeout(20000),
  });
  evidence.push({
    case: "inference",
    provider: model.id,
    model: model.model,
    text: result.text,
    elapsedMs: Date.now() - start,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
  });
  expect(result.text).toBeTruthy();
});
for (const id of ["foundry", "anthropic"] as const)
  test(`${id} structural call, executed handler, correlated result and final answer`, async () => {
    const model = createProvider(providerConfiguration(id));
    const definition = toolDefinitions.find(
      (tool) => tool.name === "get_demo_service_order",
    );
    if (!definition) throw Error("fixture");
    let executions = 0;
    const result = await runCopilot({
      prompt:
        "Consulte a ferramenta get_demo_service_order para TEST-001 e informe o status e a pendência exatos. Não use conhecimento prévio.",
      provider: model,
      tools: {
        definitions: [definition],
        execute: async (name, raw) => {
          validateToolArguments(name, raw);
          executions++;
          return demoOrder();
        },
      },
    });
    evidence.push({ case: "deterministic_fixture", ...result });
    expect(executions).toBeGreaterThan(0);
    expect(result.traces[0]?.callId).toBeTruthy();
    expect(result.text.toLowerCase()).toContain("checklist");
  });
test("Foundry tool reads actual synthetic JabotiOS PostgreSQL using runtime/RLS", async () => {
  const fixture = await copilotFixture();
  try {
    const tools = createTools(
      fixture.pool,
      fixture.ownerA,
      fixture.slugA,
      fixture.orgA,
    );
    const definition = tools.definitions.find(
      (tool) => tool.name === "search_customers",
    );
    if (!definition) throw Error("fixture");
    const result = await runCopilot({
      prompt:
        "Use search_customers com prefix Silva e informe somente os nomes encontrados nesta equipe sintética.",
      provider: createProvider(providerConfiguration("foundry")),
      tools: { definitions: [definition], execute: tools.execute },
    });
    evidence.push({ case: "real_jabotiOS_synthetic_database", ...result });
    expect(result.traces.length).toBeGreaterThan(0);
    expect(result.text).toContain("Silva Sintético A");
    expect(result.text).not.toContain("Sintético B");
  } finally {
    await fixture.pool.end();
  }
});

test("Microsoft Decisions typed selection executes a real JabotiOS read", async () => {
  const fixture = await copilotFixture();
  try {
    const result = await runDecisionConsultation(
      "Quais demandas de atendimento estão abertas?",
      createTools(fixture.pool, fixture.ownerA, fixture.slugA, fixture.orgA),
    );
    evidence.push({ case: "real_microsoft_decisions_and_jabotiOS", ...result });
    expect(result.traces[1]?.name).toBe("get_open_requests");
    expect(result.traces[1]?.output).toBe('{"items":[]}');
  } finally {
    await fixture.pool.end();
  }
});
