import { mkdirSync } from "node:fs";
import { expect, test, type Page, type Locator } from "@playwright/test";
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("multi@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
}
function disclosure(page: Page, title: string) {
  return page.locator("details").filter({
    has: page
      .locator("summary")
      .filter({ hasText: new RegExp(`^${title}$`, "u") }),
  });
}
async function point(
  op: Locator,
  item: string,
  kind: string,
  quantity: string,
) {
  const group = op.getByRole("group", {
      name: `Quantidades de ${item}`,
      exact: true,
    }),
    before = await group.textContent();
  await op.getByLabel("Item do apontamento", { exact: true }).selectOption({
    label: item === "Camisetas" ? "Camisetas · UN" : "Tecido · M",
  });
  await op
    .getByLabel("Tipo de apontamento", { exact: true })
    .selectOption(kind);
  await op
    .getByLabel("Quantidade do apontamento", { exact: true })
    .fill(quantity);
  await op
    .getByRole("button", { name: "Registrar apontamento", exact: true })
    .click();
  await expect(group).not.toHaveText(before ?? "");
}
function quantity(card: Locator, label: string, value: string, unit = "UN") {
  return card.getByRole("link", {
    name: `Ver composição: ${label} · ${value} ${unit}`,
    exact: true,
  });
}
test("EXP Textile manager resolves prerequisites, explains two units and preserves a correction through a real concurrent change", async ({
  page,
}) => {
  test.setTimeout(360000);
  page.setDefaultTimeout(20000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const base = "/o/equipe-beta",
    name = `Cliente têxtil EXP ${Date.now()}`,
    description = `Uniformes e tecido ${Date.now()}`;
  await login(page);
  await page.goto(`${base}/customers`);
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(name);
  await page.getByLabel("Tipo *", { exact: true }).selectOption("PERSON");
  await page
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  await page.goto(`${base}/intake`);
  await page.getByRole("button", { name: "Nova demanda", exact: true }).click();
  await page
    .getByLabel("Descrição da demanda *", { exact: true })
    .fill(description);
  await page
    .getByLabel("Cliente associado (opcional)")
    .selectOption({ label: `${name} (PERSON)` });
  await page
    .getByRole("button", { name: "Registrar demanda", exact: true })
    .click();
  const demand = page
    .locator("article.entity-card")
    .filter({ has: page.locator("strong").filter({ hasText: description }) });
  await expect(demand).toBeVisible();
  const requestId = await demand
    .locator('input[name="requestId"]')
    .first()
    .inputValue();
  await page.goto(`${base}/intake?request=${requestId}`);
  await demand
    .getByRole("button", { name: "Qualificar demanda", exact: true })
    .click();
  const conversion = disclosure(page, "Criar produção têxtil da demanda");
  await conversion.locator("summary").click();
  await conversion
    .getByLabel("Título da produção", { exact: true })
    .fill(description);
  await conversion
    .getByLabel("Prazo da produção", { exact: true })
    .fill("2026-11-01");
  await conversion
    .getByLabel("Descrição do item", { exact: true })
    .fill("Camisetas");
  await conversion
    .getByLabel("Quantidade planejada", { exact: true })
    .fill("100");
  await conversion
    .getByLabel("Etapas em sequência, uma por linha")
    .fill("Corte\nCostura");
  await conversion
    .getByRole("button", { name: "Criar ordem da demanda", exact: true })
    .click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}\?/u);
  const path = new URL(page.url()).pathname;
  await expect(
    page
      .getByRole("region", { name: "Contexto deste trabalho" })
      .getByRole("link", { name: "Abrir orçamento", exact: true }),
  ).toHaveCount(0);
  const add = disclosure(page, "Adicionar item");
  await add.locator("summary").click();
  await add.getByLabel("Descrição do item", { exact: true }).fill("Tecido");
  await add.getByLabel("Unidade", { exact: true }).fill("M");
  await add
    .getByLabel("Casas decimais da quantidade", { exact: true })
    .fill("3");
  await add.getByLabel("Quantidade planejada", { exact: true }).fill("2.500");
  await add
    .getByRole("button", { name: "Adicionar item", exact: true })
    .click();
  await expect(
    page.getByRole("article", {
      name: "Quantidades e entregas de Tecido",
      exact: true,
    }),
  ).toBeVisible();
  const first = page.getByRole("article", {
      name: "Etapa 1: Corte",
      exact: true,
    }),
    last = page.getByRole("article", { name: "Etapa 2: Costura", exact: true });
  for (const op of [first, last]) {
    await op.getByText("Atribuir responsável", { exact: true }).click();
    await op
      .getByLabel("Responsável interno", { exact: true })
      .selectOption({ label: "Multi Manager" });
    await op
      .getByRole("button", { name: "Salvar responsável", exact: true })
      .click();
    await expect(
      op.getByText("Responsável: Multi Manager", { exact: true }),
    ).toBeVisible();
  }
  await page
    .getByRole("button", { name: "Liberar ordem", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Iniciar produção", exact: true })
    .click();
  await expect(
    last.getByRole("button", { name: "Iniciar etapa", exact: true }),
  ).toBeDisabled();
  await expect(
    last.getByText("As etapas anteriores precisam estar encerradas.", {
      exact: true,
    }),
  ).toBeVisible();
  await first
    .getByRole("button", { name: "Iniciar etapa", exact: true })
    .click();
  await point(first, "Camisetas", "GOOD", "100");
  await point(first, "Tecido", "GOOD", "2.500");
  await first
    .getByRole("button", { name: "Concluir etapa", exact: true })
    .click();
  await expect(
    last.getByRole("button", { name: "Iniciar etapa", exact: true }),
  ).toBeEnabled();
  await last
    .getByRole("button", { name: "Iniciar etapa", exact: true })
    .click();
  await point(last, "Camisetas", "GOOD", "85");
  await point(last, "Camisetas", "REWORK_OPEN", "10");
  await point(last, "Camisetas", "REWORK_PASS", "20");
  await point(last, "Camisetas", "REWORK_RESOLVE", "6");
  const local = last.getByRole("group", {
    name: "Quantidades de Camisetas",
    exact: true,
  });
  await expect(quantity(local, "Retrabalho pendente", "4")).toBeVisible();
  await expect(quantity(local, "Ainda sem classificação", "5")).toBeVisible();
  await last
    .getByRole("button", { name: "Concluir etapa", exact: true })
    .click();
  await expect(last.getByRole("alert")).toContainText(
    "Classifique a entrada de todos os itens e resolva o retrabalho pendente antes de concluir.",
  );
  await point(last, "Camisetas", "LOSS", "5");
  await point(last, "Camisetas", "REWORK_RESOLVE", "4");
  await point(last, "Tecido", "GOOD", "2.500");
  await last
    .getByRole("button", { name: "Concluir etapa", exact: true })
    .click();
  await expect(last.getByText("Concluída", { exact: true })).toBeVisible();
  const shirts = page.getByRole("article", {
      name: "Quantidades e entregas de Camisetas",
      exact: true,
    }),
    fabric = page.getByRole("article", {
      name: "Quantidades e entregas de Tecido",
      exact: true,
    });
  const loss = shirts.locator("details").filter({
    has: page
      .locator("summary")
      .filter({ hasText: /^Registrar perda final$/u }),
  });
  await loss.locator("summary").click();
  await loss
    .getByLabel("Quantidade perdida após produção", { exact: true })
    .fill("2");
  await loss
    .getByLabel("Redução de escopo acordada, se houver", { exact: true })
    .fill("7");
  await loss
    .getByLabel("Motivo e acordo", { exact: true })
    .fill("Cliente concordou com 93 camisetas após conferência da perda.");
  await loss
    .getByRole("button", { name: "Registrar perda final", exact: true })
    .click();
  await expect(quantity(shirts, "Produção final boa", "93")).toBeVisible();
  await expect(quantity(shirts, "Combinado atual", "93")).toBeVisible();
  await shirts.getByLabel("Quantidade entregue", { exact: true }).fill("60");
  await shirts
    .getByRole("button", {
      name: "Registrar entrega parcial ou total",
      exact: true,
    })
    .click();
  await expect(quantity(shirts, "Produção final boa", "93")).toBeVisible();
  await expect(
    quantity(shirts, "Disponível para entregar", "33"),
  ).toBeVisible();
  await expect(
    quantity(shirts, "Ainda a entregar do combinado", "33"),
  ).toBeVisible();
  await expect(
    quantity(fabric, "Produção final boa", "2,5", "M"),
  ).toBeVisible();
  await loss.locator("summary").click();
  await quantity(shirts, "Combinado atual", "93").focus();
  await page.keyboard.press("Tab");
  await expect(quantity(shirts, "Produção final boa", "93")).toBeFocused();
  const dir = "docs/implementation/evidence/EXP/screenshots";
  mkdirSync(dir, { recursive: true });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await shirts.screenshot({ path: `${dir}/textile-quantities-${width}.png` });
  }
  await quantity(shirts, "Disponível para entregar", "33").click();
  const composition = page.getByRole("region", {
    name: "Composição das quantidades",
    exact: true,
  });
  await expect(composition).toContainText(
    "produção final boa 93 UN − entregue 60 UN = 33 UN",
  );
  await expect(composition).toContainText(
    "boa da última etapa 95 UN − perdas finais 2 UN = 93 UN",
  );
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await composition
      .locator(".quantity-equations")
      .screenshot({ path: `${dir}/textile-composition-${width}.png` });
  }
  const delivery = composition.locator(".quantity-facts > li").filter({
    has: page.locator("strong").filter({ hasText: /^Entrega · 60 UN$/u }),
  });
  await delivery
    .getByRole("link", { name: "Abrir registro e correções", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Revisar correção deste registro", exact: true })
    .click();
  const corrections = disclosure(page, "Corrigir erros de registro");
  await corrections.locator("summary").click();
  await corrections
    .locator("li")
    .filter({ hasText: /^Entrega · 60 UN/u })
    .getByRole("button", { name: "Adicionar à correção", exact: true })
    .click();
  const form = corrections.getByRole("form", {
    name: "Correção dos registros",
    exact: true,
  });
  await form.getByLabel("Quantidade a compensar", { exact: true }).fill("10");
  await form
    .getByLabel("Motivo da correção", { exact: true })
    .fill("Conferência do registro original, sem devolução física.");
  await form
    .getByLabel("Evidência do erro de registro de entrega, se aplicável")
    .fill("Comprovante conferido com o cliente.");
  const key = await form
    .locator('input[name="clientOperationId"]')
    .inputValue();
  const other = await page.context().newPage();
  try {
    await other.goto(path);
    const otherShirts = other.getByRole("article", {
      name: "Quantidades e entregas de Camisetas",
      exact: true,
    });
    await otherShirts
      .getByLabel("Quantidade entregue", { exact: true })
      .fill("1");
    await otherShirts
      .getByRole("button", {
        name: "Registrar entrega parcial ou total",
        exact: true,
      })
      .click();
    await expect(quantity(otherShirts, "Já entregue", "61")).toBeVisible();
  } finally {
    await other.close();
  }
  await form
    .getByRole("button", {
      name: "Aplicar correções selecionadas",
      exact: true,
    })
    .click();
  await expect(corrections.getByRole("alert")).toContainText("A ordem mudou.");
  await expect(
    form.getByLabel("Quantidade a compensar", { exact: true }),
  ).toHaveValue("10");
  await expect(
    form.getByLabel("Motivo da correção", { exact: true }),
  ).toHaveValue("Conferência do registro original, sem devolução física.");
  await expect(form.locator('input[name="clientOperationId"]')).toHaveValue(
    key,
  );
  await corrections
    .getByRole("button", { name: "Revisar fatos atualizados", exact: true })
    .click();
  await corrections
    .getByRole("button", {
      name: "Usar dados revisados nesta correção",
      exact: true,
    })
    .click();
  await expect(form.locator('input[name="clientOperationId"]')).not.toHaveValue(
    key,
  );
  await expect(
    form.getByLabel("Quantidade a compensar", { exact: true }),
  ).toHaveValue("10");
  await form
    .getByRole("button", {
      name: "Aplicar correções selecionadas",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("Correção registrada. Os originais foram preservados.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(quantity(shirts, "Já entregue", "51")).toBeVisible();
  await expect(
    quantity(shirts, "Disponível para entregar", "42"),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Marcar pronta para entrega", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Registrar o restante da entrega",
      exact: true,
    }),
  ).toBeVisible();
  await shirts.getByLabel("Quantidade entregue", { exact: true }).fill("42");
  await shirts
    .getByRole("button", {
      name: "Registrar entrega parcial ou total",
      exact: true,
    })
    .click();
  await expect(quantity(shirts, "Já entregue", "93")).toBeVisible();
  await fabric.getByLabel("Quantidade entregue", { exact: true }).fill("2.500");
  await fabric
    .getByRole("button", {
      name: "Registrar entrega parcial ou total",
      exact: true,
    })
    .click();
  await expect(quantity(fabric, "Já entregue", "2,5", "M")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Encerrar a entrega", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Concluir entrega da ordem", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Entrega encerrada", exact: true }),
  ).toBeVisible();
  await expect(
    quantity(shirts, "Produção boa ainda não entregue", "0"),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Contexto deste trabalho" }),
  ).toContainText("Nenhuma obrigação emitida para este compromisso.");
  await page
    .getByRole("link", { name: "Voltar às demandas", exact: true })
    .click();
  await expect(page.locator(`#request-${requestId}`)).toContainText(
    "Convertida",
  );
  await expect(
    page.getByRole("link", { name: "Abrir ordem da demanda", exact: true }),
  ).toBeVisible();
});
