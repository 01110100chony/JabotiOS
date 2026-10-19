import { test, expect } from "@playwright/test";
import { runTestSql } from "../support/postgres";
test("M8 mobile explicit manual receivable and worker denial", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  const name = `Cliente cobrança ${Date.now()}`;
  await page.goto("/o/equipe-unica/customers");
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await page.getByLabel(/Tipo/u).selectOption("PERSON");
  await page
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await page.goto("/o/equipe-unica/receivables");
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Descrição da obrigação").fill("Conserto contratado");
  await page.getByLabel("Valor em centavos (BRL)").fill("12345");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-09-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Obrigação emitida.");
  await expect(page.getByText(/Saldo: R\$ 123,45/u)).toBeVisible();
  expect(
    runTestSql(
      "SELECT count(*) FROM app.receivables WHERE description='Conserto contratado' AND principal_minor=12345",
    ),
  ).toBe("1");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "docs/implementation/evidence/M8/mobile.png",
    fullPage: true,
  });
  const customerId = runTestSql(
      `SELECT id FROM app.customers WHERE display_name='${name}'`,
    ),
    jobId = runTestSql(
      `INSERT INTO app.jobs(id,organization_id,provenance_source,correlation_id,client_operation_id,customer_id,public_number,title,description,status) SELECT gen_random_uuid(),organization_id,'USER_ENTRY',gen_random_uuid(),gen_random_uuid(),id,'TEST-'||gen_random_uuid(),'Cobrança do serviço','Serviço','DRAFT' FROM app.customers WHERE id='${customerId}' RETURNING id`,
    );
  await page.goto(
    `/o/equipe-unica/receivables?sourceKind=JOB&sourceId=${jobId}`,
  );
  const operationId = await page
    .locator('input[name="clientOperationId"]')
    .inputValue();
  await page.getByLabel("Valor em centavos (BRL)").fill("0");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-11-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(page.locator('input[name="sourceKind"]')).toHaveValue("JOB");
  await expect(page.locator('input[name="sourceId"]')).toHaveValue(jobId);
  await expect(page.locator('input[name="clientOperationId"]')).toHaveValue(
    operationId,
  );
  await page.getByLabel("Valor em centavos (BRL)").fill("10000");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-11-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Obrigação emitida.");
  expect(
    runTestSql(
      `SELECT origin_kind||'|'||origin_key FROM app.receivables WHERE source_job_id='${jobId}'`,
    ),
  ).toBe(`JOB|${jobId}`);
  await page.goto("/o/equipe-unica/receivables");
  const manualKey = await page
      .locator('input[name="originKey"]')
      .last()
      .inputValue(),
    manualOperation = await page
      .locator('input[name="clientOperationId"]')
      .inputValue();
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Descrição da obrigação").fill("Erro manual");
  await page.getByLabel("Valor em centavos (BRL)").fill("0");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-11-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await expect(page.locator('input[name="originKey"]').last()).toHaveValue(
    manualKey,
  );
  await expect(page.locator('input[name="clientOperationId"]')).toHaveValue(
    manualOperation,
  );
  await expect(page.getByLabel("Cliente", { exact: true })).toHaveValue(
    customerId,
  );
  await expect(page.getByLabel("Descrição da obrigação")).toHaveValue(
    "Erro manual",
  );
  await expect(page.getByLabel("Valor em centavos (BRL)")).toHaveValue("0");
  await expect(page.getByLabel("Vencimento", { exact: true })).toHaveValue(
    "2026-11-01",
  );
  await page.getByLabel("Buscar cliente", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page.locator('input[name="originKey"]').last()).toHaveValue(
    manualKey,
  );
  await expect(page.locator('input[name="clientOperationId"]')).toHaveValue(
    manualOperation,
  );
  await page.goto("/o/equipe-unica");
  await page.getByText("Menu", { exact: true }).click();
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page).toHaveURL(/\/login/u);
  await page.getByLabel("Email", { exact: true }).fill("worker@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  await page.goto("/o/equipe-unica/receivables");
  await expect(page).toHaveURL(/\/o\/equipe-unica\?error=FORBIDDEN/u);
  await expect(
    page.getByRole("link", { name: "Contas a receber", exact: true }),
  ).toHaveCount(0);
});
