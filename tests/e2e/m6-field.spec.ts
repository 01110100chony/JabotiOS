import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PDFDocument } from "@cantoo/pdf-lib";
import { expect, test, type Page } from "@playwright/test";
import { runTestSql } from "../support/postgres";
import sharp from "sharp";
import { authenticatedGet } from "./authenticated-get";
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u, { timeout: 15000 });
}
test("M6 Field mobile: prepare -> owner start -> assigned worker visit -> calendar and immediate revocation", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(150000);
  await login(page, "one@example.test");
  await page.goto("/o/equipe-unica/customers");
  const name = `Cliente Field ${Date.now()}`;
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await page.getByLabel(/Tipo/u).selectOption("PERSON");
  await page.getByRole("button", { name: "Cadastrar cliente" }).click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible({
    timeout: 15000,
  });
  await page.goto("/o/equipe-unica/jobs");
  await page.getByRole("button", { name: "Novo serviço", exact: true }).click();
  const title = `Atendimento ${Date.now()}`;
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Título do serviço", { exact: true }).fill(title);
  await page
    .getByLabel("Descrição operacional", { exact: true })
    .fill("Trabalho autorizado");
  await page
    .getByLabel("Endereço do atendimento", { exact: true })
    .fill("Rua Field E2E, 20");
  await page.getByLabel("Evidências obrigatórias", { exact: true }).fill("1");
  await page
    .getByRole("button", { name: "Criar serviço", exact: true })
    .click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/u, { timeout: 15000 });
  const jobId = page.url().split("/").at(-1);
  if (!jobId || !/^[0-9a-f-]{36}$/u.test(jobId)) throw Error("JOB_ID_MISSING");
  const path = `/o/equipe-unica/jobs/${jobId}`;
  for (const day of ["20", "21"]) {
    const form = page.getByRole("form", {
      name: "Agendar visita",
      exact: true,
    });
    await form.getByLabel("Início da visita").fill(`2026-10-${day}T10:00`);
    await form.getByLabel("Fim da visita").fill(`2026-10-${day}T11:00`);
    await form
      .getByRole("button", { name: "Agendar visita", exact: true })
      .click();
    await expect(
      page.getByRole("article", {
        name: day === "20" ? "Visita 1" : "Visita 2",
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
  }
  await page
    .getByLabel("Item do checklist", { exact: true })
    .fill("Conferir equipamento");
  await page.getByLabel("Escopo do item").selectOption({ label: "Visita 1" });
  await page
    .getByRole("button", { name: "Adicionar item ao checklist", exact: true })
    .click();
  await expect(page.getByText(/Pendente: Conferir equipamento/u)).toBeVisible({
    timeout: 15000,
  });
  const first = page.getByRole("article", { name: "Visita 1", exact: true });
  await first
    .getByLabel("Integrante da visita")
    .selectOption({ label: "One Worker" });
  await first
    .getByRole("button", { name: "Atribuir visita", exact: true })
    .click();
  await expect(
    first.locator("span").filter({ hasText: /^One Worker$/u }),
  ).toBeVisible({
    timeout: 15000,
  });
  await page
    .getByRole("button", { name: "Preparar serviço", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Iniciar serviço", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await page
    .getByRole("button", { name: "Iniciar serviço", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Iniciar visita", exact: true }),
  ).toHaveCount(2, { timeout: 15000 });
  const prerequisites = page.getByRole("region", {
    name: "Conferir antes de concluir",
  });
  await expect(prerequisites.getByText(/^Há 2 visita/u)).toBeVisible();
  await expect(
    prerequisites.getByText(/^Falta concluir 1 item/u),
  ).toBeVisible();
  await expect(
    prerequisites.getByText(/^Evidências prontas: 0 de 1/u),
  ).toBeVisible();
  await page
    .getByLabel("Registro da entrega", { exact: true })
    .fill("Conferência preservada após a falha");
  await page
    .getByLabel("Confirmo que a entrega operacional foi reconhecida.")
    .check();
  await page
    .getByRole("button", { name: "Concluir serviço", exact: true })
    .click();
  const blocked = page.getByText(
    "Encerre as visitas pendentes antes de concluir o serviço.",
    { exact: true },
  );
  await expect(blocked).toBeVisible();
  await expect(blocked).toBeFocused();
  await expect(
    page.getByLabel("Registro da entrega", { exact: true }),
  ).toHaveValue("Conferência preservada após a falha");
  const workerContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    }),
    worker = await workerContext.newPage();
  try {
    await login(worker, "worker@example.test");
    await worker.goto(
      `${path}?returnTo=${encodeURIComponent("/o/equipe-unica/receivables")}`,
    );
    await expect(
      worker.getByRole("link", {
        name: "Voltar às contas a receber",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      worker.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(
      worker.getByRole("article", { name: "Visita 2", exact: true }),
    ).toHaveCount(0);
    await expect(
      worker.getByRole("button", { name: "Iniciar serviço", exact: true }),
    ).toHaveCount(0);
    await worker
      .getByLabel("Nota operacional", { exact: true })
      .fill("Nota inicial preservada");
    await worker
      .getByRole("button", { name: "Iniciar visita", exact: true })
      .click();
    await expect(
      worker.getByLabel("Resultado da visita", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await worker
      .getByLabel("Resultado da visita", { exact: true })
      .fill("Atendimento realizado");
    await worker
      .getByRole("button", { name: "Concluir visita", exact: true })
      .click();
    await expect(
      worker.getByRole("heading", {
        name: "Primeira visita · Concluído",
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      worker.getByText("Nota inicial preservada", { exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await worker
      .getByRole("button", { name: "Marcar item feito", exact: true })
      .click();
    await expect(
      worker.getByRole("button", { name: "Desmarcar item", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await worker
      .getByLabel("Material utilizado", { exact: true })
      .fill("Conector Field");
    await worker
      .getByLabel("Quantidade (use ponto decimal)", { exact: true })
      .fill("2");
    await worker
      .getByRole("button", { name: "Registrar material", exact: true })
      .click();
    await expect(worker.getByText(/Conector Field · 2/u)).toBeVisible({
      timeout: 15000,
    });
    await expect(
      worker.getByLabel("Custo opcional em centavos", { exact: true }),
    ).toHaveCount(0);
    const png = await sharp({
      create: { width: 16, height: 16, channels: 3, background: "blue" },
    })
      .png()
      .toBuffer();
    await worker
      .getByLabel("Arquivo de evidência", { exact: true })
      .setInputFiles({
        name: "evidence.png",
        mimeType: "image/png",
        buffer: png,
      });
    await worker
      .getByRole("button", { name: "Enviar evidência", exact: true })
      .click();
    await expect(
      worker.getByText("Evidência pronta.", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    const evidenceLink = worker.getByRole("link", {
      name: /Baixar evidência/u,
    });
    await expect(evidenceLink).toBeVisible({ timeout: 15000 });
    const evidenceUrl = await evidenceLink.getAttribute("href");
    if (!evidenceUrl) throw Error("EVIDENCE_URL_MISSING");
    const downloaded = await authenticatedGet(worker, evidenceUrl);
    expect(downloaded.ok()).toBe(true);
    const uploadedBytes = await downloaded.body();
    expect(uploadedBytes.subarray(0, 8)).toEqual(png.subarray(0, 8));
    const metadata = await sharp(uploadedBytes).metadata();
    expect(metadata.width).toBe(16);
    expect(metadata.height).toBe(16);
    expect(metadata.exif).toBeUndefined();
    expect(runTestSql(`SELECT status FROM app.jobs WHERE id='${jobId}'`)).toBe(
      "IN_PROGRESS",
    );
    expect(
      runTestSql(
        `SELECT count(*) FROM app.visits WHERE job_id='${jobId}' AND status='COMPLETED' AND operational_note='Nota inicial preservada'`,
      ),
    ).toBe("1");
    expect(
      await worker.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await worker.screenshot({
      path: testInfo.outputPath("field-worker-mobile.png"),
      fullPage: true,
    });
    await worker.goto("/o/equipe-unica/calendar?date=2026-10-21");
    await expect(
      worker.getByText("Nenhuma visita disponível neste dia."),
    ).toBeVisible();
    await page.goto(path);
    await page
      .getByRole("button", {
        name: "Revogar atribuição da visita",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Revogar atribuição da visita",
        exact: true,
      }),
    ).toHaveCount(0, { timeout: 15000 });
    await worker.goto(path);
    await expect(
      worker.getByRole("heading", { name: title, exact: true }),
    ).toHaveCount(0);
    await page.goto(path);
    const second = page.getByRole("article", { name: "Visita 2", exact: true });
    await second
      .getByText("Reagendar ou encerrar agendamento", { exact: true })
      .click();
    await second
      .getByLabel("Motivo do cancelamento da visita", { exact: true })
      .fill("Agenda adicional cancelada após entrega");
    await second
      .getByRole("button", { name: "Cancelar visita", exact: true })
      .click();
    await expect(
      second.getByRole("heading", {
        name: "Visita de retorno · Cancelado",
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    await page
      .getByLabel("Registro da entrega", { exact: true })
      .fill("Cliente reconheceu a entrega");
    await page
      .getByRole("checkbox", {
        name: "Confirmo que a entrega operacional foi reconhecida.",
        exact: true,
      })
      .check();
    await page
      .getByRole("button", { name: "Concluir serviço", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Criar retorno técnico", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page
      .getByRole("button", { name: "Gerar ordem de serviço PDF", exact: true })
      .click();
    await expect(
      page.getByText("Ordem de serviço PDF · Aguardando processamento", {
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    const secret = process.env.CRON_SECRET;
    if (!secret) throw Error("CRON_SECRET_MISSING");
    const processed = await page.request.get("/api/internal/outbox", {
      headers: { Authorization: `Bearer ${secret}` },
    });
    expect(processed.ok()).toBe(true);
    await page.reload();
    const pdf = page.getByRole("link", {
      name: "Baixar ordem de serviço PDF",
      exact: true,
    });
    await expect(pdf).toBeVisible({ timeout: 15000 });
    const pdfUrl = await pdf.getAttribute("href");
    if (!pdfUrl) throw Error("PDF_URL_MISSING");
    const pdfResponse = await authenticatedGet(page, pdfUrl);
    expect(pdfResponse.ok()).toBe(true);
    const pdfBytes = await pdfResponse.body();
    expect(pdfBytes.subarray(0, 5).toString()).toBe("%PDF-");
    const issuedPdf = await PDFDocument.load(pdfBytes);
    expect(issuedPdf.getCreator()).toBe("jabotiOS job-v2");
    expect(issuedPdf.getPageCount()).toBeGreaterThan(0);
    writeFileSync(join(tmpdir(), "jabotios-exp-live-v2.pdf"), pdfBytes);
    expect((await authenticatedGet(worker, pdfUrl)).status()).toBe(404);
    await page
      .getByLabel("Motivo do retorno técnico", { exact: true })
      .fill("Verificação técnica posterior");
    await page
      .getByRole("button", { name: "Criar retorno técnico", exact: true })
      .click();
    await expect(page).toHaveURL((url) => url.pathname !== path, {
      timeout: 15000,
    });
    expect(
      runTestSql(
        `SELECT count(*) FROM app.jobs WHERE previous_job_id='${jobId}' AND status='DRAFT'`,
      ),
    ).toBe("1");
  } finally {
    await workerContext.close();
  }
});
