import type { Page } from "@playwright/test";

// Chromium sends Secure cookies on trustworthy HTTP loopback; Playwright's Node
// request client does not. Exercise the authenticated browser transport itself.
export async function authenticatedGet(page: Page, target: string) {
  const result = await page.evaluate(async (path) => {
    const url = new URL(path, window.location.href);
    if (url.origin !== window.location.origin)
      throw Error("AUTHENTICATED_PROBE_REQUIRES_SAME_ORIGIN");
    const response = await fetch(url, {
      credentials: "same-origin",
      signal: AbortSignal.timeout(30_000),
    });
    return {
      status: response.status,
      bytes: Array.from(new Uint8Array(await response.arrayBuffer())),
    };
  }, target);
  return {
    status: () => result.status,
    ok: () => result.status >= 200 && result.status < 300,
    body: async () => Buffer.from(result.bytes),
  };
}
