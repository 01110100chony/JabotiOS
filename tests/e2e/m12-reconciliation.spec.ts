import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { runTestSql } from "../support/postgres";

async function login(page: Page, email = "one@example.test") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("JabotiOS-test-2026");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/organizations/u);
}

function seedReview(slug: "equipe-unica" | "equipe-beta") {
  const organizationId = runTestSql(
    `SELECT id FROM app.organizations WHERE slug='${slug}'`,
  );
  if (!/^[0-9a-f-]{36}$/u.test(organizationId))
    throw Error("FIXTURE_ORGANIZATION_MISSING");
  let accountId = runTestSql(
    `SELECT id FROM app.integration_accounts WHERE organization_id='${organizationId}' AND status='ACTIVE'`,
  );
  if (!accountId) {
    accountId = randomUUID();
    runTestSql(
      `INSERT INTO app.integration_accounts(id,organization_id,provenance_source,correlation_id,client_operation_id,environment,provider_key,external_account_id,status,secret_locator,connected_at) VALUES('${accountId}','${organizationId}','USER_ENTRY','${randomUUID()}','${randomUUID()}','TEST','synthetic-review','${randomUUID()}','ACTIVE','m12-private-locator-${accountId}',clock_timestamp())`,
    );
  }
  if (!/^[0-9a-f-]{36}$/u.test(accountId))
    throw Error("FIXTURE_ACCOUNT_MISSING");
  const caseId = randomUUID();
  const inboxId = randomUUID();
  const rawMarker = `m12-private-payload-${inboxId}`;
  runTestSql(`INSERT INTO app.reconciliation_cases(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,external_resource_id,status,reason_code,evidence_summary) VALUES('${caseId}','${organizationId}','PROVIDER','${randomUUID()}','${randomUUID()}','${accountId}','review-${caseId}','PENDING','PAYMENT_IDENTITY_UNRESOLVED','Comprovante sintético aguardando revisão');
    INSERT INTO app.webhook_inbox(id,organization_id,provenance_source,correlation_id,client_operation_id,integration_account_id,external_event_key,event_type,raw_payload,payload_sha256,minimal_evidence,status,attempts,retry_limit,last_error_code,raw_purge_after) VALUES('${inboxId}','${organizationId}','PROVIDER','${randomUUID()}','${randomUUID()}','${accountId}','review-${inboxId}','CONFIRMATION','{"private":"${rawMarker}"}',decode(repeat('ab',32),'hex'),'{"fixture":true}','TERMINAL',8,8,'EVIDENCE_REQUIRES_REVIEW',clock_timestamp()+interval '30 days')`);
  return { organizationId, accountId, caseId, inboxId, rawMarker };
}

test("M12 mobile reconciliation preserves failed forms, records rejection and limits replay to OWNER", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 390, height: 844 });
  const f = seedReview("equipe-unica");
  await login(page);
  await page.goto("/o/equipe-unica/reconciliation");
  await expect(
    page.getByRole("heading", {
      name: "Conciliação de recebimentos",
      exact: true,
    }),
  ).toBeVisible();
  const review = page.getByTestId(`reconciliation-case-${f.caseId}`);
  await review.getByText("Rejeitar evidência", { exact: true }).click();
  const form = review.getByRole("form", {
    name: "Rejeitar evidência",
    exact: true,
  });
  await form
    .getByLabel("Referência da evidência", { exact: true })
    .fill("comprovante-inválido-m12");
  await form
    .getByLabel("Motivo da rejeição", { exact: true })
    .fill("O comprovante não identifica uma transferência confirmada.");
  const operationId = await form
    .locator('input[name="clientOperationId"]')
    .inputValue();
  await form.evaluate((element) => {
    const extra = document.createElement("input");
    extra.name = "organizationId";
    extra.type = "hidden";
    extra.value = "untrusted-tenant";
    element.append(extra);
  });
  await form
    .getByRole("button", { name: "Confirmar rejeição", exact: true })
    .click();
  await expect(form.getByRole("alert")).toHaveText(
    "Os dados enviados não correspondem a esta ação.",
  );
  await expect(
    form.getByLabel("Referência da evidência", { exact: true }),
  ).toHaveValue("comprovante-inválido-m12");
  await expect(form.locator('input[name="clientOperationId"]')).toHaveValue(
    operationId,
  );
  expect(
    runTestSql(
      `SELECT status FROM app.reconciliation_cases WHERE id='${f.caseId}'`,
    ),
  ).toBe("PENDING");
  await form
    .locator('input[name="organizationId"]')
    .evaluate((element) => element.remove());
  await form
    .getByRole("button", { name: "Confirmar rejeição", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({
      hasText:
        /^Evidência rejeitada\. O motivo foi registrado no histórico\.$/u,
    }),
  ).toBeVisible();
  await expect(
    page.getByTestId(`reconciliation-history-${f.caseId}`),
  ).toContainText("Evidência rejeitada");
  expect(
    runTestSql(
      `SELECT status FROM app.reconciliation_cases WHERE id='${f.caseId}'`,
    ),
  ).toBe("REJECTED");
  expect(
    runTestSql(
      `SELECT count(*) FROM app.audit_events WHERE client_operation_id='${operationId}' AND source='INVALID_EVIDENCE_REJECTED'`,
    ),
  ).toBe("1");
  const event = page.getByTestId(`inbox-event-${f.inboxId}`);
  await event.getByText("Reprocessar evento", { exact: true }).click();
  await event
    .getByLabel("Motivo do reprocessamento", { exact: true })
    .fill("Evidência revisada pelo responsável.");
  await event
    .getByRole("button", { name: "Solicitar reprocessamento", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({
      hasText: /^Nova tentativa de processamento solicitada\.$/u,
    }),
  ).toBeVisible();
  expect(
    runTestSql(`SELECT status FROM app.webhook_inbox WHERE id='${f.inboxId}'`),
  ).toBe("READY");
  expect(await page.content()).not.toContain(f.rawMarker);
  expect(await page.content()).not.toContain(
    `m12-private-locator-${f.accountId}`,
  );
  mkdirSync("docs/implementation/evidence/M12/screenshots", {
    recursive: true,
  });
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `docs/implementation/evidence/M12/screenshots/reconciliation-${width}.png`,
      fullPage: true,
    });
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const workerContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const managerContext = await browser.newContext();
  try {
    const worker = await workerContext.newPage();
    await login(worker, "worker@example.test");
    await worker.goto("/o/equipe-unica/reconciliation");
    await expect(worker).toHaveURL(/\/o\/equipe-unica\?error=FORBIDDEN/u);
    await expect(
      worker.getByRole("heading", {
        name: "Conciliação de recebimentos",
        exact: true,
      }),
    ).toHaveCount(0);
    seedReview("equipe-beta");
    const manager = await managerContext.newPage();
    await login(manager, "multi@example.test");
    await manager.goto("/o/equipe-beta/reconciliation");
    await expect(
      manager.getByRole("heading", {
        name: "Conciliação de recebimentos",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      manager.getByText("Rejeitar evidência", { exact: true }),
    ).toBeVisible();
    await expect(
      manager.getByText("Reprocessar evento", { exact: true }),
    ).toHaveCount(0);
  } finally {
    await Promise.all([workerContext.close(), managerContext.close()]);
  }
});
