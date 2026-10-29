import {
  expect as baseExpect,
  test,
  type Page,
  type Locator,
} from "@playwright/test";
import { runTestSql } from "../support/postgres";
import sharp from "sharp";
import { authenticatedGet } from "./authenticated-get";
const expect = baseExpect.configure({ timeout: 15000 });
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u, { timeout: 15000 });
}
async function point(op: Locator, kind: string, quantity: string) {
  const before = await op
    .getByRole("group", { name: /^Quantidades de /u })
    .textContent();
  await op
    .getByLabel("Tipo de apontamento", { exact: true })
    .selectOption(kind);
  await op
    .getByLabel("Quantidade do apontamento", { exact: true })
    .fill(quantity);
  await op
    .getByRole("button", { name: "Registrar apontamento", exact: true })
    .click();
  await expect(
    op.getByRole("group", { name: /^Quantidades de /u }),
  ).not.toHaveText(before ?? "", {
    timeout: 15000,
  });
}
test("M7 mobile: assigned worker, rework, private evidence, partial delivery and consecutive terminal corrections", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(300000);
  page.setDefaultTimeout(15000);
  // Only the dedicated disposable E2E fixture is changed by this administrative setup.
  runTestSql(
    "UPDATE app.organizations SET textile_enabled=true,version=version+1 WHERE slug='equipe-unica'",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "one@example.test");
  const customer = `Cliente Textile ${Date.now()}`,
    title = `Produção Textile ${Date.now()}`;
  await page.goto("/o/equipe-unica/customers");
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(customer);
  await page.getByLabel(/Tipo/u).selectOption("PERSON");
  await page
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: customer, exact: true }),
  ).toBeVisible();
  await page.goto("/o/equipe-unica/orders");
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: customer });
  await page.getByLabel("Título da ordem").fill(title);
  await page.getByLabel("Prazo de entrega", { exact: true }).fill("2026-10-28");
  await page.getByLabel("Descrição do item", { exact: true }).fill("Camisetas");
  await page.getByLabel("Quantidade planejada", { exact: true }).fill("10");
  await page
    .getByLabel("Etapas em sequência, uma por linha")
    .fill("Corte\nAcabamento");
  await page
    .getByLabel("Responsável inicial")
    .selectOption({ label: "One Worker" });
  await page.getByRole("button", { name: "Criar ordem", exact: true }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/u);
  const path = new URL(page.url()).pathname,
    orderId = path.split("/").at(-1);
  if (!orderId) throw Error("ORDER_ID_MISSING");
  const first = page.getByRole("article", {
      name: "Etapa 1: Corte",
      exact: true,
    }),
    last = page.getByRole("article", {
      name: "Etapa 2: Acabamento",
      exact: true,
    });
  await last.getByText("Atribuir responsável", { exact: true }).click();
  await last
    .getByLabel("Responsável interno")
    .selectOption({ label: "One Owner" });
  await last.getByRole("button", { name: "Salvar responsável" }).click();
  await expect(
    last.getByText("Responsável: One Owner", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Liberar ordem", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Iniciar produção", exact: true })
    .click();
  await expect(
    last.getByRole("button", { name: "Iniciar etapa" }),
  ).toBeDisabled();
  const workerContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    }),
    worker = await workerContext.newPage();
  try {
    worker.setDefaultTimeout(15000);
    await login(worker, "worker@example.test");
    await worker.goto(path);
    await expect(worker.getByRole("article")).toHaveCount(1);
    await expect(
      worker.getByRole("heading", { name: "Quantidades e entregas por item" }),
    ).toHaveCount(0);
    const own = worker.getByRole("article", {
      name: "Etapa 1: Corte",
      exact: true,
    });
    await own
      .getByRole("button", { name: "Iniciar etapa", exact: true })
      .click();
    const quantityForm = own.locator("form").filter({
      has: worker.getByRole("button", {
        name: "Registrar apontamento",
        exact: true,
      }),
    });
    const failedKey = await quantityForm
      .locator('input[name="clientOperationId"]')
      .inputValue();
    await own
      .getByLabel("Quantidade do apontamento", { exact: true })
      .fill("999999");
    await own
      .getByRole("button", { name: "Registrar apontamento", exact: true })
      .click();
    await expect(quantityForm.getByRole("alert")).toBeVisible();
    await expect(
      own.getByLabel("Quantidade do apontamento", { exact: true }),
    ).toHaveValue("999999");
    await expect(
      quantityForm.locator('input[name="clientOperationId"]'),
    ).toHaveValue(failedKey);
    await point(own, "GOOD", "7");
    await expect(
      own.getByLabel("Quantidade do apontamento", { exact: true }),
    ).toHaveValue("");
    await expect(
      quantityForm.locator('input[name="clientOperationId"]'),
    ).not.toHaveValue(failedKey);
    await point(own, "REWORK_OPEN", "2");
    await point(own, "REWORK_PASS", "2");
    await point(own, "REWORK_RESOLVE", "2");
    await point(own, "LOSS", "1");
    // Extra valid historical effort facts are pagination fixtures only.
    // All five processing commands above use the real worker UI/domain path.
    runTestSql(`INSERT INTO app.production_quantity_events(id,organization_id,provenance_source,correlation_id,client_operation_id,order_id,item_id,operation_id,unit,kind,quantity,occurred_at,reason)
      SELECT gen_random_uuid(),e.organization_id,'SYSTEM',gen_random_uuid(),gen_random_uuid(),e.order_id,e.item_id,e.operation_id,e.unit,'REWORK_PASS',1,clock_timestamp(),'Historical pagination fixture'
      FROM app.production_quantity_events e CROSS JOIN generate_series(1,101)
      WHERE e.id=(SELECT id FROM app.production_quantity_events WHERE order_id='${orderId}' AND kind='REWORK_PASS' LIMIT 1)`);
    await worker.reload();
    await own
      .getByRole("button", { name: "Concluir etapa", exact: true })
      .click();
    await expect(own.getByText("Concluída", { exact: true })).toBeVisible();
    const png = await sharp({
      create: { width: 16, height: 16, channels: 3, background: "green" },
    })
      .png()
      .toBuffer();
    await worker.getByLabel("Arquivo", { exact: true }).setInputFiles({
      name: "textile.png",
      mimeType: "image/png",
      buffer: png,
    });
    await worker
      .getByRole("button", { name: "Enviar evidência", exact: true })
      .click();
    await expect(
      worker.getByText("Evidência pronta.", { exact: true }),
    ).toBeVisible({ timeout: 30000 });
    const fileUrl = await worker
      .getByRole("link", { name: "Abrir arquivo", exact: true })
      .getAttribute("href");
    if (!fileUrl) throw Error("FILE_MISSING");
    const downloaded = await authenticatedGet(worker, fileUrl);
    expect(downloaded.ok()).toBe(true);
    expect((await downloaded.body()).subarray(0, 8)).toEqual(
      png.subarray(0, 8),
    );
    await page.reload();
    await first.getByText("Quantidades desta etapa", { exact: true }).click();
    await expect(
      first.getByRole("link", {
        name: "Ver composição: Entrada calculada da etapa · 10 UN",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      first.getByRole("link", {
        name: "Ver composição: Boa nesta etapa · 9 UN",
        exact: true,
      }),
    ).toBeVisible();
    await last
      .getByRole("button", { name: "Iniciar etapa", exact: true })
      .click();
    await point(last, "GOOD", "9");
    await last
      .getByRole("button", { name: "Concluir etapa", exact: true })
      .click();
    await expect(last.getByText("Concluída", { exact: true })).toBeVisible();
    await page.getByText("Reduzir escopo acordado", { exact: true }).click();
    await page.getByLabel("Quantidade a reduzir", { exact: true }).fill("1");
    await page
      .getByLabel("Motivo do acordo", { exact: true })
      .fill("Cliente concordou com nove peças");
    await page
      .getByRole("button", { name: "Confirmar redução de escopo" })
      .click();
    await expect(
      page
        .getByRole("article", {
          name: "Quantidades e entregas de Camisetas",
          exact: true,
        })
        .getByRole("link", {
          name: "Ver composição: Combinado atual · 9 UN",
          exact: true,
        }),
    ).toBeVisible({ timeout: 15000 });
    await page
      .getByRole("button", { name: "Marcar pronta para entrega" })
      .click();
    await expect(page.locator("header")).toContainText("Pronta para entrega", {
      timeout: 15000,
    });
    await page.getByLabel("Quantidade entregue", { exact: true }).fill("4");
    await page
      .getByRole("button", { name: "Registrar entrega parcial ou total" })
      .click();
    const quantities = page.getByRole("article", {
      name: "Quantidades e entregas de Camisetas",
      exact: true,
    });
    await expect(
      quantities.getByRole("link", {
        name: "Ver composição: Produção final boa · 9 UN",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      quantities.getByRole("link", {
        name: "Ver composição: Disponível para entregar · 5 UN",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      quantities.getByRole("link", {
        name: "Ver composição: Já entregue · 4 UN",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator("header")).toContainText("Pronta para entrega");
    await page
      .getByRole("button", { name: "Concluir entrega da ordem" })
      .click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "Registre a entrega de toda a quantidade acordada antes de encerrar.",
    );
    await page.getByLabel("Quantidade entregue", { exact: true }).fill("5");
    await page
      .getByRole("button", { name: "Registrar entrega parcial ou total" })
      .click();
    await expect(
      quantities.getByRole("link", {
        name: "Ver composição: Disponível para entregar · 0 UN",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      quantities.getByRole("link", {
        name: "Ver composição: Já entregue · 9 UN",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Concluir entrega da ordem" })
      .click();
    await expect(page.locator("header")).toContainText("Entregue");
    // A valid batch keeps selections across different candidate pages.
    await page.getByText("Corrigir erros de registro", { exact: true }).click();
    const batch = page.locator("details").filter({
      has: page
        .locator("summary")
        .filter({ hasText: /^Corrigir erros de registro$/u }),
    });
    await batch
      .locator("li")
      .filter({ hasText: /^Passagem de retrabalho/u })
      .first()
      .getByRole("button", { name: "Adicionar à correção" })
      .click();
    await batch
      .getByRole("button", { name: "Mais fatos", exact: true })
      .click();
    await batch
      .locator("li")
      .filter({ hasText: /^Passagem de retrabalho/u })
      .first()
      .getByRole("button", { name: "Adicionar à correção" })
      .click();
    await expect(
      batch.getByLabel("Quantidade a compensar", { exact: true }),
    ).toHaveCount(2);
    for (let i = 0; i < 2; i++)
      await batch
        .getByLabel("Quantidade a compensar", { exact: true })
        .nth(i)
        .fill("1");
    await batch
      .getByLabel("Motivo da correção", { exact: true })
      .fill("Duas passagens registradas em duplicidade");
    await batch
      .getByRole("button", { name: "Aplicar correções selecionadas" })
      .click();
    await expect(batch).not.toHaveAttribute("open", "", { timeout: 15000 });
    // Two consecutive recording corrections exercise client candidate/version refresh.
    for (let i = 0; i < 2; i++) {
      await page
        .getByText("Corrigir erros de registro", { exact: true })
        .click();
      const candidates = page.locator("details").filter({
        has: page
          .locator("summary")
          .filter({ hasText: /^Corrigir erros de registro$/u }),
      });
      await candidates
        .locator("li")
        .filter({ hasText: /^Entrega/u })
        .first()
        .getByRole("button", { name: "Adicionar à correção" })
        .click();
      await candidates
        .getByLabel("Quantidade a compensar", { exact: true })
        .fill("1");
      await candidates
        .getByLabel(
          "Redução de escopo explicitamente acordada nesta correção, se houver",
        )
        .fill("1");
      await candidates
        .getByLabel("Motivo da correção", { exact: true })
        .fill("Quantidade digitada a maior; acordo reduzido");
      await candidates
        .getByLabel("Evidência do erro de registro de entrega, se aplicável")
        .fill("Comprovante assinado confirma quantidade menor");
      await candidates
        .getByRole("button", { name: "Aplicar correções selecionadas" })
        .click();
      await expect(
        quantities.getByRole("link", {
          name: `Ver composição: Combinado atual · ${8 - i} UN`,
          exact: true,
        }),
      ).toBeVisible({ timeout: 15000 });
      await expect(page.locator("header")).toContainText("Entregue");
      await expect(
        page.getByRole("button", { name: "Aplicar correções selecionadas" }),
      ).toHaveCount(0, { timeout: 15000 });
    }
    expect(
      runTestSql(
        `SELECT status FROM app.production_orders WHERE id='${orderId}'`,
      ),
    ).toBe("DELIVERED");
    expect(
      runTestSql(
        `SELECT sum(CASE WHEN e.kind='DELIVERY' THEN e.quantity WHEN e.kind='COMPENSATION' AND o.kind='DELIVERY' THEN -e.quantity ELSE 0 END)::text FROM app.production_quantity_events e LEFT JOIN app.production_quantity_events o ON o.id=e.original_event_id WHERE e.order_id='${orderId}'`,
      ),
    ).toBe("7.000000");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath("m7-mobile.png") });
    await page.screenshot({
      path: testInfo.outputPath("m7-mobile-full.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const outsiderContext = await browser.newContext(),
      outsider = await outsiderContext.newPage();
    try {
      await login(outsider, "multi@example.test");
      await outsider.goto(path.replace("equipe-unica", "equipe-beta"));
      await expect(
        outsider.getByRole("heading", { name: title, exact: true }),
      ).toHaveCount(0);
      expect(
        (
          await authenticatedGet(
            outsider,
            fileUrl.replace("equipe-unica", "equipe-beta"),
          )
        ).status(),
      ).toBe(404);
    } finally {
      await outsiderContext.close();
    }
    await worker.reload();
    await expect(
      worker.getByRole("button", { name: "Concluir etapa" }),
    ).toHaveCount(0);
  } finally {
    await workerContext.close();
  }
});
