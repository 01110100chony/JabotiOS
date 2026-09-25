import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { runTestSql } from "../support/postgres";
import { captureCustomerClientJs } from "./vis-js-metrics";

const capture = process.env.VIS_EXPANDED_CAPTURE === "1";
const screenshots = join(
  process.cwd(),
  "docs",
  "implementation",
  "evidence",
  "VIS-05",
  "screenshots",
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
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(screenshots, `${name}.png`), fullPage });
}

test("expanded visual customer detail preserves contact and location actions", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const customerId = randomUUID();
  runTestSql(`
    INSERT INTO app.customers (
      id, organization_id, provenance_source, correlation_id,
      client_operation_id, display_name, kind, email, phone,
      document_number, status
    )
    SELECT
      '${customerId}', organization.id, 'SYSTEM', gen_random_uuid(),
      gen_random_uuid(), 'Confecções Horizonte de Apucarana', 'BUSINESS',
      'contato@horizonte.example.test', '(43) 99999-0001',
      '12.345.678/0001-99', 'ACTIVE'
    FROM app.organizations AS organization
    WHERE organization.slug = 'equipe-alfa';
  `);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login");
  await page.getByLabel("Email").fill("multi@example.test");
  await page.getByLabel("Senha").fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.getByRole("button", { name: /Equipe Alfa/u }).click();
  await page.goto(`/o/equipe-alfa/customers/${customerId}`);

  await expect(
    page.getByRole("heading", { name: "Confecções Horizonte de Apucarana" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Clientes" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await screenshot(page, "01-customer-detail-desktop");

  const contacts = page.getByRole("region", { name: /Contatos/u });
  await contacts.locator("summary", { hasText: "Adicionar contato" }).click();
  await contacts.getByLabel(/Nome do contato/u).fill("Ana Produção");
  await contacts.getByLabel("E-mail").fill("ana@horizonte.example.test");
  await contacts.getByRole("button", { name: "Adicionar contato" }).click();
  await expect(contacts.getByText("Ana Produção")).toBeVisible();

  const locations = page.getByRole("region", { name: /Locais de serviço/u });
  await locations
    .locator("summary", { hasText: "Adicionar local de serviço" })
    .click();
  await locations
    .getByLabel(/Identificação \/ Rótulo/u)
    .fill("Galpão Principal");
  await locations.getByLabel(/Endereço/u).fill("Rua Central, 500");
  await locations.getByLabel(/Cidade/u).fill("Apucarana");
  await locations.getByLabel(/UF \/ Estado/u).fill("PR");
  await locations.getByRole("button", { name: "Adicionar local" }).click();
  await expect(locations.getByText("Galpão Principal")).toBeVisible();
  await screenshot(page, "02-customer-detail-filled-desktop", true);

  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot(page, "03-customer-detail-mobile", true);
  await contacts.locator("summary", { hasText: "Adicionar contato" }).click();
  await screenshot(page, "04-customer-detail-form-mobile", true);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});

test("expanded catalog and intake preserve creation, editing, qualification, and mobile layout", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const customerId = randomUUID();
  runTestSql(`
    INSERT INTO app.customers (
      id, organization_id, provenance_source, correlation_id,
      client_operation_id, display_name, kind, status
    )
    SELECT '${customerId}', organization.id, 'SYSTEM', gen_random_uuid(),
      gen_random_uuid(), 'Malharia Aurora', 'BUSINESS', 'ACTIVE'
    FROM app.organizations AS organization
    WHERE organization.slug = 'equipe-alfa';
  `);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login");
  await page.getByLabel("Email").fill("multi@example.test");
  await page.getByLabel("Senha").fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.getByRole("button", { name: /Equipe Alfa/u }).click();
  await page.goto("/o/equipe-alfa/catalog");

  const code = `SRV-VIS-${Date.now()}`;
  const itemName = "Costura industrial piloto";
  const createItem = page.locator("details", {
    has: page.locator("summary", { hasText: "Novo item do catálogo" }),
  });
  if (!(await createItem.evaluate((element) => element.hasAttribute("open")))) {
    await createItem.locator("summary").click();
  }
  await createItem.getByLabel("Código de referência *").fill(code);
  await createItem.getByLabel("Nome do item *").fill(itemName);
  await createItem
    .getByLabel("Preço padrão em centavos (opcional)")
    .fill("123456789");
  await createItem
    .getByRole("button", { name: "Cadastrar no catálogo" })
    .click();
  const item = page.locator("article", { hasText: itemName });
  await expect(item.getByText("R$ 1.234.567,89")).toBeVisible();
  await item.locator("summary", { hasText: "Editar" }).click();
  await item
    .getByLabel("Nome", { exact: true })
    .fill("Costura industrial revisada");
  await item.getByRole("button", { name: "Salvar alterações" }).click();
  const revisedItem = page.locator("article", {
    hasText: "Costura industrial revisada",
  });
  await expect(revisedItem).toBeVisible();
  await createItem.locator("summary").click();
  await createItem
    .getByLabel("Código de referência *")
    .fill(`MAT-VIS-${Date.now()}`);
  await createItem.getByLabel("Nome do item *").fill("Tecido sem preço fixado");
  await createItem.getByLabel("Tipo *").selectOption("MATERIAL");
  await createItem.getByLabel("Unidade de medida *").fill("M");
  await createItem
    .getByLabel("Casas decimais da quantidade (0 a 6) *")
    .fill("3");
  await createItem
    .getByRole("button", { name: "Cadastrar no catálogo" })
    .click();
  const materialItem = page.locator("article", {
    hasText: "Tecido sem preço fixado",
  });
  await expect(
    materialItem.getByText("Sem preço fixado", { exact: true }),
  ).toBeVisible();
  await screenshot(page, "05-catalog-desktop", true);
  await revisedItem.locator("summary", { hasText: "Editar" }).click();
  await screenshot(page, "05b-catalog-editor-desktop", true);
  await page.setViewportSize({ width: 390, height: 844 });
  await screenshot(page, "06-catalog-mobile", true);
  await page.goto("/o/equipe-alfa/catalog?error=missing_fields");
  await expect(page.getByRole("alert")).toBeVisible();
  await createItem.locator("summary").click();
  await screenshot(page, "06b-catalog-form-error-mobile", true);
  await createItem.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(() => createItem.evaluate((element) => element.hasAttribute("open")))
    .toBe(false);
  await page.keyboard.press("Enter");
  await expect
    .poll(() => createItem.evaluate((element) => element.hasAttribute("open")))
    .toBe(true);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.setViewportSize({ width: 320, height: 760 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/o/equipe-alfa/intake");
  const createRequest = page.locator("details", {
    has: page.locator("summary", { hasText: "Nova demanda" }),
  });
  if (
    !(await createRequest.evaluate((element) => element.hasAttribute("open")))
  ) {
    await createRequest.locator("summary").click();
  }
  const description = `Lote piloto visual ${Date.now()}`;
  await createRequest.getByLabel("Descrição da demanda *").fill(description);
  await createRequest
    .getByRole("button", { name: "Registrar demanda" })
    .click();
  const request = page.locator("article", { hasText: description });
  await expect(request.getByText("Nova", { exact: true })).toBeVisible();
  await screenshot(page, "07-intake-desktop", true);
  await request.locator("summary", { hasText: "Gerenciar demanda" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await request.locator("summary", { hasText: "Encerrar demanda" }).click();
  await screenshot(page, "08-intake-mobile", true);
  await request.locator("summary", { hasText: "Encerrar demanda" }).click();
  await request
    .getByLabel("Associar cliente para qualificar")
    .selectOption(customerId);
  await request.getByRole("button", { name: "Qualificar demanda" }).click();
  await expect(request.getByText("Qualificada", { exact: true })).toBeVisible();
  await screenshot(page, "09-intake-qualified-mobile", true);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page.setViewportSize({ width: 320, height: 760 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  if (capture) {
    await captureCustomerClientJs(
      browser,
      page.context(),
      join(screenshots, ".."),
    );
  }
});
