import { test, expect, type Page, type Route } from "@playwright/test";
import sharp from "sharp";
import { runTestSql } from "../support/postgres";
const password = "JabotiOS-test-2026";
const evidence = "docs/implementation/evidence/UI-M11/screenshots";
async function loseCommittedResponse(
  route: Route,
  proofSql: string,
  gate = Promise.resolve(),
) {
  const body = route.request().postData();
  if (body === null) throw Error("ACTION_BODY_MISSING");
  const upstream = await fetch(route.request().url(), {
    method: "POST",
    headers: await route.request().allHeaders(),
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
  });
  await expect.poll(() => runTestSql(proofSql), { timeout: 15000 }).toBe("1");
  await gate;
  await upstream.body?.cancel();
  await route.abort("failed");
}
async function login(page: Page, email = "one@example.test") {
  page.setDefaultTimeout(15000);
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
}
async function customer(page: Page, slug: string, name: string) {
  await page.goto(`/o/${slug}/customers`);
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Novo cliente",
    exact: true,
  });
  await dialog.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await dialog
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible({
    timeout: 15000,
  });
}
async function fits(page: Page) {
  await expect(page.getByRole("main")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("UI-M11 workshop: actual Textile and finance at four widths, uncertain commit retry, manager and worker isolation", async ({
  page,
  browser,
}) => {
  test.setTimeout(300000);
  const name = `Oficina integrada ${Date.now()}`;
  runTestSql(
    "UPDATE app.organizations SET textile_enabled=true,version=version+1 WHERE slug='equipe-unica' AND NOT textile_enabled",
  );
  await login(page);
  await customer(page, "equipe-unica", name);
  await page.goto("/o/equipe-unica/orders");
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Título da ordem").fill(name);
  await page.getByLabel("Prazo de entrega", { exact: true }).fill("2026-11-20");
  await page
    .getByLabel("Descrição do item", { exact: true })
    .fill("Uniformes — acabamento cuidadoso");
  await page.getByLabel("Quantidade planejada", { exact: true }).fill("10");
  await page
    .getByLabel("Etapas em sequência, uma por linha")
    .fill("Acabamento");
  await page
    .getByLabel("Responsável inicial")
    .selectOption({ label: "One Owner" });
  await page.getByRole("button", { name: "Criar ordem", exact: true }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/u);
  const orderPath = new URL(page.url()).pathname,
    orderId = orderPath.split("/").at(-1);
  await page
    .getByRole("button", { name: "Liberar ordem", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Iniciar produção", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Iniciar produção", exact: true })
    .click();
  const op = page.getByRole("article", {
    name: "Etapa 1: Acabamento",
    exact: true,
  });
  await op.getByRole("button", { name: "Iniciar etapa", exact: true }).click();
  const form = op.locator("form").filter({
    has: page.getByRole("button", {
      name: "Registrar apontamento",
      exact: true,
    }),
  });
  await op.getByLabel("Quantidade do apontamento", { exact: true }).fill("1");
  const operation = await form
    .locator('input[name="clientOperationId"]')
    .inputValue();
  let dropped = false;
  await page.route("**/o/**", async (route) => {
    if (
      !dropped &&
      route.request().method() === "POST" &&
      route.request().headers()["next-action"]
    ) {
      dropped = true;
      await loseCommittedResponse(
        route,
        `SELECT count(*) FROM app.production_quantity_events WHERE order_id='${orderId}' AND client_operation_id='${operation}'`,
      );
    } else await route.continue();
  });
  await op
    .getByRole("button", { name: "Registrar apontamento", exact: true })
    .click();
  await expect(
    form.getByRole("button", { name: "Repetir mesma operação", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  expect(
    runTestSql(
      `SELECT count(*) FROM app.production_quantity_events WHERE order_id='${orderId}' AND client_operation_id='${operation}'`,
    ),
  ).toBe("1");
  // Upload is an independent real action that refreshes the same page without
  // removing the pending quantity form. The operation version advances on SQL.
  const png = await sharp({
    create: { width: 16, height: 16, channels: 3, background: "green" },
  })
    .png()
    .toBuffer();
  await page.getByLabel("Arquivo", { exact: true }).setInputFiles({
    name: "integrada.png",
    mimeType: "image/png",
    buffer: png,
  });
  await page
    .getByRole("button", { name: "Enviar evidência", exact: true })
    .click();
  await expect(
    page.getByText("Evidência pronta.", { exact: true }),
  ).toBeVisible({ timeout: 30000 });
  await expect(form.locator('input[name="clientOperationId"]')).toHaveValue(
    operation,
  );
  await form
    .getByRole("button", { name: "Repetir mesma operação", exact: true })
    .click();
  await expect(
    form.getByRole("button", { name: "Repetir mesma operação", exact: true }),
  ).toHaveCount(0);
  expect(
    runTestSql(
      `SELECT count(*) FROM app.production_quantity_events WHERE order_id='${orderId}' AND client_operation_id='${operation}'`,
    ),
  ).toBe("1");
  await page.unroute("**/o/**");
  await page.goto("/o/equipe-unica/receivables");
  await page
    .getByLabel("Cliente", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Descrição da obrigação").fill(`Acabamento ${name}`);
  await page.getByLabel("Valor em centavos (BRL)").fill("12345");
  await page.getByLabel("Vencimento", { exact: true }).fill("2026-09-01");
  await page
    .getByRole("button", { name: "Emitir obrigação", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Obrigação emitida.");
  const debt = runTestSql(
    `SELECT id FROM app.receivables WHERE description='Acabamento ${name}'`,
  );
  await expect(page.getByLabel("Descrição da obrigação")).toHaveValue("");
  await page.goto("/o/equipe-unica/payments");
  await page
    .getByLabel("Cliente pagador", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Nome no recebimento").fill(name);
  await page.getByLabel("Valor recebido em centavos (BRL)").fill("12345");
  const paymentOperation = await page
    .locator("form")
    .filter({
      has: page.getByRole("button", {
        name: "Registrar recebimento",
        exact: true,
      }),
    })
    .locator('input[name="clientOperationId"]')
    .inputValue();
  dropped = false;
  let releaseResponse: (() => void) | undefined;
  const responseGate = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  await page.route("**/o/**", async (route) => {
    if (
      !dropped &&
      route.request().method() === "POST" &&
      route.request().headers()["next-action"]
    ) {
      dropped = true;
      await loseCommittedResponse(
        route,
        `SELECT count(*) FROM app.payments WHERE client_operation_id='${paymentOperation}'`,
        responseGate,
      );
    } else await route.continue();
  });
  await page
    .getByRole("button", { name: "Registrar recebimento", exact: true })
    .click();
  try {
    await expect(
      page.getByLabel("Valor recebido em centavos (BRL)"),
    ).toBeDisabled();
  } finally {
    releaseResponse?.();
  }
  await expect(
    page.getByRole("button", { name: "Repetir mesma operação", exact: true }),
  ).toBeVisible({ timeout: 15000 });
  expect(
    runTestSql(
      `SELECT count(*) FROM app.payments WHERE client_operation_id='${paymentOperation}'`,
    ),
  ).toBe("1");
  await page
    .getByRole("button", { name: "Repetir mesma operação", exact: true })
    .click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/u);
  await page.unroute("**/o/**");
  const paymentPath = new URL(page.url()).pathname;
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [label, path] of [
      ["textile", orderPath],
      ["receivable", `/o/equipe-unica/receivables/${debt}`],
      ["payment", paymentPath],
    ] as const) {
      await page.goto(path);
      await fits(page);
      if (label === "receivable") {
        await expect(
          page.getByRole("heading", { name: "Obrigação", exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("link", { name, exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText("Origem: Compromisso manual · Parcela 1", {
            exact: true,
          }),
        ).toBeVisible();
      }
      if (label === "payment") {
        await page
          .getByText("Registrar efeito já confirmado", { exact: true })
          .click();
        await fits(page);
      }
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement)
          document.activeElement.blur();
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      });
      await page.screenshot({
        path: `${evidence}/${label}-${width}.png`,
        fullPage: true,
      });
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/o/equipe-unica");
  expect(
    await page
      .getByRole("link", { name: "Abrir minha agenda", exact: true })
      .evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toBe("0s");
  const workerContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const managerContext = await browser.newContext();
  try {
    const worker = await workerContext.newPage();
    await login(worker, "worker@example.test");
    await worker.goto("/o/equipe-unica");
    await worker.getByText("Menu", { exact: true }).click();
    await expect(
      worker
        .locator(".mobile-menu")
        .getByRole("link", { name: "Produção têxtil", exact: true }),
    ).toBeVisible();
    await expect(
      worker.getByRole("link", { name: "Recebimentos", exact: true }),
    ).toHaveCount(0);
    await worker.goto(paymentPath);
    await expect(worker).toHaveURL(/error=FORBIDDEN/u);
    await expect(worker.getByRole("main").getByRole("alert")).toContainText(
      "Seu acesso não permite",
    );
    const manager = await managerContext.newPage();
    await login(manager, "multi@example.test");
    await manager.goto("/o/equipe-beta/payments");
    await expect(
      manager.getByLabel("Cliente pagador", { exact: true }),
    ).toBeVisible();
    await expect(manager.getByText(name, { exact: true })).toHaveCount(0);
    await expect(
      manager
        .locator(".desktop-sidebar")
        .getByRole("link", { name: "Configurações", exact: true }),
    ).toHaveCount(0);
    await manager.goto(paymentPath.replace("equipe-unica", "equipe-beta"));
    await expect(
      manager.getByRole("heading", { name: "404", exact: true }),
    ).toBeVisible();
    await expect(manager.getByText(name, { exact: true })).toHaveCount(0);
    await expect(
      manager.getByRole("heading", { name: "Recebimento", exact: true }),
    ).toHaveCount(0);
    const managerName = `Cliente gestor ${Date.now()}`;
    await customer(manager, "equipe-beta", managerName);
    await manager.goto("/o/equipe-beta/payments");
    await manager
      .getByLabel("Cliente pagador", { exact: true })
      .selectOption({ label: managerName });
    await manager.getByLabel("Nome no recebimento").fill(managerName);
    await manager.getByLabel("Valor recebido em centavos (BRL)").fill("101");
    await manager
      .getByRole("button", { name: "Registrar recebimento", exact: true })
      .click();
    await expect(manager).toHaveURL(
      /\/o\/equipe-beta\/payments\/[0-9a-f-]{36}$/u,
    );
    await expect(manager.getByTestId("payment-unallocated")).toHaveText(
      "Sem alocar: R$ 1,01",
    );
  } finally {
    await workerContext.close();
    await managerContext.close();
  }
});

test("UI-M11 creation drawer retains rejected payload and key, Escape focus, then clears only confirmed success", async ({
  page,
}) => {
  test.setTimeout(90000);
  await login(page);
  await page.goto("/o/equipe-unica/catalog");
  const trigger = page.getByRole("button", { name: "Novo item", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", {
    name: "Novo item do catálogo",
    exact: true,
  });
  const title = `Acabamento UI ${Date.now()}`;
  await dialog.getByLabel(/Código de referência/u).fill("   ");
  await dialog.getByLabel(/Nome do item/u).fill(title);
  await dialog.getByLabel(/Preço padrão/u).fill("123,45");
  await dialog
    .getByLabel(/Checklist do serviço/u)
    .fill("Conferir\nRegistrar entrega");
  const operation = await dialog
    .locator('input[name="clientOperationId"]')
    .inputValue();
  await dialog
    .getByRole("button", { name: "Cadastrar no catálogo", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel(/Nome do item/u)).toHaveValue(title);
  await expect(dialog.getByLabel(/Preço padrão/u)).toHaveValue("123,45");
  await expect(dialog.getByLabel(/Checklist do serviço/u)).toHaveValue(
    "Conferir\nRegistrar entrega",
  );
  await expect(dialog.locator('input[name="clientOperationId"]')).toHaveValue(
    operation,
  );
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog.getByLabel(/Nome do item/u)).toHaveValue(title);
  await dialog.getByLabel(/Código de referência/u).fill(`UI-${Date.now()}`);
  await dialog
    .getByRole("button", { name: "Cadastrar no catálogo", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
  await trigger.click();
  await expect(dialog.getByLabel(/Nome do item/u)).toHaveValue("");
  await expect(
    dialog.locator('input[name="clientOperationId"]'),
  ).not.toHaveValue(operation);
});
