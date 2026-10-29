import { writeFileSync } from "node:fs";
process.loadEnvFile(".env.local");
const endpoints = [
  [
    "anthropic",
    "https://api.anthropic.com/v1/models",
    {
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
  ],
  [
    "foundry",
    `${new URL(process.env.FOUNDRY_ENDPOINT).origin}/openai/v1/models`,
    { "api-key": process.env.FOUNDRY_API_KEY },
  ],
  [
    "gemini",
    "https://generativelanguage.googleapis.com/v1beta/models",
    { "x-goog-api-key": process.env.GEMINI_API_KEY },
  ],
];
const report = [];
for (const [provider, url, headers] of endpoints) {
  if (Object.values(headers).some((value) => !value)) continue;
  try {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!response.ok) {
      report.push({ provider, status: response.status });
      await response.body?.cancel();
      continue;
    }
    const data = await response.json();
    report.push({
      provider,
      status: response.status,
      models: (data.data ?? data.models ?? []).slice(0, 80).map((model) => ({
        id: model.id ?? model.name,
        displayName: model.display_name ?? model.displayName,
        methods: model.supportedGenerationMethods,
      })),
    });
  } catch (error) {
    report.push({
      provider,
      error: "NETWORK_OR_TIMEOUT",
      code: error.cause?.code ?? error.code,
    });
  }
}
writeFileSync(
  "docs/implementation/AI_MODEL_DISCOVERY.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
