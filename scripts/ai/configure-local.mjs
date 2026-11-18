import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";

const path = process.argv[2];
if (!path)
  throw Error(
    "Provide the credential-text file path; values are never printed.",
  );
const source = readFileSync(path, "utf8");
const read = (pattern) => source.match(pattern)?.[1]?.trim();
const entries = {
  ANTHROPIC_API_KEY: read(/^ANTHROPIC_API\s*=\s*(.+)$/mu),
  FOUNDRY_API_KEY: read(/^FOUNDRY_KEY\s*=\s*(.+)$/mu),
  FOUNDRY_ENDPOINT: read(/^AZURE FOUNDRY ENDPOINT\s*=\s*(.+)$/mu),
  GEMINI_API_KEY: read(/^GOOGLE_GENERATIVE_AI_API_KEY\s*=\s*(.+)$/mu),
  MICROSOFT_DECISION_ENDPOINT: read(
    /^ENDPOINT\s*=\s*(https:\/\/[^\s]+\/systemone)$/mu,
  ),
  MICROSOFT_DECISION_API_KEY: read(/^KEY\s*=\s*(.+)$/mu),
  JABOTIOS_AI_PROPOSAL_SECRET: randomBytes(32).toString("base64url"),
  JABOTIOS_AI_PROVIDER: "anthropic",
  JABOTIOS_AI_ENABLED: "true",
};
const target = ".env.local";
let text = existsSync(target) ? readFileSync(target, "utf8") : "";
const added = [];
for (const [key, value] of Object.entries(entries)) {
  if (!value || new RegExp(`^${key}=`, "mu").test(text)) continue;
  text += `\n${key}=${JSON.stringify(value)}`;
  added.push(key);
}
writeFileSync(target, text + "\n", { mode: 0o600 });
console.log(
  JSON.stringify({
    added,
    note: "Model/deployment IDs must be verified separately. Existing values preserved.",
  }),
);
