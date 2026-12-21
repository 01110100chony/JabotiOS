import { expect, test, type Page } from "@playwright/test";

// These scenarios only read business data. No model inference or domain mutation.
async function login(
  page: Page,
  email = "one@example.test",
  slug = "equipe-unica",
) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
  await page.goto(`/o/${slug}`);
  await expect(page.getByLabel("Aparência", { exact: true })).toBeEnabled();
  await expect(page.locator(".attention-intro")).toBeVisible();
}
async function fits(page: Page) {
  await expect(page.getByRole("main")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("FOREST appearance persists across reload, navigation and system changes without hydration errors", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" ||
      /Encountered a script tag while rendering React component|hydration/iu.test(
        message.text(),
      )
    )
      errors.push(message.text());
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/login");
  await page.evaluate(() =>
    localStorage.setItem("jabotios:appearance", "dark"),
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await login(page);
  const appearance = page.getByLabel("Aparência", { exact: true });
  await appearance.selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(appearance).toBeEnabled();
  await expect(appearance).toHaveValue("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("link", { name: "Abrir serviços", exact: true }).click();
  await expect(page).toHaveURL(/\/jobs/u);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await appearance.selectOption("light");
  await page.reload();
  await expect(appearance).toHaveValue("light");
  await appearance.selectOption("system");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await appearance.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(appearance).toBeFocused();
  expect(
    await appearance.evaluate(
      (element) => getComputedStyle(element).outlineStyle,
    ),
  ).not.toBe("none");
  expect(errors).toEqual([]);
});

test("FOREST unique navigation icons, mobile menu and native dialog keep keyboard behavior", async ({
  page,
}) => {
  test.setTimeout(120000);
  await login(page);
  const names = await page
    .locator(".desktop-sidebar [data-nav-icon]")
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute("data-nav-icon")),
    );
  expect(names.length).toBeGreaterThan(12);
  expect(new Set(names).size).toBe(names.length);
  const icons = await page
    .locator(".desktop-sidebar .nav-link svg")
    .evaluateAll((svgs) => svgs.map((svg) => svg.innerHTML));
  expect(new Set(icons).size).toBe(icons.length);
  const logout = await page
    .locator(".desktop-sidebar .sidebar-logout")
    .boundingBox();
  expect(logout).not.toBeNull();
  expect((logout?.y ?? 0) + (logout?.height ?? 0)).toBeLessThanOrEqual(
    page.viewportSize()?.height ?? 720,
  );
  await page.locator(".desktop-sidebar .sidebar-search").click();
  const dialog = page.getByRole("dialog", { name: "Ir para uma página" });
  await expect(dialog).toBeVisible();
  await page.getByLabel("Buscar página").fill("Indicadores");
  await expect(dialog.getByRole("link", { name: "Indicadores" })).toBeVisible();
  // Native search inputs consume Escape to clear a nonempty query first.
  await page.getByLabel("Buscar página").fill("");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".desktop-sidebar .sidebar-search")).toBeFocused();
  await page.setViewportSize({ width: 320, height: 800 });
  await page.locator(".mobile-sidebar > summary").click();
  const menu = page.locator(".mobile-menu");
  await menu.getByRole("link", { name: "Recorrências", exact: true }).click();
  await expect(page).toHaveURL(/\/recurrence/u);
  await expect(page.locator(".mobile-sidebar")).not.toHaveAttribute("open");
  await fits(page);
});

test("FOREST light and dark surfaces reflow through every module and dialog", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  await login(page);
  const base = "/o/equipe-unica";
  const routes = [
    "jobs",
    "orders",
    "calendar",
    "intake",
    "quotes",
    "customers",
    "recurrence",
    "catalog",
    "receivables",
    "payments",
    "reconciliation",
    "analytics",
    "settings",
  ];
  for (const theme of ["light", "dark"]) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByLabel("Aparência", { exact: true }).selectOption(theme);
    for (const route of routes) {
      await page.goto(`${base}/${route}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await fits(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    }
    await page.goto(
      `${base}/analytics?start=2026-10-01&end=2026-11-01&group=pilot`,
    );
    const financialTab = page
      .getByRole("navigation", { name: "Grupos de indicadores" })
      .getByRole("link", { name: "Financeiro", exact: true });
    await financialTab.click();
    await expect(page).toHaveURL(/group=finance/u);
    await expect(page).toHaveURL(/start=2026-10-01/u);
    await expect(page).toHaveURL(/end=2026-11-01/u);
    await expect(financialTab).toHaveAttribute("aria-current", "page");
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ["", "/analytics", "/customers"]) {
        await page.goto(`${base}${route}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await fits(page);
        if (width === 390 || width === 1440)
          await page.screenshot({
            path: info.outputPath(
              `${route.slice(1) || "home"}-${theme}-${width}.png`,
            ),
            fullPage: true,
            caret: "initial",
          });
      }
      await page
        .getByRole("button", { name: "Novo cliente", exact: true })
        .click();
      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible();
      await expect(
        drawer.getByRole("button", { name: "Fechar painel" }),
      ).toBeFocused();
      await fits(page);
      if (width === 390 || width === 1440)
        await page.screenshot({
          path: info.outputPath(`dialog-${theme}-${width}.png`),
          fullPage: true,
          caret: "initial",
        });
      await page.keyboard.press("Escape");
      await expect(drawer).not.toBeVisible();
    }
  }
});

test("FOREST static ASCII, reduced motion, suggestions and copilot entry retain real controls", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await login(page);
  await page.goto("/o/equipe-unica/copilot");
  // Production intentionally blocks the local AI pilot. No backend flag is bypassed.
  if (process.env.CI || process.env.JABOTIOS_E2E_PRODUCTION === "1") {
    await expect(page.getByText(/404/u).first()).toBeVisible();
    return;
  }
  await expect(
    page.getByRole("heading", { name: "Copiloto operacional", exact: true }),
  ).toBeVisible();
  const scene = page.locator(".copilot-welcome .jaboti-scene");
  await expect(scene).toHaveAttribute("aria-hidden", "true");
  await expect(scene.locator("text")).toHaveCount(136);
  await expect(scene.locator("a, button, input, [tabindex]")).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(scene).toHaveAttribute("data-playing", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await scene
      .locator(".jaboti-figure")
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 400 });
  await page.locator(".workspace-footer").scrollIntoViewIfNeeded();
  await expect(scene).toHaveAttribute("data-playing", "false");
  expect(
    await scene
      .locator(".jaboti-figure")
      .evaluate((el) => getComputedStyle(el).animationPlayState),
  ).toBe("paused");
  await page
    .getByRole("button", { name: "Quais demandas estão abertas?", exact: true })
    .click();
  const prompt = page.getByLabel("Sua pergunta ou cadastro para preparar");
  await expect(prompt).toHaveValue("Quais demandas estão abertas?");
  await expect(prompt).toBeFocused();
  await expect(page.getByLabel("Provedor", { exact: true })).toBeVisible();
  for (const theme of ["light", "dark"]) {
    await page.getByLabel("Aparência", { exact: true }).selectOption(theme);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await fits(page);
      if (width <= 768)
        expect(
          await scene
            .locator(".jaboti-figure")
            .evaluate((el) => getComputedStyle(el).animationName),
        ).toBe("none");
      await page.screenshot({
        path: info.outputPath(`copilot-${theme}-${width}.png`),
        fullPage: true,
        caret: "initial",
      });
    }
  }
});

test("FOREST role boundaries preserve worker scope and manager navigation", async ({
  browser,
}) => {
  test.setTimeout(120000);
  const worker = await browser.newPage();
  await login(worker, "worker@example.test");
  await expect(
    worker.getByRole("heading", {
      name: "Meu trabalho para continuar",
      exact: true,
    }),
  ).toBeVisible();
  await worker.getByLabel("Aparência", { exact: true }).selectOption("dark");
  for (const name of [
    "Copiloto",
    "Clientes",
    "Contas a receber",
    "Configurações",
  ])
    await expect(
      worker
        .getByRole("navigation", { name: "Navegação principal" })
        .getByRole("link", { name, exact: true }),
    ).toHaveCount(0);
  await worker.goto("/o/equipe-unica/copilot");
  await expect(worker.getByText(/404/u).first()).toBeVisible();
  await worker.close();
  const manager = await browser.newPage();
  await login(manager, "multi@example.test", "equipe-beta");
  const nav = manager.getByRole("navigation", { name: "Navegação principal" });
  await expect(
    nav.getByRole("link", { name: "Clientes", exact: true }),
  ).toBeVisible();
  await expect(
    nav.getByRole("link", { name: "Configurações", exact: true }),
  ).toHaveCount(0);
  await manager.close();
});
