import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

// Read-only local visual evidence; never sends a question to a paid AI provider.
const originUrl = new URL(
  process.env.JABOTIOS_FOREST_ORIGIN ?? "http://127.0.0.1:3300",
);
if (originUrl.hostname !== "127.0.0.1" || originUrl.protocol !== "http:")
  throw Error("FOREST_INSPECTION_REQUIRES_LOCAL_PREVIEW");
const origin = originUrl.origin;
const directory = "docs/implementation/evidence/FOREST";
mkdirSync(`${directory}/screenshots`, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  await page.goto(`${origin}/login`);
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL("**/organizations");
  const contrast = [];
  const pairs = [
    ["text-primary", "background", 4.5],
    ["text-secondary", "surface", 4.5],
    ["accent", "surface", 4.5],
    ["sidebar-text", "sidebar-bg", 4.5],
    ["sidebar-muted", "sidebar-bg", 4.5],
    ["nav-active-text", "nav-active", 4.5],
    ["on-action", "action-bg", 4.5],
    ["negative", "negative-bg", 4.5],
    ["positive", "positive-bg", 4.5],
    ["warning", "warning-bg", 4.5],
    ["border-strong", "surface", 3],
    ["border-strong", "background", 3],
    ["focus", "background", 3],
  ];
  function luminance(hex) {
    const rgb = hex.trim().replace(/^#/u, "");
    if (!/^[a-f0-9]{6}$/iu.test(rgb)) throw Error("UNEXPECTED_TOKEN_COLOR");
    const channels = [0, 2, 4].map((offset) => {
      const value = parseInt(rgb.slice(offset, offset + 2), 16) / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  for (const theme of ["light", "dark"]) {
    await page.goto(`${origin}/o/equipe-unica`);
    const control = page.getByLabel("Aparência", { exact: true });
    await control.waitFor();
    await page.waitForFunction(
      () => !document.querySelector('[aria-label="Aparência"]')?.disabled,
    );
    await control.selectOption(theme);
    await page.waitForFunction(
      (expected) => document.documentElement.dataset.theme === expected,
      theme,
    );
    for (const [foreground, background, minimum] of pairs) {
      const [fg, bg] = await page.evaluate(
        ([first, second]) => {
          const style = getComputedStyle(document.documentElement);
          return [
            style.getPropertyValue(`--${first}`),
            style.getPropertyValue(`--${second}`),
          ];
        },
        [foreground, background],
      );
      const a = luminance(fg),
        b = luminance(bg);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      contrast.push({
        theme,
        foreground,
        background,
        ratio: Number(ratio.toFixed(2)),
        minimum,
        pass: ratio >= minimum,
      });
    }
    for (const [name, path] of [
      ["home", ""],
      ["copilot", "/copilot"],
      ["analytics", "/analytics"],
      ["finance-metrics", "/analytics?group=finance"],
      ["customers", "/customers"],
    ]) {
      await page.goto(`${origin}/o/equipe-unica${path}`);
      await page.getByRole("heading", { level: 1 }).waitFor();
      await page.waitForFunction(
        () => !document.querySelector('[aria-label="Aparência"]')?.disabled,
      );
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement)
            document.activeElement.blur();
          window.scrollTo({ top: 0, behavior: "instant" });
        });
        await page.screenshot({
          path: `${directory}/screenshots/after-${name}-${theme}-${width}.png`,
          fullPage: true,
          caret: "initial",
          animations: "disabled",
        });
      }
    }
  }
  writeFileSync(
    `${directory}/contrast.json`,
    JSON.stringify(contrast, null, 2) + "\n",
  );
  if (contrast.some((pair) => !pair.pass))
    throw Error("FOREST_TOKEN_CONTRAST_FAILED");
  // Render the existing failure message in a separate, unauthenticated context.
  for (const colorScheme of ["light", "dark"]) {
    const errorPage = await browser.newPage({ colorScheme });
    await errorPage.goto(`${origin}/login?error=invalid_credentials`);
    await errorPage.locator(".form-message[role='alert']").waitFor();
    for (const width of [390, 1440]) {
      await errorPage.setViewportSize({ width, height: 1000 });
      await errorPage.screenshot({
        path: `${directory}/screenshots/after-error-${colorScheme}-${width}.png`,
        fullPage: true,
        caret: "initial",
      });
    }
    await errorPage.close();
  }
  await page.goto(`${origin}/o/equipe-unica/copilot`);
  await page.locator(".jaboti-figure").waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector(".jaboti-scene")?.getAttribute("data-playing") ===
      "true",
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  async function sample(animated) {
    await page.locator(".jaboti-figure").evaluate((figure, enabled) => {
      figure.style.animationPlayState = enabled ? "running" : "paused";
    }, animated);
    const before = (await cdp.send("Performance.getMetrics")).metrics;
    const start = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const elapsedMs = performance.now() - start;
    const after = (await cdp.send("Performance.getMetrics")).metrics;
    const delta = (name) =>
      (after.find((metric) => metric.name === name)?.value ?? 0) -
      (before.find((metric) => metric.name === name)?.value ?? 0);
    return {
      animated,
      elapsedMs: Math.round(elapsedMs),
      taskMs: Math.round(delta("TaskDuration") * 1000),
      scriptMs: Math.round(delta("ScriptDuration") * 1000),
      layoutMs: Math.round(delta("LayoutDuration") * 1000),
      styleMs: Math.round(delta("RecalcStyleDuration") * 1000),
    };
  }
  const performanceResult = {
    node: process.version,
    technique:
      "136 static SVG text rows/layers; CSS opacity, 20 steps per 12 seconds; no animation-frame loop",
    scope:
      "Chromium desktop task metrics; excludes GPU/power and physical low-end device validation",
    samples: [await sample(false), await sample(true)],
  };
  writeFileSync(
    `${directory}/performance.json`,
    JSON.stringify(performanceResult, null, 2) + "\n",
  );
  console.log(
    `FOREST_INSPECTION=PASS contrast=${contrast.length}/${contrast.length} screenshots=24`,
  );
} finally {
  await browser.close();
}
