import { test, expect } from "@playwright/test";
import { runTestSql } from "../support/postgres";
test("M11 mobile effective reversal, scoped restoration, retry preservation and explicit new allocation", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  const name = `Cliente restauração ${Date.now()}`;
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
  await page.getByLabel("Descrição da obrigação").fill(`Entrega ${name}`);
  await page.getByLabel("Valor em centavos (BRL)").fill("10000");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-11-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Obrigação emitida.");
  const d = runTestSql(
    `SELECT id FROM app.receivables WHERE customer_name_snapshot='${name}'`,
  );
  await page.goto("/o/equipe-unica/payments");
  await page
    .getByLabel("Cliente pagador", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Nome no recebimento").fill(name);
  await page.getByLabel("Valor recebido em centavos (BRL)").fill("10000");
  await page
    .getByRole("button", { name: "Registrar recebimento", exact: true })
    .click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/u);
  const p = new URL(page.url()).pathname.split("/").at(-1);
  if (!p) throw Error("FIXTURE");
  await page
    .getByLabel("Obrigação a liquidar", { exact: true })
    .selectOption(d);
  await page
    .getByLabel("Valor a alocar em centavos", { exact: true })
    .fill("10000");
  await page.getByRole("button", { name: "Alocar valor", exact: true }).click();
  await expect(page.getByTestId("payment-unallocated")).toHaveText(
    "Sem alocar: R$ 0,00",
  );
  await page
    .getByText("Registrar efeito já confirmado", { exact: true })
    .click();
  const reversal = page.locator("form").filter({
    has: page.getByRole("button", {
      name: "Registrar reversão efetiva",
      exact: true,
    }),
  });
  await reversal
    .getByLabel("Valor do efeito em centavos", { exact: true })
    .fill("6000");
  await reversal
    .getByLabel("Motivo do efeito", { exact: true })
    .fill("Devolução efetivamente confirmada");
  await reversal
    .getByLabel("Evidência do efeito", { exact: true })
    .fill("comprovante-devolução-001");
  const rop = await reversal
    .locator('input[name="clientOperationId"]')
    .inputValue();
  await reversal
    .getByRole("button", { name: "Registrar reversão efetiva", exact: true })
    .click();
  await expect(
    reversal.getByText(
      "Selecione as alocações e os valores que precisam ser retirados junto com a reversão.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    reversal.getByLabel("Valor do efeito em centavos", { exact: true }),
  ).toHaveValue("6000");
  await expect(reversal.locator('input[name="clientOperationId"]')).toHaveValue(
    rop,
  );
  await reversal.locator('input[type="checkbox"]').check();
  await reversal
    .getByLabel("Valor a retirar desta alocação", { exact: true })
    .fill("6000");
  await reversal
    .getByRole("button", { name: "Registrar reversão efetiva", exact: true })
    .click();
  await expect(page.getByTestId("payment-reversed")).toHaveText(
    "Principal revertido: R$ 60,00",
  );
  await expect(
    reversal.getByLabel("Valor do efeito em centavos", { exact: true }),
  ).toHaveValue("");
  await page
    .getByText("Registrar principal restaurado", { exact: true })
    .click();
  const restoration = page.locator("form").filter({
      has: page.getByRole("button", {
        name: "Registrar restauração",
        exact: true,
      }),
    }),
    r = runTestSql(
      `SELECT id FROM app.payment_reversals WHERE payment_id='${p}'`,
    );
  await restoration
    .getByLabel("Reversão de origem", { exact: true })
    .selectOption(r);
  await restoration
    .getByLabel("Valor do efeito em centavos", { exact: true })
    .fill("2000");
  await restoration
    .getByLabel("Motivo do efeito", { exact: true })
    .fill("Principal confirmado novamente");
  await restoration
    .getByLabel("Evidência do efeito", { exact: true })
    .fill("comprovante-restauração-001");
  await restoration
    .getByRole("button", { name: "Registrar restauração", exact: true })
    .click();
  await expect(page.getByTestId("payment-unallocated")).toHaveText(
    "Sem alocar: R$ 20,00",
  );
  await expect(page.getByTestId("payment-allocated")).toHaveText(
    "Alocado: R$ 40,00",
  );
  await restoration
    .getByLabel("Reversão de origem", { exact: true })
    .selectOption(r);
  await restoration
    .getByLabel("Valor do efeito em centavos", { exact: true })
    .fill("5000");
  await restoration
    .getByLabel("Motivo do efeito", { exact: true })
    .fill("Verificar saldo da origem");
  await restoration
    .getByLabel("Evidência do efeito", { exact: true })
    .fill("comprovante-restauração-002");
  const sop = await restoration
    .locator('input[name="clientOperationId"]')
    .inputValue();
  await restoration
    .getByRole("button", { name: "Registrar restauração", exact: true })
    .click();
  await expect(
    restoration.getByText(
      "O valor supera o saldo restaurável desta reversão.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    restoration.locator('input[name="clientOperationId"]'),
  ).toHaveValue(sop);
  await restoration
    .getByLabel("Valor do efeito em centavos", { exact: true })
    .fill("1000");
  await restoration
    .getByRole("button", { name: "Registrar restauração", exact: true })
    .click();
  await expect(page.getByTestId("payment-unallocated")).toHaveText(
    "Sem alocar: R$ 30,00",
  );
  await page
    .getByLabel("Obrigação a liquidar", { exact: true })
    .selectOption(d);
  await page
    .getByLabel("Valor a alocar em centavos", { exact: true })
    .fill("3000");
  await page.getByRole("button", { name: "Alocar valor", exact: true }).click();
  await expect(page.getByTestId("payment-unallocated")).toHaveText(
    "Sem alocar: R$ 0,00",
  );
  expect(
    runTestSql(
      `SELECT gross_minor||'|'||reversed_minor||'|'||allocated_minor||'|'||unallocated_minor FROM app_read.payment_balances WHERE payment_id='${p}'`,
    ),
  ).toBe("10000|3000|7000|0");
  expect(
    runTestSql(
      `SELECT sum(amount_minor) FROM app.allocation_reversals WHERE payment_id='${p}'`,
    ),
  ).toBe("6000");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "docs/implementation/evidence/M11/mobile.png",
    fullPage: true,
  });
});
