import { expect, test } from "@playwright/test";

test("renders the public application entry", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      name: "Seu trabalho tem valor. Dê a ele um lugar.",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Entrar", exact: true }),
  ).toBeVisible();
});

test("serves the minimal PWA manifest", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);

  await expect(response.json()).resolves.toMatchObject({
    display: "standalone",
    name: "jabotiOS",
    start_url: "/",
  });
});
