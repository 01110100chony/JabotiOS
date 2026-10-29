import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";

// This file deliberately requires a separate opt-in for its small paid UI scenario.
test.describe("COP integrated pilot", () => {
  test.skip(
    process.env.JABOTIOS_AI_REAL_UI !== "true",
    "Opt-in paid UI smoke only.",
  );
  test("mobile consultation, visible proposal, explicit approval and conventional CRM record", async ({
    page,
  }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/login");
    await page.getByLabel("Email").fill("one@example.test");
    await page.getByLabel("Senha").fill("JabotiOS-test-2026");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page).toHaveURL(/\/organizations/u);
    await page.goto("/o/equipe-unica");
    await page.getByRole("link", { name: "Consultar copiloto" }).click();
    await expect(
      page.getByRole("heading", { name: "Copiloto operacional" }),
    ).toBeVisible();
    await page
      .getByLabel("Provedor", { exact: true })
      .selectOption("anthropic");
    await page
      .getByLabel("Sua pergunta ou cadastro para preparar")
      .fill(
        "Consulte get_open_requests e informe as demandas abertas desta equipe.",
      );
    await page.getByRole("button", { name: "Enviar pergunta" }).click();
    await expect(page.locator(".copilot-reply")).toHaveCount(1, {
      timeout: 60000,
    });
    await page.getByText(/Consultas executadas/u).click();
    await expect(
      page.getByRole("heading", { name: /get_open_requests/u }),
    ).toBeVisible();
    const name = `Cliente Piloto UI ${Date.now()}`;
    await page
      .getByLabel("Sua pergunta ou cadastro para preparar")
      .fill(
        `Prepare o cadastro da pessoa física ${name}. Use prepare_customer; não cadastre sem a confirmação na interface.`,
      );
    await page.getByRole("button", { name: "Enviar pergunta" }).click();
    await expect(
      page.getByRole("heading", { name: "Revisar novo cliente" }),
    ).toBeVisible({ timeout: 60000 });
    await expect(
      page.getByRole("button", { name: "Confirmar criação deste cliente" }),
    ).toBeEnabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    mkdirSync("docs/implementation/evidence/COP/screenshots", {
      recursive: true,
    });
    await page.screenshot({
      path: "docs/implementation/evidence/COP/screenshots/copilot-390.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: "docs/implementation/evidence/COP/screenshots/copilot-1440.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Confirmar criação deste cliente" })
      .click();
    await expect(
      page.getByRole("link", { name: "Abrir cadastro confirmado" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Abrir cadastro confirmado" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  });
  test("WORKER cannot open management copilot", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("worker@example.test");
    await page.getByLabel("Senha").fill("JabotiOS-test-2026");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page).toHaveURL(/\/organizations/u);
    await page.goto("/o/equipe-unica/copilot");
    await expect(page.getByText(/404/u).first()).toBeVisible();
  });
});
