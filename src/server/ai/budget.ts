import "server-only";
import { AiError } from "./types";

const windows = new Map<
  string,
  { until: number; requests: number; running: boolean }
>();
// Development guard only. A deployed multi-instance budget needs durable accounting.
export function reserveRequest(key: string, now = Date.now()): () => void {
  for (const [id, entry] of windows)
    if (entry.until <= now && !entry.running) windows.delete(id);
  let entry = windows.get(key);
  if (!entry || entry.until <= now) {
    entry = { until: now + 60 * 60_000, requests: 0, running: false };
    if (windows.size >= 1000) throw new AiError("AI_USAGE_LIMIT");
    windows.set(key, entry);
  }
  if (entry.running || entry.requests >= 12)
    throw new AiError("AI_USAGE_LIMIT");
  entry.requests++;
  entry.running = true;
  return () => {
    entry.running = false;
  };
}
