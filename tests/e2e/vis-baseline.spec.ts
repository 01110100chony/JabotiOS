import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { runTestSql } from "../support/postgres";
import { captureCustomerClientJs } from "./vis-js-metrics";

test.skip(!process.env.VIS_BASELINE, "Run only against the audited M3 app.");

const screenshots = join(
  process.cwd(),
  "docs",
  "implementation",
  "evidence",
  "VIS-03A",
  "screenshots",
  "baseline",
);

async function screenshot(
  page: import("@playwright/test").Page,
  name: string,
  fullPage = false,
) {
  mkdirSync(screenshots, { recursive: true });
  await page.addStyleTag({
    content: "nextjs-portal { display: none !important; }",
  });
  await page.screenshot({ path: join(screenshots, `${name}.png`), fullPage });
}

test("capture M3 overview and customer states with synthetic data", async ({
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
  await screenshot(page, "01-overview-desktop");

  await page.getByRole("link", { name: "Clientes" }).click();
  await screenshot(page, "02-customers-empty-desktop");
  await screenshot(page, "03-create-desktop");
  await page.goto("/o/equipe-beta/customers?error=missing_fields");
  await screenshot(page, "04-error-desktop");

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
  await screenshot(page, "05-customers-filled-desktop", true);
  await page.getByLabel("Buscar por nome").fill("Cliente 01");
  await page.getByRole("button", { name: "Buscar" }).click();
  await screenshot(page, "06-customers-search-desktop");
  await page.getByLabel("Buscar por nome").fill("Inexistente");
  await page.getByRole("button", { name: "Buscar" }).click();
  await screenshot(page, "07-customers-search-empty-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/o/equipe-beta/customers");
  await screenshot(page, "08-customers-mobile");
  await captureCustomerClientJs(browser, page.context(), screenshots);
});
