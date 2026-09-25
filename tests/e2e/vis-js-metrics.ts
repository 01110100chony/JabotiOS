import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Browser, BrowserContext } from "@playwright/test";

export async function captureCustomerClientJs(
  browser: Browser,
  signedInContext: BrowserContext,
  outputDirectory: string,
) {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3100",
    storageState: await signedInContext.storageState(),
    viewport: { width: 1440, height: 900 },
  });
  try {
    const page = await context.newPage();
    await page.goto("/o/equipe-beta/customers");
    await page.waitForLoadState("networkidle");
    const metrics = await page.evaluate(() => {
      const scripts = performance
        .getEntriesByType("resource")
        .filter(
          (entry) =>
            entry.name.includes("/_next/static/chunks/") &&
            entry.name.includes(".js"),
        ) as PerformanceResourceTiming[];
      return {
        chunks: scripts.length,
        encodedBytes: scripts.reduce(
          (sum, entry) => sum + entry.encodedBodySize,
          0,
        ),
        transferBytes: scripts.reduce(
          (sum, entry) => sum + entry.transferSize,
          0,
        ),
      };
    });
    mkdirSync(outputDirectory, { recursive: true });
    writeFileSync(
      join(outputDirectory, "client-js.json"),
      `${JSON.stringify(
        { route: "/o/equipe-beta/customers", mode: "Next dev", ...metrics },
        null,
        2,
      )}\n`,
    );
  } finally {
    await context.close();
  }
}
