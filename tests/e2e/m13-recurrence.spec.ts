import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { runTestSql } from "../support/postgres";
test("M13 mobile recurrence creates nominal dates, preserves failed operation and converts only once", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(20000);
  const marker = `Manutenção M13 ${randomUUID().slice(0, 8)}`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  await page.goto("/o/equipe-unica/customers");
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(marker);
  await page.getByLabel(/Tipo/u).selectOption("PERSON");
  await page
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: marker, exact: true }),
  ).toBeVisible();
  await page.goto("/o/equipe-unica/recurrence");
  await expect(
    page.getByRole("heading", { name: "Recorrências", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Nova recorrência", exact: true })
    .click();
  const create = page.getByRole("form", {
    name: "Nova recorrência",
    exact: true,
  });
  const select = create.getByRole("combobox", { name: "Cliente", exact: true });
  await select.selectOption({ label: marker });
  await create.getByLabel("Descrição", { exact: true }).fill(marker);
  await create.getByLabel("Data âncora", { exact: true }).fill("2027-01-31");
  await create
    .getByLabel("Vigência a partir de", { exact: true })
    .fill("2027-01-01");
  await create
    .getByRole("button", { name: "Novo planejamento", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Operação registrada.");
  // Read back through navigation so a restored dialog never hides the result.
  await page.goto("/o/equipe-unica/recurrence?through=2027-04-30");
  const rule = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: marker, exact: true }) });
  const generate = rule.getByRole("form", {
    name: `Gerar ${marker}`,
    exact: true,
  });
  await generate.getByLabel("Gerar até", { exact: true }).fill("2027-04-30");
  await generate
    .getByRole("button", { name: "Gerar ocorrências", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Operação registrada.");
  await page.goto("/o/equipe-unica/recurrence?through=2027-04-30");
  const occurrence = page
    .locator('[data-testid^="recurrence-occurrence-"]')
    .filter({ has: page.getByRole("heading", { name: marker, exact: true }) })
    .filter({ hasText: "2027-01-31" });
  await expect(occurrence).toBeVisible();
  await occurrence.getByText("Adiar ou dispensar", { exact: true }).click();
  const snooze = occurrence.getByRole("form", {
    name: "Adiar ocorrência 2027-01-31",
    exact: true,
  });
  const key = await snooze
    .locator('input[name="clientOperationId"]')
    .inputValue();
  await snooze.getByLabel("Adiar até", { exact: true }).fill("2027-02-15");
  await snooze.evaluate((f) => {
    const x = document.createElement("input");
    x.name = "organizationId";
    x.value = "forged";
    x.type = "hidden";
    f.append(x);
  });
  await snooze
    .getByRole("button", { name: "Adiar ocorrência", exact: true })
    .click();
  await expect(snooze.getByRole("alert")).toHaveText(
    "Os dados enviados não correspondem a esta operação.",
  );
  expect(
    await snooze.locator('input[name="clientOperationId"]').inputValue(),
  ).toBe(key);
  await snooze
    .locator('input[name="organizationId"]')
    .evaluate((e) => e.remove());
  await snooze
    .getByRole("button", { name: "Adiar ocorrência", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Operação registrada.");
  await page.goto("/o/equipe-unica/recurrence?through=2027-04-30");
  await expect(occurrence).toContainText("Adiada para 2027-02-15");
  const dir = "docs/implementation/evidence/M13/screenshots";
  mkdirSync(dir, { recursive: true });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `${dir}/recurrence-${width}.png`,
      fullPage: true,
    });
  }
  await occurrence
    .getByRole("button", { name: "Criar demanda", exact: true })
    .click();
  await expect(page).toHaveURL(/\/intake\?/u);
  const org = runTestSql(
    "SELECT id FROM app.organizations WHERE slug='equipe-unica'",
  );
  expect(
    runTestSql(
      `SELECT count(*) FROM app.service_requests WHERE organization_id='${org}' AND description='${marker}' AND source='RECURRENCE' AND recurrence_occurrence_id IS NOT NULL`,
    ),
  ).toBe("1");
  const worker = await browser.newPage();
  await worker.goto("/login");
  await worker.getByLabel("Email", { exact: true }).fill("worker@example.test");
  await worker.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await worker.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(worker).toHaveURL(/\/organizations/u);
  await worker.goto("/o/equipe-unica/recurrence");
  await expect(worker).toHaveURL(/\/o\/equipe-unica\?error=FORBIDDEN/u);
  await worker.close();
});
