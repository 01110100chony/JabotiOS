import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { runTestSql } from "../support/postgres";
import { captureCustomerClientJs } from "./vis-js-metrics";

const capture = process.env.VIS_CAPTURE;
const screenshots = join(
  process.cwd(),
  "docs",
  "implementation",
  "evidence",
  "VIS-03A",
  "screenshots",
  capture ?? "final",
);

async function screenshot(
  page: import("@playwright/test").Page,
  name: string,
  fullPage = false,
) {
  if (!capture) return;
  mkdirSync(screenshots, { recursive: true });
  await page.addStyleTag({
    content: "nextjs-portal { display: none !important; }",
  });
  await page.screenshot({ path: join(screenshots, `${name}.png`), fullPage });
}

test("visual pilot keeps customer search, pagination, form identity, and mobile navigation", async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login");
  await page.getByLabel("Email").fill("multi@example.test");
  await page.getByLabel("Senha").fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  await page.getByRole("button", { name: /Equipe Beta/u }).click();
  await expect(page).toHaveURL(/\/o\/equipe-beta$/u);

  await expect(page.getByRole("link", { name: "Visão geral" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await screenshot(page, "01-overview-desktop");

  await page.getByRole("link", { name: "Clientes" }).click();
  await expect(
    page.getByRole("heading", { name: "Nenhum cliente cadastrado" }),
  ).toBeVisible();
  await screenshot(page, "02-customers-empty-desktop");

  const disclosure = page.locator("details", { hasText: "Novo cliente" });
  await expect(disclosure).toHaveAttribute("open", "");
  const operationId = await disclosure
    .locator('input[name="clientOperationId"]')
    .inputValue();
  await disclosure.locator("summary").click();
  await disclosure.locator("summary").click();
  await expect(
    disclosure.locator('input[name="clientOperationId"]'),
  ).toHaveValue(operationId);
  await screenshot(page, "03-create-desktop");

  await page.goto("/o/equipe-beta/customers?error=missing_fields");
  await expect(page.getByRole("alert")).toContainText(
    "Preencha os campos obrigatórios",
  );
  await screenshot(page, "04-error-desktop");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/o/equipe-beta/customers");
  await expect(
    page.getByRole("heading", { name: "Nenhum cliente cadastrado" }),
  ).toBeVisible();
  await screenshot(page, "04b-customers-empty-mobile", true);
  await page.setViewportSize({ width: 1440, height: 900 });

  runTestSql(`
    INSERT INTO app.customers (
      id, organization_id, provenance_source, correlation_id,
      client_operation_id, display_name, kind, email, phone,
      document_number, status
    )
    SELECT
      gen_random_uuid(), organization.id, 'SYSTEM', gen_random_uuid(),
      gen_random_uuid(),
      CASE WHEN item.number = 1
        THEN 'Cliente 01 — Confecções Horizonte e Serviços Técnicos Integrados de Apucarana'
        ELSE 'Cliente ' || lpad(item.number::text, 2, '0') || ' — Ateliê de Apucarana'
      END,
      CASE WHEN item.number % 2 = 0 THEN 'BUSINESS' ELSE 'PERSON' END,
      'cliente' || lpad(item.number::text, 2, '0') || '@example.test',
      '(43) 99999-' || lpad(item.number::text, 4, '0'),
      CASE WHEN item.number % 2 = 0 THEN '12.345.678/0001-99' ELSE NULL END,
      'ACTIVE'
    FROM app.organizations AS organization
    CROSS JOIN generate_series(1, 26) AS item(number)
    WHERE organization.slug = 'equipe-beta';
  `);

  await page.goto("/o/equipe-beta/customers");
  await expect(
    page.getByRole("link", { name: "Próxima página" }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await screenshot(page, "05-customers-filled-desktop", true);
  await page.getByRole("link", { name: "Próxima página" }).click();
  await expect(page).toHaveURL(/page=2/u);
  await expect(page.getByText("Página 2")).toBeVisible();
  await page.getByRole("link", { name: "Página anterior" }).click();

  await page.getByLabel("Buscar por nome").fill("Cliente 01");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(/q=Cliente\+01/u);
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(2);
  await screenshot(page, "06-customers-search-desktop");

  await page.getByLabel("Buscar por nome").fill("Inexistente");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Nenhum cliente encontrado para esta busca",
    }),
  ).toBeVisible();
  await screenshot(page, "07-customers-search-empty-desktop");

  await page.setViewportSize({ width: 834, height: 1112 });
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(
    page.getByRole("dialog", { name: "Navegação principal" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Fechar" })).toBeFocused();
  await screenshot(page, "08-drawer-tablet");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Menu" })).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/o/equipe-beta/customers");
  await screenshot(page, "09-customers-mobile");
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(
    page.getByRole("dialog", { name: "Navegação principal" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Fechar" })).toBeFocused();
  await screenshot(page, "10-drawer-mobile");
  await page.getByRole("button", { name: "Fechar" }).click();
  await expect(page.getByRole("button", { name: "Menu" })).toBeFocused();

  await page.getByText("Novo cliente").click();
  await screenshot(page, "11-create-mobile", true);
  await page.goto("/o/equipe-beta/customers?error=missing_fields");
  await screenshot(page, "12-error-mobile", true);
  await page.goto("/o/equipe-beta/customers?q=Inexistente");
  await screenshot(page, "13-search-empty-mobile");

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/o/equipe-beta/customers");
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await screenshot(page, "14-reflow-320");

  for (const size of [
    { width: 1280, height: 800 },
    { width: 844, height: 390 },
    { width: 720, height: 900 },
    { width: 360, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
  }
  if (capture) {
    await captureCustomerClientJs(browser, page.context(), screenshots);
  }
});
