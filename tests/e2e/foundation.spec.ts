import { expect, test } from "@playwright/test";

test("renders the M0 application shell", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "jabotiOS" })).toBeVisible();
  await expect(page.getByText("Milestone M0")).toBeVisible();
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
