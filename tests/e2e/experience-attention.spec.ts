import { mkdirSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { runTestSql } from "../support/postgres";
async function login(page: Page, email = "one@example.test") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
}
test("EXP home identifies a due occurrence, preserves its origin, resolves it and refreshes the queue with role-safe reflow", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  await login(page);
  await page.goto("/o/equipe-unica");
  await expect(
    page.getByRole("heading", {
      name: "Ainda não há registros de trabalho no seu acesso.",
    }),
  ).toBeVisible();
  const marker = `Contexto EXP ${Date.now()}`;
  await page.goto("/o/equipe-unica/customers");
  await page.getByRole("button", { name: "Novo cliente", exact: true }).click();
  await page.getByLabel(/Nome \/ Razão Social/u).fill(marker);
  await page
    .getByRole("button", { name: "Cadastrar cliente", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: marker, exact: true }),
  ).toBeVisible();
  const today = runTestSql(
    "SELECT (transaction_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date::text",
  );
  await page.goto("/o/equipe-unica/recurrence");
  await page
    .getByRole("button", { name: "Nova recorrência", exact: true })
    .click();
  const form = page.getByRole("form", {
    name: "Nova recorrência",
    exact: true,
  });
  await form
    .getByRole("combobox", { name: "Cliente", exact: true })
    .selectOption({ label: marker });
  await form.getByLabel("Descrição", { exact: true }).fill(`Revisão ${marker}`);
  await form.getByLabel("Data âncora", { exact: true }).fill(today);
  await form.getByLabel("Vigência a partir de", { exact: true }).fill(today);
  await form
    .getByRole("button", { name: "Novo planejamento", exact: true })
    .click();
  await expect(
    page.getByText("Operação registrada.", { exact: true }),
  ).toBeVisible();
  await page.goto("/o/equipe-unica/recurrence");
  const ruleHeading = page.getByRole("heading", {
    name: `Revisão ${marker}`,
    exact: true,
  });
  const rule = page.locator("article").filter({ has: ruleHeading });
  await rule.getByLabel("Gerar até", { exact: true }).fill(today);
  await rule
    .getByRole("button", { name: "Gerar ocorrências", exact: true })
    .click();
  await expect(
    page.locator('[data-testid^="recurrence-occurrence-"]'),
  ).toHaveCount(1);
  await page.goto("/o/equipe-unica");
  const group = page.getByRole("region", {
    name: "Recorrências para tratar",
    exact: true,
  });
  await expect(group.getByText(marker, { exact: true })).toBeVisible();
  await expect(group).toContainText("A data de tratamento chegou");
  const dir = "docs/implementation/evidence/EXP/screenshots";
  mkdirSync(dir, { recursive: true });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(
      page.getByRole("link", { name: "Abrir minha agenda", exact: true }),
    ).toBeVisible();
    await expect(
      group.getByRole("link", { name: /^Tratar ocorrência/u }),
    ).toBeInViewport();
    await page.screenshot({ path: `${dir}/home-${width}.png`, fullPage: true });
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  const open = group.getByRole("link", { name: /^Tratar ocorrência/u });
  await open.focus();
  await expect(open).toBeFocused();
  await open.press("Enter");
  await expect(page).toHaveURL(/recurrence\?occurrence=[0-9a-f-]{36}/u);
  await expect(
    page.getByRole("heading", { name: "Ocorrência selecionada", exact: true }),
  ).toBeVisible();
  const occurrenceId = new URL(page.url()).searchParams.get("occurrence");
  if (!occurrenceId) throw Error("OCCURRENCE_ID_MISSING");
  const occurrence = page.getByTestId(`recurrence-occurrence-${occurrenceId}`);
  await expect(
    occurrence.getByRole("heading", { name: `Revisão ${marker}`, exact: true }),
  ).toBeVisible();
  await occurrence.getByText("Adiar ou dispensar", { exact: true }).click();
  await occurrence
    .getByLabel("Motivo da dispensa", { exact: true })
    .fill("Atendimento já encaminhado em contato com o cliente");
  await occurrence
    .getByRole("button", { name: "Dispensar ocorrência", exact: true })
    .click();
  await expect(occurrence).toContainText("Situação: Dispensada");
  await expect(
    occurrence.getByRole("button", { name: "Criar demanda", exact: true }),
  ).toHaveCount(0);
  await page.goto("/o/equipe-unica");
  await expect(
    page.getByRole("heading", {
      name: "Nenhuma situação nesta fila agora.",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Recorrências para tratar", exact: true }),
  ).toHaveCount(0);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  try {
    const worker = await context.newPage();
    await login(worker, "worker@example.test");
    await worker.goto("/o/equipe-unica");
    await expect(
      worker.getByRole("heading", {
        name: "Meu trabalho para continuar",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      worker.getByRole("link", { name: "Contas a receber", exact: true }),
    ).toHaveCount(0);
    await expect(
      worker.getByRole("link", { name: "Clientes", exact: true }),
    ).toHaveCount(0);
    await worker.goto("/o/equipe-unica/attention?type=acceptance");
    await expect(
      worker.getByRole("heading", {
        name: "Esta lista não está disponível no seu acesso.",
        exact: true,
      }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test("EXP a real query timeout shows loading failure instead of an empty queue and recovers after retry", async ({
  page,
}) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(15000);
  await login(page);
  const providerDir = process.env.JABOTIOS_TEST_SUPABASE_WORKDIR;
  const connectionString = process.env.DATABASE_URL;
  if (!providerDir || !connectionString)
    throw Error("DISPOSABLE_PROVIDER_REQUIRED");
  const project = /^project_id\s*=\s*"(jabotios[-a-z0-9]+)"/mu.exec(
    readFileSync(join(providerDir, "supabase/config.toml"), "utf8"),
  )?.[1];
  const provider = process.env.JABOTIOS_E2E_PROVIDER_CONTAINER;
  if (
    !project ||
    provider !== "supabase_db_" + project ||
    new URL(connectionString).hostname !== "127.0.0.1"
  )
    throw Error("UNEXPECTED_TEST_PROVIDER");
  // Reuse the harness's local administrative socket only for the lock fixture.
  // The application and all authorization assertions retain app_user_runtime.
  const child = spawn(
    "docker",
    [
      "exec",
      "--interactive",
      provider,
      "psql",
      "--no-psqlrc",
      "--set",
      "ON_ERROR_STOP=1",
      "--quiet",
      "--username",
      "supabase_admin",
      "--dbname",
      "postgres",
    ],
    { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
  );
  let output = "",
    errors = "",
    readySeen = false;
  const stopped = new Promise<number | null>((resolve) =>
    child.once("close", (code) => resolve(code)),
  );
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  const ready = new Promise<void>((resolve, reject) => {
    readyTimer = setTimeout(() => reject(Error("LOCK_FIXTURE_TIMEOUT")), 10000);
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
      if (output.includes("EXP_LOCK_READY") && !readySeen) {
        readySeen = true;
        clearTimeout(readyTimer);
        resolve();
      }
    });
    child.stderr.on("data", (chunk) => {
      errors += String(chunk);
    });
    child.once("error", () => reject(Error("LOCK_FIXTURE_UNAVAILABLE")));
    child.once("exit", (code) => {
      if (!readySeen)
        reject(Error("LOCK_FIXTURE_FAILED: " + String(code) + " " + errors));
    });
  });
  child.stdin.on("error", () => {});
  try {
    child.stdin.write(
      "BEGIN; SET LOCAL lock_timeout='3s'; LOCK TABLE app.recurrence_occurrences IN ACCESS EXCLUSIVE MODE;\n\\echo EXP_LOCK_READY\n",
    );
    await ready;
    await page.goto("/o/equipe-unica?failure-check=1");
    await expect(
      page.getByRole("heading", {
        name: "Não foi possível abrir esta área.",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "Nenhuma situação nesta fila agora.",
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", {
        name: "Ainda não há registros de trabalho no seu acesso.",
        exact: true,
      }),
    ).toHaveCount(0);
  } finally {
    clearTimeout(readyTimer);
    child.stdin.end("ROLLBACK;\n");
    const stopTimer = setTimeout(() => child.kill(), 5000);
    const code = await stopped;
    clearTimeout(stopTimer);
    if (code !== 0) throw Error("LOCK_FIXTURE_DID_NOT_FINISH_CLEANLY");
  }
  await page
    .getByRole("button", { name: "Tentar carregar novamente", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Visão da operação", exact: true }),
  ).toBeVisible();
});
