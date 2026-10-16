import { expect, test } from "@playwright/test";
test("internal outbox route returns 401 with no cache or session redirect", async ({
  request,
}) => {
  const response = await request.get("/api/internal/outbox", {
    headers: { authorization: "Bearer invalid" },
  });
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(response.headers()["location"]).toBeUndefined();
  expect(await response.json()).toEqual({ error: "UNAUTHORIZED" });
});
