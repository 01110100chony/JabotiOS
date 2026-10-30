import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
const directory = "docs/implementation/evidence/FOREST-6-9/screenshots";
async function login(page: Page, email = "one@example.test") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
}
async function screenshot(page: Page, name: string) {
  mkdirSync(directory, { recursive: true });
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await page.screenshot({
    path: `${directory}/${name}.png`,
    fullPage: true,
    caret: "initial",
    animations: "disabled",
  });
}
async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
test("login sentence keeps its contrast in both themes without changing the forest background", async ({
  page,
}) => {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/login");
    const sentence = page.locator(".auth-story h2 em");
    await expect(sentence).toHaveCSS("color", "rgb(215, 230, 178)");
    await expect(page.locator(".auth-story")).toHaveCSS(
      "background-color",
      "rgb(23, 60, 49)",
    );
    await screenshot(page, `login-${theme}-1440`);
  }
});
test("calendar month/day navigation, historical dates and both themes work at all required widths", async ({
  page,
}) => {
  test.setTimeout(180000);
  await login(page);
  await page.goto("/o/equipe-unica/calendar?date=2026-10-18");
  await expect(
    page.getByRole("table", { name: "Calendário de outubro de 2026" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Mês anterior", exact: true }).click();
  await expect(page).toHaveURL(/date=2026-09-01/u);
  await expect(
    page.getByRole("table", { name: "Calendário de setembro de 2026" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Próximo mês", exact: true }).click();
  await expect(page).toHaveURL(/date=2026-10-01/u);
  await page.getByLabel("Dia da agenda", { exact: true }).fill("2018-11-04");
  await page.getByRole("button", { name: "Consultar agenda" }).click();
  await expect(
    page.getByRole("table", { name: "Calendário de novembro de 2018" }),
  ).toBeVisible();
  await expect(page.locator("#calendar-day-title")).toContainText(
    "4 de novembro",
  );
  await page.getByLabel("Incluir visitas canceladas").check();
  await page.getByRole("button", { name: "Consultar agenda" }).click();
  await expect(page).toHaveURL(/history=1/u);
  await page.getByRole("link", { name: "Hoje", exact: true }).click();
  await expect(page.getByLabel("Incluir visitas canceladas")).toBeChecked();
  for (const theme of ["light", "dark"]) {
    await expect(page.getByLabel("Aparência", { exact: true })).toBeEnabled();
    await page.getByLabel("Aparência", { exact: true }).selectOption(theme);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await fits(page);
      await expect(
        page.locator(".calendar-day-link[aria-current='date']"),
      ).toHaveCount(1);
      if (width === 390 || width === 1440)
        await screenshot(page, `calendar-${theme}-${width}`);
    }
  }
});
test("financial charts preserve exact labels, fees without base, rates, scope and home framing", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  await login(page);
  await page.goto("/o/equipe-unica/analytics?group=finance");
  const charts = page.getByRole("region", { name: "Gráficos dos indicadores" });
  await expect(charts).toBeVisible();
  await expect(
    charts.getByRole("heading", { name: "Movimento financeiro" }),
  ).toBeVisible();
  await expect(
    charts.getByRole("heading", { name: "Posição a receber" }),
  ).toBeVisible();
  const value = await page
    .locator(".analytics-card")
    .filter({ hasText: "Recebido bruto" })
    .locator("strong")
    .first()
    .innerText();
  await expect(
    charts
      .locator("li")
      .filter({ hasText: "Recebido bruto" })
      .locator("strong"),
  ).toHaveText(value);
  for (const theme of ["light", "dark"]) {
    await expect(page.getByLabel("Aparência", { exact: true })).toBeEnabled();
    await page.getByLabel("Aparência", { exact: true }).selectOption(theme);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await fits(page);
      if (width === 390 || width === 1440)
        await screenshot(page, `finance-charts-${theme}-${width}`);
    }
  }
  await page.goto("/o/equipe-unica/analytics?group=commercial");
  await expect(page.locator(".rate-chart")).toBeVisible();
  await screenshot(page, "commercial-rate-dark-1440");
  await page.goto("/o/equipe-unica");
  const empty = page.locator(".attention-intro .empty-state");
  await expect(empty).toBeVisible();
  const box = await empty.boundingBox(),
    paragraph = await empty.locator(":scope > p").boundingBox();
  expect(box).not.toBeNull();
  expect(paragraph).not.toBeNull();
  expect(
    Math.abs(
      (box?.x ?? 0) +
        (box?.width ?? 0) / 2 -
        ((paragraph?.x ?? 0) + (paragraph?.width ?? 0) / 2),
    ),
  ).toBeLessThan(2);
  await screenshot(page, "home-framing-dark-1440");
  const worker = await browser.newPage();
  await login(worker, "worker@example.test");
  await worker.goto("/o/equipe-unica/calendar?date=2026-10-18");
  await expect(worker.locator(".calendar-legend")).not.toContainText(
    "Prazos de entrega têxtil",
  );
  await worker.goto("/o/equipe-unica/analytics");
  await expect(worker.getByRole("main")).not.toContainText("R$");
  await expect(
    worker.getByRole("heading", { name: "Movimento financeiro" }),
  ).toHaveCount(0);
  await worker.close();
});
