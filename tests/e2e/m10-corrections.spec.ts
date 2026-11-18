import { test, expect, type Page } from "@playwright/test";
import { runTestSql } from "../support/postgres";
async function login(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
}
async function customer(page: Page) {
  const name = `Cliente correção ${Date.now()}`;
  await page.goto("/o/equipe-unica/customers");
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await page.getByLabel(/Tipo/u).selectOption("PERSON");
  await page
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  return name;
}
async function issue(page: Page, name: string, title: string) {
  await page.goto("/o/equipe-unica/receivables");
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Descrição da obrigação").fill(title);
  await page.getByLabel("Valor em centavos (BRL)").fill("10000");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-11-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Obrigação emitida.");
  return runTestSql(
    `SELECT id FROM app.receivables WHERE description='${title}' AND customer_name_snapshot='${name}'`,
  );
}
async function payment(
  page: Page,
  name: string,
  amount = "10000",
  debt?: string,
) {
  await page.goto("/o/equipe-unica/payments");
  await page
    .getByLabel("Cliente pagador", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Nome no recebimento").fill(name);
  await page.getByLabel("Valor recebido em centavos (BRL)").fill(amount);
  await page
    .getByRole("button", { name: "Registrar recebimento", exact: true })
    .click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/u);
  const id = new URL(page.url()).pathname.split("/").at(-1);
  if (!id) throw Error("FIXTURE");
  if (debt) {
    await page
      .getByLabel("Obrigação a liquidar", { exact: true })
      .selectOption(debt);
    await page
      .getByLabel("Valor a alocar em centavos", { exact: true })
      .fill("10000");
    await page
      .getByRole("button", { name: "Alocar valor", exact: true })
      .click();
    await expect(page.getByTestId("payment-allocated")).toHaveText(
      "Alocado: R$ 100,00",
    );
  }
  return id;
}
async function proof(page: Page, amount: string) {
  await page.getByLabel("Valor em centavos", { exact: true }).fill(amount);
  await page
    .getByLabel("Motivo", { exact: true })
    .fill("Ajuste comercial aprovado");
  await page
    .getByLabel("Referência da evidência", { exact: true })
    .fill("aprovação-documentada-001");
}
test("M10 mobile realocation, preserved error retry, cleared success and atomic paid cancellation", async ({
  page,
}) => {
  test.setTimeout(180000);
  await login(page);
  const name = await customer(page),
    d1 = await issue(page, name, `Origem ${Date.now()}`),
    d2 = await issue(page, name, `Destino ${Date.now()}`),
    p = await payment(page, name, "10000", d1);
  const a = runTestSql(
    `SELECT id FROM app.payment_allocations WHERE payment_id='${p}'`,
  );
  await page.getByLabel("Correção", { exact: true }).selectOption("REALLOCATE");
  await page.getByLabel("Alocação de origem").selectOption(a);
  await page
    .getByLabel("Obrigação de destino", { exact: true })
    .selectOption(d2);
  await proof(page, "4000");
  await page
    .getByRole("button", { name: "Registrar correção", exact: true })
    .click();
  await expect(
    page.getByText("Operação registrada.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Valor em centavos", { exact: true }),
  ).toHaveValue("");
  await page.goto(`/o/equipe-unica/receivables/${d1}`);
  const op = await page.locator('input[name="clientOperationId"]').inputValue();
  await proof(page, "5000");
  await page
    .getByRole("button", { name: "Registrar ajuste", exact: true })
    .click();
  await expect(
    page.getByText("O valor supera o saldo exigível.", { exact: true }),
  ).toHaveText("O valor supera o saldo exigível.");
  await expect(
    page.getByLabel("Valor em centavos", { exact: true }),
  ).toHaveValue("5000");
  await expect(page.locator('input[name="clientOperationId"]')).toHaveValue(op);
  await page.getByLabel("Valor em centavos", { exact: true }).fill("1000");
  await page
    .getByRole("button", { name: "Registrar ajuste", exact: true })
    .click();
  await expect(page.getByTestId("receivable-outstanding")).toHaveText(
    "Saldo exigível: R$ 30,00",
  );
  await expect(
    page.getByLabel("Valor em centavos", { exact: true }),
  ).toHaveValue("");
  await page.goto(`/o/equipe-unica/receivables/${d2}`);
  await page.getByLabel("Tipo de ajuste").selectOption("CANCEL");
  await proof(page, "10000");
  const release = page.locator('select[name="releaseOrigin"] option').nth(1);
  await page
    .getByLabel("Liberação junto ao ajuste (opcional)")
    .selectOption((await release.getAttribute("value")) ?? "");
  await page.getByLabel("Valor a liberar em centavos").fill("4000");
  await page
    .getByRole("button", { name: "Registrar ajuste", exact: true })
    .click();
  await expect(page.getByTestId("receivable-outstanding")).toHaveText(
    "Saldo exigível: R$ 0,00",
  );
  expect(
    runTestSql(
      `SELECT allocated_minor||'|'||unallocated_minor FROM app_read.payment_balances WHERE payment_id='${p}'`,
    ),
  ).toBe("6000|4000");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "docs/implementation/evidence/M10/mobile.png",
    fullPage: true,
  });
});
test("M10 VOID repairs a paid source debt with independent replacement amount and preserves raw gross", async ({
  page,
}) => {
  test.setTimeout(180000);
  await login(page);
  const name = await customer(page),
    d = await issue(page, name, `Duplicata ${Date.now()}`),
    p1 = await payment(page, name, "12000"),
    p2 = await payment(page, name, "12000", d);
  await page
    .getByLabel("Correção", { exact: true })
    .selectOption("VOID_DUPLICATE");
  await page
    .getByLabel("Recebimento canônico", { exact: true })
    .selectOption(p1);
  await page.getByLabel("Obrigação de destino (opcional)").selectOption(d);
  await proof(page, "12000");
  await page
    .getByLabel("Valor a reaplicar em centavos (se escolher destino)")
    .fill("10000");
  await page
    .getByRole("button", { name: "Registrar correção", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Ver recebimento canônico", exact: true }),
  ).toBeVisible();
  expect(
    runTestSql(
      `SELECT gross_minor||'|'||allocated_minor||'|'||unallocated_minor FROM app_read.payment_balances WHERE payment_id='${p2}'`,
    ),
  ).toBe("0|0|0");
  expect(
    runTestSql(`SELECT gross_minor FROM app.payments WHERE id='${p2}'`),
  ).toBe("12000");
  expect(
    runTestSql(
      `SELECT allocated_minor||'|'||unallocated_minor FROM app_read.payment_balances WHERE payment_id='${p1}'`,
    ),
  ).toBe("10000|2000");
});
