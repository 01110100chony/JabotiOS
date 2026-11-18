import { waitForIssuedQuotePdf } from "./quote-pdf-ready";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { runTestSql } from "../support/postgres";
test("M5 manual flow: customer -> exact quote -> sealed PDF through current SYSTEM claim -> one manual acceptance", async ({
  page,
}) => {
  test.setTimeout(150000);
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u, { timeout: 15000 });
  await page.goto("/o/equipe-unica/customers");
  const name = `Cliente orçamento ${Date.now()}`;
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await page.getByLabel(/Tipo/u).selectOption("BUSINESS");
  await page.getByRole("button", { name: "Cadastrar cliente" }).click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible({
    timeout: 15000,
  });
  await page.goto("/o/equipe-unica/quotes");
  await page
    .getByRole("button", { name: "Novo orçamento", exact: true })
    .click();
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: name });
  await page
    .getByLabel("Condições comerciais")
    .fill("Condições preservadas no documento");
  await page
    .getByRole("button", { name: "Criar orçamento", exact: true })
    .click();
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}$/u, { timeout: 30000 });
  const quoteId = page.url().split("/").at(-1);
  if (!quoteId || !/^[0-9a-f-]{36}$/u.test(quoteId))
    throw Error("QUOTE_ID_MISSING");
  const add = page.getByRole("region", { name: "Adicionar item", exact: true });
  await add
    .getByLabel("Descrição do item")
    .fill("Serviço com arredondamento exato");
  await add.getByLabel("Unidade", { exact: true }).selectOption("M");
  await add.getByLabel("Quantidade", { exact: true }).fill("0,125");
  await add.getByLabel("Preço unitário (R$)").fill("1,00");
  await add.getByLabel("Desconto (R$)").fill("0,01");
  await add
    .getByRole("button", { name: "Adicionar item", exact: true })
    .click();
  await expect(
    page
      .getByText("Serviço com arredondamento exato", { exact: false })
      .first(),
  ).toBeVisible({ timeout: 15000 });
  await page
    .getByRole("button", { name: "Emitir orçamento", exact: true })
    .click();
  await expect(page.getByText("Emitido", { exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(
    page.getByRole("button", { name: "Registrar aceite", exact: true }),
  ).toBeDisabled();
  await waitForIssuedQuotePdf(page.request, quoteId);
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Baixar PDF", exact: true }),
  ).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("link", { name: "Baixar PDF", exact: true }).click();
  const download = await downloadEvent,
    path = await download.path();
  if (!path) throw Error("DOWNLOAD_MISSING");
  const bytes = await readFile(path);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  const hash = runTestSql(
    `SELECT encode(o.checksum_sha256,'hex') FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.quote_id='${quoteId}' AND a.purpose='PDF' AND o.status='READY'`,
  );
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(hash);
  await page.getByLabel("Nome de quem aceitou").fill("Maria da Silva");
  await page
    .getByLabel("Referência do aceite (opcional)")
    .fill("Aceite confirmado por telefone");
  await page
    .getByRole("button", { name: "Registrar aceite", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Aceite registrado", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  expect(
    runTestSql(
      `SELECT count(*) FROM app.quote_acceptances WHERE quote_id='${quoteId}' AND channel='MANUAL'`,
    ),
  ).toBe("1");
  expect(
    runTestSql(`SELECT total_minor FROM app.quotes WHERE id='${quoteId}'`),
  ).toBe("12");
  await page
    .getByRole("button", {
      name: "Criar serviço do orçamento aceito",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}\?/u, { timeout: 15000 });
  const jobId = new URL(page.url()).pathname.split("/").at(-1);
  if (!jobId || !/^[0-9a-f-]{36}$/u.test(jobId)) throw Error("JOB_ID_MISSING");
  expect(
    runTestSql(
      `SELECT converted_job_id FROM app.quote_acceptances WHERE quote_id='${quoteId}'`,
    ),
  ).toBe(jobId);
  await page.goto(`/o/equipe-unica/quotes/${quoteId}`);
  await expect(
    page.getByRole("link", { name: "Abrir serviço convertido" }),
  ).toHaveAttribute(
    "href",
    `/o/equipe-unica/jobs/${jobId}?returnTo=${encodeURIComponent(`/o/equipe-unica/quotes/${quoteId}`)}`,
  );
});
