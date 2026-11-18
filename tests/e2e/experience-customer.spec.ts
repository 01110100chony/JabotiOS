import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
}
test("EXP customer context precedes editing and preserves origin, financial meaning, filtering and worker denial", async ({
  page,
  browser,
}) => {
  test.setTimeout(240000);
  page.setDefaultTimeout(20000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const base = "/o/equipe-unica",
    name = `Cliente memória ${Date.now()}`,
    title = `Conferência técnica ${Date.now()} — revisão remota dos equipamentos e verificação detalhada das condições acordadas com o cliente para este atendimento`;
  await login(page, "one@example.test");
  await page.goto(`${base}/customers`);
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await page.getByLabel("Tipo *", { exact: true }).selectOption("PERSON");
  await page
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}(?:\?|$)/u);
  const customerPath = new URL(page.url()).pathname;
  await expect(
    page.getByRole("region", { name: "Últimas conclusões", exact: true }),
  ).toContainText("Ainda não há serviço concluído");
  await expect(
    page.getByRole("region", { name: "Recorrências registradas", exact: true }),
  ).toContainText("Nenhuma ocorrência futura pendente registrada.");
  await expect(
    page.getByLabel("Nome / Razão Social", { exact: true }),
  ).not.toBeVisible();
  await page.goto(`${base}/jobs`);
  await page.getByRole("button", { name: "Novo serviço", exact: true }).click();
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Título do serviço", { exact: true }).fill(title);
  await page
    .getByLabel("Descrição operacional", { exact: true })
    .fill("Conferência remota solicitada pelo cliente.");
  await page
    .getByRole("button", { name: "Criar serviço", exact: true })
    .click();
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/u);
  const jobPath = new URL(page.url()).pathname;
  await page
    .getByLabel("Justificativa de atendimento sem visita (opcional)", {
      exact: true,
    })
    .fill("Cliente autorizou a conferência remota.");
  await page
    .getByRole("button", { name: "Preparar serviço", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Iniciar serviço", exact: true })
    .click();
  await expect(
    page.locator(".shell-header strong").filter({ hasText: /^Em andamento$/u }),
  ).toBeVisible();
  await page
    .getByLabel("Registro da entrega", { exact: true })
    .fill("Conferência concluída e reconhecida pelo cliente.");
  await page
    .getByLabel("Confirmo que a entrega operacional foi reconhecida.", {
      exact: true,
    })
    .check();
  await page
    .getByRole("button", { name: "Concluir serviço", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Criar retorno técnico", exact: true }),
  ).toBeVisible({ timeout: 30000 });
  const work = page.getByRole("region", {
    name: "Contexto deste trabalho",
    exact: true,
  });
  await work.getByRole("link", { name: "Abrir cliente", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Últimas conclusões", exact: true }),
  ).toContainText(title);
  await expect(
    page.getByRole("region", {
      name: "Compromissos financeiros em aberto",
      exact: true,
    }),
  ).toContainText("Nenhuma obrigação emitida com saldo em aberto.");
  await page
    .getByRole("link", { name: "Voltar ao serviço", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Emitir obrigação", exact: true })
    .click();
  await page
    .getByLabel("Valor em centavos (BRL)", { exact: true })
    .fill("10000");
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
  await work.getByRole("link", { name: "Abrir cliente", exact: true }).click();
  const finance = page.getByRole("region", {
    name: "Compromissos financeiros em aberto",
    exact: true,
  });
  await expect(finance).toContainText("Saldo ainda em aberto: R$ 100,00");
  await expect(
    finance.getByRole("link", { name: "Serviço de campo", exact: true }),
  ).toHaveAttribute("href", new RegExp(jobPath, "u"));
  const dir = "docs/implementation/evidence/EXP/screenshots";
  mkdirSync(dir, { recursive: true });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `${dir}/customer-context-${width}.png` });
  }
  const history = page.getByRole("region", {
    name: "Histórico e registros de origem",
    exact: true,
  });
  await history
    .getByLabel("Mostrar no histórico", { exact: true })
    .selectOption("finance");
  await history
    .getByRole("button", { name: "Consultar histórico", exact: true })
    .click();
  await expect(history.locator(".customer-records > li")).toHaveCount(1);
  expect(new URL(page.url()).searchParams.get("historyType")).toBe("finance");
  await page.locator("#customer-registration > summary").click();
  const edit = page.getByRole("region", {
    name: "Editar dados do cliente",
    exact: true,
  });
  await edit.getByLabel("Telefone", { exact: true }).fill("(43) 98888-1234");
  await edit
    .getByRole("button", { name: "Salvar alterações", exact: true })
    .click();
  await expect(edit.getByRole("status")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("historyType")).toBe("finance");
  await expect(
    page.getByRole("region", {
      name: "Antes do próximo atendimento",
      exact: true,
    }),
  ).toContainText("(43) 98888-1234");
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await history.scrollIntoViewIfNeeded();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `${dir}/customer-history-${width}.png` });
  }
  await history
    .getByRole("link", { name: "Abrir obrigação financeira", exact: true })
    .focus();
  await expect(
    history.getByRole("link", {
      name: "Abrir obrigação financeira",
      exact: true,
    }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("receivable-outstanding")).toContainText(
    "100,00",
  );
  const backToCustomer = page.getByRole("link", {
    name: "Voltar ao cliente",
    exact: true,
  });
  await expect(backToCustomer).toHaveAttribute("href", /historyType=finance/u);
  await backToCustomer.click();
  await expect(history).toBeVisible();
  expect(new URL(page.url()).searchParams.get("historyType")).toBe("finance");
  await page.goto(`${customerPath}?historyAfter=bad`);
  await expect(
    page.getByRole("alert").filter({ hasText: "Histórico não consultado" }),
  ).toContainText("O filtro ou a página informada é inválida.");
  await page
    .getByRole("link", { name: "Reabrir o histórico do cliente", exact: true })
    .click();
  await expect(
    page.getByRole("region", {
      name: "Histórico e registros de origem",
      exact: true,
    }),
  ).toBeVisible();
  const workerContext = await browser.newContext(),
    worker = await workerContext.newPage();
  try {
    await login(worker, "worker@example.test");
    const denied = await worker.goto(customerPath);
    await expect(worker).toHaveURL(/\/o\/equipe-unica\?error=unauthorized$/u);
    expect(await denied?.text()).not.toContain(title);
    await expect(
      worker.getByRole("heading", { name, exact: true }),
    ).toHaveCount(0);
    await expect(
      worker.getByRole("heading", {
        name: "Compromissos financeiros em aberto",
        exact: true,
      }),
    ).toHaveCount(0);
  } finally {
    await workerContext.close();
  }
});
