import { expect, test, type Page } from "@playwright/test";
import { runTestSql } from "../support/postgres";
async function owner(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("one@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  await page.goto("/o/equipe-unica");
}
async function fits(page: Page) {
  await expect(page.getByRole("main")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

test("UI: public product example supports keyboard and mobile reflow", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Clientes", exact: true }).click();
  await expect(page.getByRole("tabpanel")).toContainText(
    "Pessoas antes de processos.",
  );
  await page
    .getByRole("tab", { name: "Clientes", exact: true })
    .press("ArrowRight");
  await expect(
    page.getByRole("tab", { name: "Serviços", exact: true }),
  ).toBeFocused();
  await expect(page.getByRole("tabpanel")).toContainText(
    "O combinado ganha caminho.",
  );
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await fits(page);
    if (width === 390 || width === 1440)
      await page.screenshot({
        path: info.outputPath(`landing-${width}.png`),
        fullPage: true,
      });
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await page
      .locator(".hero-copy")
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await page.getByRole("link", { name: "Entrar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Entrar no jabotiOS" }),
  ).toBeVisible();
});

test("UI: real workspace reflow, drawer focus, create and role-scoped navigation", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(180000);
  runTestSql(
    "UPDATE app.organizations SET textile_enabled=true,version=version+1 WHERE slug='equipe-unica' AND NOT textile_enabled",
  );
  await owner(page);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of [
      "",
      "/customers",
      "/intake",
      "/catalog",
      "/quotes",
      "/jobs",
      "/calendar",
      "/orders",
      "/receivables",
      "/payments",
      "/settings",
    ] as const) {
      await page.goto(`/o/equipe-unica${route}`);
      await fits(page);
    }
    await page.goto("/o/equipe-unica");
    await fits(page);
    if (width === 1440 || width === 390)
      await page.screenshot({
        path: info.outputPath(`workspace-${width}.png`),
        fullPage: true,
      });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/o/equipe-unica/customers");
  const trigger = page.getByRole("button", {
    name: "Novo cliente",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", {
    name: "Novo cliente",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  expect(
    await dialog.evaluate((el) => el.contains(document.activeElement)),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  const name = `Oficina Aurora UI ${Date.now()}`;
  await dialog.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await dialog
    .getByLabel("E-mail", { exact: true })
    .fill("aurora@example.test");
  await page.screenshot({
    path: info.outputPath("create-mobile.png"),
    fullPage: true,
  });
  await dialog
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByText("Menu", { exact: true }).click();
  await page
    .getByRole("button", { name: "Ir para uma página", exact: true })
    .click();
  const navigation = page.getByRole("dialog", {
    name: "Ir para uma página",
    exact: true,
  });
  await navigation.getByLabel("Buscar página").fill("agenda");
  await navigation.getByRole("link", { name: "Agenda", exact: true }).click();
  await expect(page).toHaveURL(/\/calendar$/u);
  await fits(page);
  const ctx = await browser.newContext();
  try {
    const worker = await ctx.newPage();
    await worker.goto("/login");
    await worker
      .getByLabel("Email", { exact: true })
      .fill("worker@example.test");
    await worker
      .getByLabel("Senha", { exact: true })
      .fill("JabotiOS-test-2026");
    await worker.getByRole("button", { name: "Entrar", exact: true }).click();
    await worker.goto("/o/equipe-unica");
    await expect(
      worker.getByRole("link", { name: "Clientes", exact: true }),
    ).toHaveCount(0);
    await expect(
      worker.getByRole("link", { name: "Orçamentos", exact: true }),
    ).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("UI: catalog preserves exact BRL, zero and checklist through existing command", async ({
  page,
}) => {
  test.setTimeout(90000);
  await owner(page);
  for (const [display, minor] of [
    ["0,00", "0"],
    ["90000000000000,00", "9000000000000000"],
  ] as const) {
    await page.goto("/o/equipe-unica/catalog");
    await page.getByRole("button", { name: "Novo item", exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: "Novo item do catálogo",
      exact: true,
    });
    const code = `UI-${minor}-${Date.now()}`;
    await dialog.getByLabel(/Código de referência/u).fill(code);
    await dialog.getByLabel(/Nome do item/u).fill(code);
    const price = dialog.getByLabel(/Preço padrão/u);
    await price.fill("0,001");
    expect(
      await price.evaluate(
        (el) => el instanceof HTMLInputElement && el.validity.patternMismatch,
      ),
    ).toBe(true);
    await price.fill(display);
    await dialog
      .getByLabel(/Checklist do serviço/u)
      .fill("Conferir acabamento\nRegistrar foto final");
    await dialog
      .getByRole("button", { name: "Cadastrar no catálogo", exact: true })
      .click();
    await expect(page.getByText(code, { exact: true }).first()).toBeVisible({
      timeout: 15000,
    });
    const json = runTestSql(
      `SELECT json_build_object('price',default_unit_price_minor::text,'checklist',template_config->'checklist') FROM app.catalog_items WHERE code='${code}'`,
    );
    expect(JSON.parse(json)).toEqual({
      price: minor,
      checklist: ["Conferir acabamento", "Registrar foto final"],
    });
  }
});
