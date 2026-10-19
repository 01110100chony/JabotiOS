import { waitForIssuedQuotePdf } from "./quote-pdf-ready";
import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { runTestSql } from "../support/postgres";
test("M5 anonymous public flow: VIEW/PDF, revoke and single PUBLIC_LINK acceptance", async ({
  page,
  browser,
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
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}$/u, { timeout: 15000 });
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
  await page
    .getByRole("button", { name: "Gerar link de visualização", exact: true })
    .click();
  const viewInput = page.getByLabel("Link: Gerar link de visualização", {
    exact: true,
  });
  await expect(viewInput).toHaveValue(/^\/q\/[A-Za-z0-9_-]{43}$/u);
  const viewPath = await viewInput.inputValue(),
    context = await browser.newContext(),
    anonymous = await context.newPage();
  try {
    await anonymous.setViewportSize({ width: 390, height: 844 });
    const response = await anonymous.goto(viewPath);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["cache-control"]).toContain("no-store");
    expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(
      anonymous.getByRole("button", { name: "Confirmar aceite" }),
    ).toHaveCount(0);
    await expect(
      anonymous.getByText("Condições preservadas no documento", {
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await anonymous.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await anonymous.screenshot({
      path: "test-results/m5-public-mobile.png",
      fullPage: true,
    });
    const event = anonymous.waitForEvent("download");
    await anonymous
      .getByRole("link", { name: "Baixar PDF", exact: true })
      .click();
    const downloaded = await event,
      path = await downloaded.path();
    if (!path) throw Error("PUBLIC_DOWNLOAD_MISSING");
    const bytes = await readFile(path),
      hash = runTestSql(
        `SELECT encode(o.checksum_sha256,'hex') FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE a.quote_id='${quoteId}' AND a.purpose='PDF' AND o.status='READY'`,
      );
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(hash);
    const tokenHash = createHash("sha256")
        .update(viewPath.split("/").at(-1) ?? "")
        .digest("hex"),
      capabilityId = runTestSql(
        `SELECT id FROM app.public_capabilities WHERE token_hash=decode('${tokenHash}','hex')`,
      );
    await page.reload();
    await page
      .locator(`form:has(input[name="capabilityId"][value="${capabilityId}"])`)
      .getByRole("button", { name: "Revogar link", exact: true })
      .click();
    await expect(
      page.locator(`[data-capability-id="${capabilityId}"]`),
    ).toContainText("Revogado", { timeout: 30000 });
    expect(
      runTestSql(
        `SELECT (revoked_at IS NOT NULL)::text FROM app.public_capabilities WHERE id='${capabilityId}'`,
      ),
    ).toBe("true");
    await anonymous.goto(viewPath);
    await expect(
      anonymous.getByRole("heading", { name: "404", exact: true }),
    ).toBeVisible();
    await expect(
      anonymous.getByRole("region", {
        name: "Orçamento apresentado",
        exact: true,
      }),
    ).toHaveCount(0);
    expect((await anonymous.request.get(viewPath + "/pdf")).status()).toBe(404);
    await page
      .getByRole("button", { name: "Gerar link de aceite", exact: true })
      .click();
    const acceptInput = page.getByLabel("Link: Gerar link de aceite", {
      exact: true,
    });
    await expect(acceptInput).toHaveValue(/^\/q\/[A-Za-z0-9_-]{43}$/u);
    const acceptPath = await acceptInput.inputValue();
    await anonymous.goto(acceptPath);
    const acceptanceOperation = await anonymous
      .locator('input[name="clientOperationId"]')
      .inputValue();
    await anonymous.getByLabel("Seu nome", { exact: true }).fill("   ");
    await anonymous
      .getByLabel("Referência (opcional)", { exact: true })
      .fill("Conferência do cliente");
    await anonymous
      .getByRole("button", { name: "Confirmar aceite", exact: true })
      .click();
    await expect(anonymous.locator("form").getByRole("alert")).toContainText(
      "Não foi possível registrar o aceite",
    );
    await expect(anonymous.getByLabel("Seu nome", { exact: true })).toHaveValue(
      "   ",
    );
    await expect(
      anonymous.getByLabel("Referência (opcional)", { exact: true }),
    ).toHaveValue("Conferência do cliente");
    await expect(
      anonymous.locator('input[name="clientOperationId"]'),
    ).toHaveValue(acceptanceOperation);
    await anonymous
      .getByLabel("Seu nome", { exact: true })
      .fill("Cliente público E2E");
    await anonymous
      .getByRole("button", { name: "Confirmar aceite", exact: true })
      .click();
    await expect(
      anonymous.getByRole("heading", {
        name: "Aceite registrado",
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    await anonymous.reload();
    await expect(
      anonymous.getByRole("heading", {
        name: "Aceite registrado",
        exact: true,
      }),
    ).toBeVisible();
    await anonymous.goto(acceptPath);
    await expect(
      anonymous.getByRole("heading", { name: "404", exact: true }),
    ).toBeVisible();
    expect((await anonymous.request.get(acceptPath + "/pdf")).status()).toBe(
      404,
    );
    expect(
      runTestSql(
        `SELECT count(*) FROM app.quote_acceptances WHERE quote_id='${quoteId}' AND channel='PUBLIC_LINK'`,
      ),
    ).toBe("1");
  } finally {
    await context.close();
  }
});
