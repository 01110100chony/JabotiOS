import { mkdirSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { authenticatedGet } from "./authenticated-get";
async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
}
test("M14 pilot has six cards, on-demand groups, exact labeled export and accessible mobile layout", async ({
  page,
}) => {
  test.setTimeout(180000);
  await login(page, "one@example.test");
  await page.goto("/o/equipe-unica/analytics");
  await expect(
    page.getByRole("heading", { name: "Indicadores", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".analytics-card")).toHaveCount(6);
  await expect(
    page.getByText("Carga agendada da equipe", { exact: true }),
  ).toHaveCount(0);
  mkdirSync("docs/implementation/evidence/M14/screenshots", {
    recursive: true,
  });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator("h1")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `docs/implementation/evidence/M14/screenshots/analytics-${width}.png`,
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("link", { name: "Orçamentos", exact: true })
    .last()
    .click();
  await expect(page.locator(".analytics-card")).toHaveCount(7);
  await expect(
    page
      .locator(".analytics-card")
      .filter({ hasText: "Conversão da coorte enviada" }),
  ).toContainText(/Sem base|%/u);
  await page.getByRole("link", { name: "Financeiro", exact: true }).click();
  await expect(page.locator(".analytics-card")).toHaveCount(8);
  await page.getByLabel("Início (inclusive)").fill("2026-09-01");
  await page.getByLabel("Fim (não incluído)").fill("2026-10-01");
  await page.getByRole("button", { name: "Aplicar período" }).click();
  await expect(page).toHaveURL(/start=2026-09-01.*end=2026-10-01/u);
  await expect(page.locator(".analytics-context")).toContainText(
    "01/09/2026 até 01/10/2026",
  );
  const composition = page.locator("main .analytics-card summary").first();
  // App Router may restore route focus after the new report first renders.
  // Resolve/focus the current summary again until that navigation work settles.
  await expect(async () => {
    await composition.focus();
    await expect(composition).toBeFocused({ timeout: 500 });
  }).toPass({ timeout: 10000 });
  await composition.press("Enter");
  await expect(
    page
      .locator("details")
      .filter({ has: page.getByText("Principal emitido", { exact: true }) }),
  ).toHaveAttribute("open", "");
  const download = page.waitForEvent("download");
  await page
    .getByRole("link", { name: "Exportar esta seleção em CSV" })
    .click();
  const file = await download,
    path = await file.path();
  if (!path) throw Error("missing export");
  const csv = readFileSync(path, "utf8");
  expect(csv).toContain('"start";"2026-09-01"');
  expect(csv).toContain("America/Sao_Paulo");
  expect(csv).toContain("MC-008");
  expect(csv).not.toContain("MC-009");
  expect(csv).toContain("knowledgeAt");
  const invalid = await authenticatedGet(
    page,
    "/o/equipe-unica/analytics/export?start=2026-09-01&start=2026-09-02",
  );
  expect(invalid.status()).toBe(400);
});
test("M14 worker direct/export denial, manager access and anonymous export denial", async ({
  browser,
}) => {
  const anonymous = await browser.newContext();
  expect(
    (await anonymous.request.get("/o/equipe-unica/analytics/export")).status(),
  ).toBe(401);
  await anonymous.close();
  const worker = await browser.newContext(),
    page = await worker.newPage();
  await login(page, "worker@example.test");
  await page.goto("/o/equipe-unica/analytics");
  await expect(
    page.getByRole("heading", { name: "Meus indicadores", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".analytics-card")).toHaveCount(3);
  expect(await page.locator("main").innerText()).not.toMatch(
    /R\$|Recebido após|Saldo a receber/u,
  );
  expect(
    (
      await authenticatedGet(
        page,
        "/o/equipe-unica/analytics/export?group=finance",
      )
    ).status(),
  ).toBe(403);
  expect(
    (
      await authenticatedGet(page, "/o/equipe-unica/analytics/export?group=all")
    ).status(),
  ).toBe(403);
  await page.goto("/o/equipe-unica/analytics?group=finance");
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "não está disponível",
  );
  await worker.close();
  const manager = await browser.newContext(),
    mp = await manager.newPage();
  await login(mp, "multi@example.test");
  await mp.goto("/o/equipe-beta/analytics");
  await expect(mp.locator(".analytics-card")).toHaveCount(6);
  await expect(
    mp.getByText("Produção em andamento", { exact: true }),
  ).toBeVisible();
  expect(
    (await authenticatedGet(mp, "/o/equipe-unica/analytics/export")).status(),
  ).toBe(403);
  await manager.close();
});
