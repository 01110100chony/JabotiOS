import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { runTestSql } from "../support/postgres";
import { waitForIssuedQuotePdf } from "./quote-pdf-ready";
test("EXP demand to accepted Field work preserves the origin, canonical obligation and focused return navigation", async ({
  page,
}) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(20000);
  const base = "/o/equipe-unica",
    name = `Continuidade ${Date.now()}`;
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  await page.goto(`${base}/customers`);
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await page.getByLabel("Tipo *", { exact: true }).selectOption("PERSON");
  await page
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await page.goto(`${base}/intake?status=OPEN`);
  await page.getByRole("button", { name: "Nova demanda", exact: true }).click();
  await page.getByLabel("Descrição da demanda *", { exact: true }).fill(name);
  await page
    .getByLabel("Cliente associado (opcional)")
    .selectOption({ label: `${name} (PERSON)` });
  await page
    .getByRole("button", { name: "Registrar demanda", exact: true })
    .click();
  await expect(
    page
      .locator(".entity-card > div:first-child > strong")
      .filter({ hasText: name }),
  ).toBeVisible();
  const requestId = runTestSql(
    `SELECT id FROM app.service_requests WHERE description='${name}'`,
  );
  await page.goto(`${base}/intake?request=${requestId}`);
  const demand = page.locator(`#request-${requestId}`);
  await demand
    .getByRole("button", { name: "Qualificar demanda", exact: true })
    .click();
  await expect(
    demand.getByRole("button", {
      name: "Criar orçamento da demanda",
      exact: true,
    }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get("request")).toBe(requestId);
  await demand
    .getByRole("button", { name: "Criar orçamento da demanda", exact: true })
    .click();
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}\?/u);
  const quoteId = new URL(page.url()).pathname.split("/").at(-1);
  if (!quoteId) throw Error("QUOTE_MISSING");
  await expect(
    page.getByRole("link", { name: "Voltar às demandas", exact: true }),
  ).toBeVisible();
  const add = page.getByRole("region", { name: "Adicionar item", exact: true });
  await add
    .getByLabel("Descrição do item")
    .fill("Revisão do equipamento com teste de funcionamento");
  await add.getByLabel("Quantidade", { exact: true }).fill("1");
  await add.getByLabel("Preço unitário (R$)").fill("100,00");
  await add
    .getByRole("button", { name: "Adicionar item", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Itens", exact: true })
      .getByRole("listitem")
      .filter({ hasText: "Revisão do equipamento com teste de funcionamento" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Emitir orçamento", exact: true })
    .click();
  await waitForIssuedQuotePdf(page.request, quoteId);
  await page.reload();
  await page.getByLabel("Nome de quem aceitou").fill("Cliente de teste");
  await page
    .getByRole("button", { name: "Registrar aceite", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Aceite registrado", exact: true }),
  ).toBeVisible();
  await page.goto(base);
  const queue = page.getByRole("region", {
    name: "Aceites para encaminhar",
    exact: true,
  });
  await queue
    .getByRole("link", {
      name: new RegExp(`Encaminhar orçamento.*${name}`, "u"),
    })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Execução do orçamento aceito",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Criar serviço do orçamento aceito",
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}\?/u);
  const jobPath = new URL(page.url()).pathname,
    jobId = jobPath.split("/").at(-1);
  if (!jobId) throw Error("JOB_MISSING");
  const context = page.getByRole("region", {
    name: "Contexto deste trabalho",
    exact: true,
  });
  await expect(
    context.getByRole("link", { name: "Abrir demanda", exact: true }),
  ).toBeVisible();
  await expect(context).toContainText(
    "Nenhuma obrigação emitida para este compromisso.",
  );
  const dir = "docs/implementation/evidence/EXP/screenshots";
  mkdirSync(dir, { recursive: true });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(
      page
        .getByRole("region", { name: "Preparar o atendimento", exact: true })
        .getByRole("link", { name: "Abrir controle do serviço", exact: true }),
    ).toBeInViewport();
    await page.screenshot({ path: `${dir}/next-step-${width}.png` });
    await context.screenshot({ path: `${dir}/work-context-${width}.png` });
  }
  await page
    .getByRole("link", { name: "Emitir obrigação", exact: true })
    .click();
  await page.getByLabel("Valor em centavos (BRL)").fill("10000");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-11-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(
    page.getByText("Obrigação emitida.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Voltar ao serviço", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(jobPath, "u"));
  await expect(context).toContainText("Saldo exigível: R$ 100,00");
  const receivableId = runTestSql(
    `SELECT id FROM app.receivables WHERE source_quote_id='${quoteId}'`,
  );
  expect(
    runTestSql(
      `SELECT origin_kind||'|'||origin_key FROM app.receivables WHERE id='${receivableId}'`,
    ),
  ).toBe(`QUOTE|${quoteId}`);
  await context.locator(`a[href^="${base}/receivables/"]`).click();
  await expect(page.getByTestId("receivable-outstanding")).toContainText(
    "100,00",
  );
  await expect(
    page
      .getByRole("region", { name: "Contexto deste trabalho" })
      .getByRole("link", { name: "Abrir serviço de campo", exact: true }),
  ).toHaveAttribute("href", new RegExp(jobPath, "u"));
  await page
    .getByRole("link", { name: "Voltar ao serviço", exact: true })
    .click();
  await context
    .getByRole("link", { name: "Abrir demanda", exact: true })
    .click();
  await expect(page.locator(`#request-${requestId}`)).toContainText(
    "Convertida",
  );
  await expect(
    page.getByRole("button", { name: "Qualificar demanda", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Abrir orçamento da demanda", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Voltar ao serviço", exact: true })
    .focus();
  await expect(
    page.getByRole("link", { name: "Voltar ao serviço", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(jobPath, "u"));
  await page
    .getByRole("link", { name: "Voltar ao orçamento", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Voltar à visão geral", exact: true })
    .last()
    .click();
  await expect(queue.getByText(name, { exact: true })).toHaveCount(0);
  await page.goto(`${base}/quotes?page=1`);
  await page.locator(`a[href^="${base}/quotes/${quoteId}?"]`).click();
  await expect(
    page.getByRole("link", { name: "Voltar aos orçamentos", exact: true }),
  ).toHaveAttribute("href", `${base}/quotes?page=1`);
  await page.goto(`${base}/intake?request=invalid`);
  await expect(
    page.getByText("A referência desta demanda é inválida.", { exact: true }),
  ).toBeVisible();
  await page.goto(`${base}/recurrence?occurrence=invalid`);
  await expect(
    page.getByText("A referência desta ocorrência é inválida.", {
      exact: true,
    }),
  ).toBeVisible();
});
