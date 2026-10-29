import "server-only";
import { AiError, type ProviderId } from "./types";

type Environment = Readonly<Record<string, string | undefined>>;
export function pilotEnabled(env: Environment = process.env): boolean {
  return (
    env.JABOTIOS_AI_ENABLED === "true" &&
    env.NODE_ENV !== "production" &&
    !env.VERCEL
  );
}
export function providerId(value: unknown): ProviderId {
  if (
    value === "anthropic" ||
    value === "foundry" ||
    value === "openai" ||
    value === "gemini"
  )
    return value;
  throw new AiError("AI_PROVIDER_INVALID");
}
export function defaultProvider(env: Environment = process.env): ProviderId {
  return providerId(env.JABOTIOS_AI_PROVIDER ?? "anthropic");
}
export type ProviderConfiguration = {
  id: ProviderId;
  model: string;
  key: string;
  url: string;
  maxOutputTokens: number;
};
export function providerConfiguration(
  id: ProviderId,
  env: Environment = process.env,
): ProviderConfiguration {
  const prefix = id === "foundry" ? "FOUNDRY" : id.toUpperCase();
  const key = env[`${prefix}_API_KEY`];
  const model =
    env[id === "foundry" ? "FOUNDRY_DEPLOYMENT" : `${prefix}_MODEL`];
  if (!key || !model || !/^[a-zA-Z0-9._-]{1,120}$/u.test(model))
    throw new AiError("AI_CONFIGURATION_MISSING");
  let url: string;
  if (id === "foundry") {
    const endpoint = new URL(env.FOUNDRY_ENDPOINT ?? "https://invalid.invalid");
    if (
      endpoint.protocol !== "https:" ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash ||
      endpoint.port ||
      !/^[a-z0-9-]+\.(?:openai\.azure\.com|services\.ai\.azure\.com)$/u.test(
        endpoint.hostname,
      ) ||
      !["/", "/openai/v1", "/openai/v1/", "/openai/v1/responses"].includes(
        endpoint.pathname,
      )
    )
      throw new AiError("AI_ENDPOINT_INVALID");
    url = `${endpoint.origin}/openai/v1/responses`;
  } else if (id === "anthropic") url = "https://api.anthropic.com/v1/messages";
  else if (id === "openai") url = "https://api.openai.com/v1/responses";
  else
    url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  return { id, model, key, url, maxOutputTokens: 1024 };
}
export function availableProviders(
  env: Environment = process.env,
): ProviderId[] {
  return (["anthropic", "foundry", "openai", "gemini"] as const).filter(
    (id) => {
      try {
        providerConfiguration(id, env);
        return true;
      } catch {
        return false;
      }
    },
  );
}
