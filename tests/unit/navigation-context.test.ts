import { expect, test } from "vitest";
import { recordReturnPath, recordLink } from "../../src/app/navigation-context";
const base = "/o/minha-equipe",
  id = "00000000-0000-4000-8000-000000000001";
test("EXP return navigation preserves a known same-organization filter and rejects arbitrary or sensitive destinations", () => {
  const from = `${base}/attention?type=field&cursor=abc`;
  const url = new URL(
    recordLink(`${base}/jobs/${id}#readiness`, from, base),
    "https://app.invalid",
  );
  expect(url.searchParams.get("returnTo")).toBe(from);
  expect(url.hash).toBe("#readiness");
  for (const invalid of [
    "https://evil.invalid",
    "//evil.invalid",
    "/o/other/jobs",
    `${base}/../other/jobs`,
    `${base}/files/${id}`,
    `${base}/customers?token=secret`,
    `${base}/jobs?status=x&status=y`,
    `${base}/jobs#bad%20hash`,
    `/o/minha-equipe-extra/jobs`,
  ])
    expect(recordReturnPath(invalid, base)).toBeNull();
  expect(
    recordReturnPath(`${base}/jobs?status=READY&error=STALE_VERSION`, base),
  ).toBe(`${base}/jobs?status=READY`);
  expect(
    recordLink(`${base}/intake?request=${id}&result=recorded`, from, base),
  ).toContain("result=recorded");
});
