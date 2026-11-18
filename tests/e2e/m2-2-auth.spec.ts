import { expect, test } from "@playwright/test";

const password = "JabotiOS-test-2026";
const serverActionTimeout = 15_000;

async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/organizations/u, {
    timeout: serverActionTimeout,
  });
  const authCookies = (await page.context().cookies()).filter((cookie) =>
    /^sb-.+-auth-token(?:\.\d+)?$/u.test(cookie.name),
  );
  expect(authCookies.length).toBeGreaterThan(0);
  for (const cookie of authCookies) {
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.secure).toBe(
      Boolean(process.env.CI) || process.env.JABOTIOS_E2E_PRODUCTION === "1",
    );
    expect(cookie.sameSite).toBe("Lax");
  }
  expect(await page.evaluate(() => document.cookie)).not.toMatch(
    /sb-[^=;]+-auth-token/u,
  );
}

test("shows the zero-organization state", async ({ page }) => {
  await login(page, "zero@example.test");
  await expect(
    page.getByRole("heading", { name: "Nenhuma organization disponível" }),
  ).toBeVisible();
});

test("selects one organization and exposes owner settings", async ({
  page,
}) => {
  await login(page, "one@example.test");
  await page.getByRole("button", { name: /Equipe Única/u }).click();
  await expect(page).toHaveURL(/\/o\/equipe-unica$/u, {
    timeout: serverActionTimeout,
  });
  await expect(
    page.getByRole("heading", {
      name: "Visão da operação",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Configurações" }).click();
  await expect(page.getByText("America/Sao_Paulo")).toBeVisible();
});

test("lists and switches between multiple organizations", async ({ page }) => {
  await login(page, "multi@example.test");
  await expect(
    page.getByRole("button", { name: /Equipe Alfa/u }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Equipe Beta/u }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Equipe Alfa/u }).click();
  await expect(page).toHaveURL(/\/o\/equipe-alfa$/u, {
    timeout: serverActionTimeout,
  });
  await page.getByRole("link", { name: "EQ Equipe Alfa Proprietário" }).click();
  await expect(page).toHaveURL(/\/organizations$/u);
  await page.getByRole("button", { name: /Equipe Beta/u }).click();
  await expect(page).toHaveURL(/\/o\/equipe-beta$/u, {
    timeout: serverActionTimeout,
  });
  await page.goto("/o/equipe-beta/settings");
  await expect(page).toHaveURL(/\/o\/equipe-beta\?error=owner_required/u);
});

test("fails closed for a suspended membership", async ({ page }) => {
  await login(page, "suspended@example.test");
  await expect(
    page.getByRole("heading", { name: "Nenhuma organization disponível" }),
  ).toBeVisible();
  await page.goto("/o/equipe-suspensa");
  await expect(page).toHaveURL(/\/organizations\?error=membership_required/u);
});

test("rejects a slug belonging to another tenant", async ({ page }) => {
  await login(page, "one@example.test");
  await page.getByRole("button", { name: /Equipe Única/u }).click();
  await page.goto("/o/equipe-alfa");
  await expect(page).toHaveURL(/\/organizations\?error=membership_required/u);
  await expect(page.getByText("Equipe Alfa")).toHaveCount(0);
});

test("cleans namespaced browser data on logout", async ({ page }) => {
  await login(page, "one@example.test");
  await page.getByRole("button", { name: /Equipe Única/u }).click();
  await page.evaluate(() => {
    localStorage.setItem("jabotios:data:draft", "secret");
    sessionStorage.setItem("jabotios:data:queue", "secret");
  });
  await page.getByRole("button", { name: "Sair" }).click();
  await expect(page).toHaveURL(/\/login\?logged_out=1/u);
  await expect
    .poll(() =>
      page.evaluate(() => ({
        local: localStorage.getItem("jabotios:data:draft"),
        session: sessionStorage.getItem("jabotios:data:queue"),
      })),
    )
    .toEqual({ local: null, session: null });
  expect(
    (await page.context().cookies()).filter((cookie) =>
      /^sb-.+-auth-token(?:\.\d+)?$/u.test(cookie.name),
    ),
  ).toHaveLength(0);
  await page.goto("/organizations");
  await expect(page).toHaveURL(/\/login/u);
});

test("malformed own session recovers through login without clearing another project's cookie", async ({
  page,
}) => {
  await login(page, "one@example.test");
  const context = page.context();
  const own = (await context.cookies()).filter((cookie) =>
    /^sb-.+-auth-token(?:\.\d+)?$/u.test(cookie.name),
  );
  const first = own[0];
  if (!first) throw Error("AUTH_COOKIE_FIXTURE_MISSING");
  const key = first.name.replace(/\.\d+$/u, "");
  for (const cookie of own) await context.clearCookies({ name: cookie.name });
  await context.addCookies([
    {
      ...first,
      name: key,
      value: `base64-${Buffer.from(JSON.stringify({ access_token: 123, refresh_token: "synthetic-invalid-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}`,
    },
    {
      ...first,
      name: "sb-unrelated-project-auth-token",
      value: "synthetic-other-project",
    },
  ]);
  await page.goto("/organizations");
  await expect(page).toHaveURL(/\/login/u);
  expect((await context.cookies()).some((cookie) => cookie.name === key)).toBe(
    false,
  );
  await login(page, "one@example.test");
  expect(
    (await context.cookies()).find(
      (cookie) => cookie.name === "sb-unrelated-project-auth-token",
    )?.value,
  ).toBe("synthetic-other-project");
});

test("never redirects an auth callback to an external origin", async ({
  request,
  baseURL,
}) => {
  const response = await request.get(
    "/auth/callback?code=invalid&next=https://evil.example/steal",
    { maxRedirects: 0 },
  );
  expect(response.status()).toBeGreaterThanOrEqual(300);
  expect(response.status()).toBeLessThan(400);
  const location = response.headers().location;
  expect(location).toBeTruthy();
  const destination = new URL(location ?? "http://invalid");
  if (!baseURL) throw Error("E2E_BASE_URL_MISSING");
  const configured = new URL(baseURL);
  expect(destination.port).toBe(configured.port);
  expect(destination.protocol).toBe(configured.protocol);
  expect(["localhost", "127.0.0.1"]).toContain(destination.hostname);
  expect(destination.hostname).not.toBe("evil.example");
});
