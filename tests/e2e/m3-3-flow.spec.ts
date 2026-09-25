import { expect, test } from "@playwright/test";

import { runTestSql } from "../support/postgres";

const password = "JabotiOS-test-2026";
const serverActionTimeout = 15_000;

async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/organizations/u, {
    timeout: serverActionTimeout,
  });
}

async function logout(
  page: import("@playwright/test").Page,
  organizationSlug: string,
) {
  await page.goto(`/o/${organizationSlug}`);
  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login/u, { timeout: serverActionTimeout });
}

test.describe("M3.3 E2E Flow: CRM, Intake, and Catalog", () => {
  test("end-to-end flow: customer -> contact/location -> catalog -> request -> QUALIFIED with tenancy and role checks", async ({
    page,
  }) => {
    test.setTimeout(90_000);

    // 1. Authenticate as Tenant A owner
    await login(page, "one@example.test");
    await page.getByRole("button", { name: /Equipe Única/u }).click();
    await expect(page).toHaveURL(/\/o\/equipe-unica$/u, {
      timeout: serverActionTimeout,
    });

    // 2. Navigate to Customers and create customer
    await page.getByRole("link", { name: "Clientes" }).first().click();
    await expect(page).toHaveURL(/\/o\/equipe-unica\/customers$/u);
    await expect(
      page.getByRole("heading", { name: "Clientes", exact: true }),
    ).toBeVisible();

    const customerName = `Confecções Estrela ${Date.now()}`;
    await page.getByLabel(/Nome \/ Razão Social/u).fill(customerName);
    await page.getByLabel(/Tipo/u).selectOption("BUSINESS");
    await page.getByLabel(/E-mail/u).fill("contato@estrela.test");
    await page.getByLabel(/Telefone/u).fill("(43) 99111-2222");
    await page.getByLabel(/CPF \/ CNPJ/u).fill("12.345.678/0001-99");
    await page.getByRole("button", { name: "Cadastrar cliente" }).click();

    // Verify customer appears in the list
    await expect(page.getByRole("link", { name: customerName })).toBeVisible({
      timeout: serverActionTimeout,
    });

    // 3. Navigate to Customer detail page
    await page.getByRole("link", { name: customerName }).click();
    await expect(page).toHaveURL(
      /\/o\/equipe-unica\/customers\/[0-9a-f-]{36}$/u,
    );
    await expect(
      page.getByRole("heading", { name: customerName }),
    ).toBeVisible();

    // Extract customer ID from URL
    const customerUrl = page.url();
    const customerIdMatch = customerUrl.match(/\/customers\/([0-9a-f-]{36})/u);
    expect(customerIdMatch).not.toBeNull();
    const customerId = customerIdMatch?.[1];
    if (!customerId)
      throw new Error("Customer ID could not be parsed from URL");

    // 4. Add contact and service location to customer
    const contactsSection = page.getByRole("region", { name: /Contatos/u });
    await contactsSection
      .locator("summary", { hasText: "Adicionar contato" })
      .click();
    await contactsSection.getByLabel(/Nome do contato/u).fill("Carlos Gerente");
    await contactsSection.getByLabel("E-mail").fill("carlos@estrela.test");
    await contactsSection.getByLabel("Telefone").fill("(43) 98888-3333");
    await contactsSection
      .getByRole("button", { name: "Adicionar contato" })
      .click();
    await expect(contactsSection.getByText("Carlos Gerente")).toBeVisible({
      timeout: serverActionTimeout,
    });

    const locationsSection = page.getByRole("region", {
      name: /Locais de serviço/u,
    });
    await locationsSection
      .locator("summary", { hasText: "Adicionar local de serviço" })
      .click();
    await locationsSection
      .getByLabel(/Identificação \/ Rótulo/u)
      .fill("Galpão Principal");
    await locationsSection.getByLabel(/Endereço/u).fill("Rua Central, 500");
    await locationsSection.getByLabel(/Cidade/u).fill("Apucarana");
    await locationsSection.getByLabel(/UF \/ Estado/u).fill("PR");
    await locationsSection.getByLabel(/CEP/u).fill("86800-000");
    await locationsSection
      .getByRole("button", { name: "Adicionar local" })
      .click();
    await expect(locationsSection.getByText("Galpão Principal")).toBeVisible({
      timeout: serverActionTimeout,
    });

    // 5. Navigate to Catalog and create item
    await page.getByRole("link", { name: "Catálogo" }).first().click();
    await expect(page).toHaveURL(/\/o\/equipe-unica\/catalog$/u, {
      timeout: serverActionTimeout,
    });
    const newCatalogItem = page.locator("details", {
      has: page.locator("summary", { hasText: "Novo item do catálogo" }),
    });
    if (
      !(await newCatalogItem.evaluate((element) =>
        element.hasAttribute("open"),
      ))
    ) {
      await newCatalogItem.locator("summary").click();
    }

    const catalogCode = `SRV-${Date.now()}`;
    await page.getByLabel(/Código de referência/u).fill(catalogCode);
    await page.getByLabel(/Nome do item/u).fill("Costura Overloque Industrial");
    await page.getByLabel(/Tipo/u).selectOption("SERVICE");
    await page.getByLabel(/Unidade de medida/u).fill("UN");
    await page.getByLabel(/Casas decimais da quantidade/u).fill("0");
    await page.getByLabel(/Preço padrão em centavos/u).fill("2500");
    await page.getByRole("button", { name: "Cadastrar no catálogo" }).click();

    await expect(page.getByText("Costura Overloque Industrial")).toBeVisible({
      timeout: serverActionTimeout,
    });

    // 6. Navigate to Intake and create service request
    await page.getByRole("link", { name: "Demandas" }).first().click();
    await expect(page).toHaveURL(/\/o\/equipe-unica\/intake$/u, {
      timeout: serverActionTimeout,
    });
    const newRequest = page.locator("details", {
      has: page.locator("summary", { hasText: "Nova demanda" }),
    });
    if (
      !(await newRequest.evaluate((element) => element.hasAttribute("open")))
    ) {
      await newRequest.locator("summary").click();
    }

    const requestDesc = `Lote de 500 bermudas brim ${Date.now()}`;
    await page.getByLabel(/Descrição da demanda/u).fill(requestDesc);
    await page.getByLabel(/Canal de origem/u).selectOption("WHATSAPP_LINK");
    await page.getByLabel(/Cliente associado/u).selectOption(customerId);
    await page.getByRole("button", { name: "Registrar demanda" }).click();

    // Verify request appears as OPEN
    await expect(page.getByText(requestDesc)).toBeVisible({
      timeout: serverActionTimeout,
    });

    // 7. Qualify the request
    const requestArticle = page.locator("article", { hasText: requestDesc });
    await expect(
      requestArticle.getByText("Nova", { exact: true }),
    ).toBeVisible();
    await requestArticle
      .locator("summary", { hasText: "Gerenciar demanda" })
      .click();
    await requestArticle
      .getByRole("button", { name: "Qualificar demanda" })
      .click();

    // Verify status transitions to QUALIFIED in UI
    await expect(
      requestArticle.getByText("Qualificada", { exact: true }),
    ).toBeVisible({
      timeout: serverActionTimeout,
    });

    // 8. Verify DB state directly
    const rows = JSON.parse(
      runTestSql(`
        SELECT coalesce(json_agg(row_to_json(request_state)), '[]'::json)::text
        FROM (
          SELECT r.status, r.source, r.customer_id,
                 r.qualified_at IS NOT NULL AS has_qualified_at
          FROM app.service_requests r
          JOIN app.organizations o ON o.id = r.organization_id
          WHERE o.slug = 'equipe-unica' AND r.description = '${requestDesc}'
        ) AS request_state
      `),
    ) as Array<{
      status: string;
      source: string;
      customer_id: string;
      has_qualified_at: boolean;
    }>;

    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("QUALIFIED");
    expect(rows[0]?.source).toBe("WHATSAPP_LINK");
    expect(rows[0]?.customer_id).toBe(customerId);
    expect(rows[0]?.has_qualified_at).toBe(true);

    // 9. Verify Tenant B Isolation
    // Logout and login as Tenant B (multi@example.test in equipe-alfa)
    await logout(page, "equipe-unica");
    await login(page, "multi@example.test");
    await page.getByRole("button", { name: /Equipe Alfa/u }).click();
    await expect(page).toHaveURL(/\/o\/equipe-alfa$/u, {
      timeout: serverActionTimeout,
    });

    // Check Tenant B customer list: Tenant A's customer must NOT be visible
    await page.goto("/o/equipe-alfa/customers");
    await expect(page.getByText(customerName)).toHaveCount(0);

    // Check Tenant B intake list: Tenant A's request must NOT be visible
    await page.goto("/o/equipe-alfa/intake");
    await expect(page.getByText(requestDesc)).toHaveCount(0);

    // Direct access to Tenant A's customer ID using Tenant B's slug must fail
    await page.goto(`/o/equipe-alfa/customers/${customerId}`);
    await expect(page).toHaveURL(
      /\/o\/equipe-alfa\/customers\?error=not_found/u,
      { timeout: serverActionTimeout },
    );

    // 10. Altered slug check: Tenant B trying to access Tenant A's slug directly
    await page.goto("/o/equipe-unica/customers");
    await expect(page).toHaveURL(
      /\/organizations\?error=membership_required/u,
      {
        timeout: serverActionTimeout,
      },
    );

    // 11. WORKER role restriction check
    await logout(page, "equipe-alfa");
    await login(page, "worker@example.test");
    await page.getByRole("button", { name: /Equipe Única/u }).click();
    await expect(page).toHaveURL(/\/o\/equipe-unica$/u, {
      timeout: serverActionTimeout,
    });

    // Worker navigating to CRM customers
    await page.goto("/o/equipe-unica/customers");
    await expect(page.getByText("Acesso negado")).toBeVisible();
    await expect(
      page.getByText("Apenas OWNER e MANAGER possuem acesso amplo ao CRM"),
    ).toBeVisible();

    // Worker navigating to Intake
    await page.goto("/o/equipe-unica/intake");
    await expect(page.getByText("Acesso negado")).toBeVisible();
    await expect(
      page.getByText(
        "Apenas OWNER e MANAGER possuem acesso ao módulo de demandas",
      ),
    ).toBeVisible();

    // Worker navigating to Catalog
    await page.goto("/o/equipe-unica/catalog");
    await expect(page.getByText("Acesso negado")).toBeVisible();
    await expect(
      page.getByText("Apenas OWNER e MANAGER possuem acesso ao catálogo"),
    ).toBeVisible();
  });
});
