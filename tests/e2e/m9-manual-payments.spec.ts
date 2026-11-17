import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { runTestSql } from "../support/postgres";
import { authenticatedGet } from "./authenticated-get";
test("M9 mobile: unallocated→partial→paid, preserved error retry and private financial receipt", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  const name = `Cliente pagamento ${Date.now()}`;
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
  await page.getByLabel("Descrição da obrigação").fill("Serviço para liquidar");
  await page.getByLabel("Valor em centavos (BRL)").fill("10000");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-11-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Obrigação emitida.");
  const debt = runTestSql(
    `SELECT id FROM app.receivables WHERE description='Serviço para liquidar' AND customer_name_snapshot='${name}'`,
  );
  await page.goto("/o/equipe-unica/payments");
  await page
    .getByLabel("Cliente pagador", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Nome no recebimento").fill(name);
  await page.getByLabel("Valor recebido em centavos (BRL)").fill("0");
  const op = await page.locator('input[name="clientOperationId"]').inputValue();
  await page
    .getByRole("button", { name: "Registrar recebimento", exact: true })
    .click();
  await expect(
    page.getByText("Informe um valor positivo.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator('input[name="clientOperationId"]')).toHaveValue(op);
  await expect(page.getByLabel("Nome no recebimento")).toHaveValue(name);
  await expect(
    page
      .getByLabel("Cliente pagador", { exact: true })
      .locator("option:checked"),
  ).toHaveText(name);
  await page.getByLabel("Valor recebido em centavos (BRL)").fill("10000");
  await page
    .getByRole("button", { name: "Registrar recebimento", exact: true })
    .click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/u);
  const paymentPath = new URL(page.url()).pathname;
  await expect(page.getByTestId("payment-unallocated")).toHaveText(
    "Sem alocar: R$ 100,00",
  );
  await page
    .getByLabel("Obrigação a liquidar", { exact: true })
    .selectOption(debt);
  await page
    .getByLabel("Valor a alocar em centavos", { exact: true })
    .fill("3000");
  await page.getByRole("button", { name: "Alocar valor", exact: true }).click();
  await expect(page.getByTestId("payment-unallocated")).toHaveText(
    "Sem alocar: R$ 70,00",
  );
  await page
    .getByLabel("Obrigação a liquidar", { exact: true })
    .selectOption(debt);
  await page
    .getByLabel("Valor a alocar em centavos", { exact: true })
    .fill("8000");
  await page.getByRole("button", { name: "Alocar valor", exact: true }).click();
  await expect(
    page.getByText("O pagamento não tem esse saldo disponível.", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByLabel("Valor a alocar em centavos", { exact: true })
    .fill("7000");
  await page.getByRole("button", { name: "Alocar valor", exact: true }).click();
  await expect(page.getByTestId("payment-unallocated")).toHaveText(
    "Sem alocar: R$ 0,00",
  );
  await expect(
    page.getByText("Sem saldo disponível para nova alocação.", { exact: true }),
  ).toBeVisible();
  const png = await sharp({
    create: { width: 3000, height: 2000, channels: 3, background: "#166534" },
  })
    .withMetadata()
    .jpeg()
    .toBuffer();
  await page.getByLabel("Comprovante privado", { exact: true }).setInputFiles({
    name: "comprovante-camera.jpg",
    mimeType: "image/jpeg",
    buffer: png,
  });
  await page
    .getByRole("button", { name: "Enviar comprovante", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Baixar comprovante", exact: true }),
  ).toBeVisible({ timeout: 20000 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "docs/implementation/evidence/M9/mobile.png",
    fullPage: true,
  });
  const downloadPath = await page
    .getByRole("link", { name: "Baixar comprovante", exact: true })
    .getAttribute("href");
  if (!downloadPath) throw Error("DOWNLOAD_PATH_MISSING");
  const downloaded = await authenticatedGet(page, downloadPath);
  expect(downloaded.ok()).toBe(true);
  const image = await sharp(await downloaded.body()).metadata();
  expect(image.width).toBe(2048);
  expect(image.height).toBeLessThanOrEqual(2048);
  expect(image.exif).toBeUndefined();
  expect(image.icc).toBeUndefined();
  await page.route("**/storage/v1/object/**", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await page
    .getByLabel("Comprovante privado", { exact: true })
    .last()
    .setInputFiles({
      name: "interrompido.jpg",
      mimeType: "image/jpeg",
      buffer: png,
    });
  await page
    .getByRole("button", { name: "Enviar comprovante", exact: true })
    .click();
  await expect(
    page.getByText(
      "Envio não concluído. Retome o envio ou verifique a reserva.",
      {
        exact: true,
      },
    ),
  ).toBeVisible();
  await page.unroute("**/storage/v1/object/**");
  await page.reload();
  await expect(
    page.getByRole("button", {
      name: "Descartar reserva pendente",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Descartar reserva pendente", exact: true })
    .click();
  await expect(
    page.getByText("Reserva recusada", { exact: true }),
  ).toBeVisible();
  const workerContext = await browser.newContext(),
    worker = await workerContext.newPage();
  try {
    await worker.goto("/login");
    await worker
      .getByLabel("Email", { exact: true })
      .fill("worker@example.test");
    await worker
      .getByLabel("Senha", { exact: true })
      .fill("JabotiOS-test-2026");
    await worker.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(worker).toHaveURL(/\/organizations/u);
    await worker.goto(paymentPath);
    await expect(worker).toHaveURL(/\/o\/equipe-unica\?error=FORBIDDEN/u);
    expect((await authenticatedGet(worker, downloadPath)).status()).toBe(404);
  } finally {
    await workerContext.close();
  }
  expect(
    runTestSql(
      `SELECT count(*)||'|'||sum(amount_minor)::text FROM app.payment_allocations WHERE receivable_id='${debt}'`,
    ),
  ).toBe("2|10000");
});
