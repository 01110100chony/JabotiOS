import "server-only";
import { createHash } from "node:crypto";

const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const MAX_KEYS = 10_000;
const CLEANUP_INTERVAL_MS = 60_000;

type AttemptWindow = {
  count: number;
  resetAt: number;
};

const attempts = new Map<string, AttemptWindow>();
let nextCleanupAt = 0;

export function consumeLoginAttempt(key: string, now = Date.now()): boolean {
  if (now >= nextCleanupAt) {
    for (const [storedKey, window] of attempts) {
      if (window.resetAt <= now) attempts.delete(storedKey);
    }
    nextCleanupAt = now + CLEANUP_INTERVAL_MS;
  }
  // Bound retained key size and avoid storing raw address/email values.
  const storedKey = createHash("sha256").update(key).digest("hex");
  const current = attempts.get(storedKey);
  if (!current || current.resetAt <= now) {
    // Do not evict active limits to admit attacker-controlled new keys.
    if (!current && attempts.size >= MAX_KEYS) return false;
    attempts.set(storedKey, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (current.count >= MAX_ATTEMPTS) return false;
  current.count += 1;
  return true;
}

export function clearLoginAttempts(key: string): void {
  attempts.delete(createHash("sha256").update(key).digest("hex"));
}
