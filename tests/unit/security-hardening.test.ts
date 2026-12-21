import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { afterEach, expect, test, vi } from "vitest";
import { inspectStoredBytes } from "../../src/server/files/file-inspection";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("an idle application database failure is handled without disclosing connection details", async () => {
  vi.resetModules();
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://synthetic:synthetic@127.0.0.1:1/test",
  );
  const { getApplicationPool } = await import("../../src/server/db/pool");
  const pool = getApplicationPool();
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(() =>
      pool.emit("error", new Error("synthetic password=must-not-be-logged")),
    ).not.toThrow();
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "application.database.idle_connection_failed",
    );
    expect(pool.totalCount).toBe(0);
  } finally {
    await pool.end();
  }
});

test("database acquisition failure keeps the error and reports safe pool pressure metrics", async () => {
  vi.stubEnv("NODE_ENV", "development");
  const { Pool } = await import("pg");
  const { withTransactionContext } =
    await import("../../src/server/db/transaction-context");
  const pool = new Pool({
    connectionString:
      "postgresql://synthetic:synthetic-secret@127.0.0.1:1/test",
    max: 1,
    connectionTimeoutMillis: 100,
  });
  const logged = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    await expect(
      withTransactionContext(
        pool,
        {
          mode: "USER",
          organizationId: "00000000-0000-4000-8000-000000000001",
          userId: "00000000-0000-4000-8000-000000000002",
          commandName: "ReadSyntheticJob",
        },
        async () => "should-not-run",
      ),
    ).rejects.toThrow();
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "database.transaction",
      expect.objectContaining({
        mode: "USER",
        commandName: "ReadSyntheticJob",
        outcome: "acquire_failed",
        totalCount: 0,
        idleCount: 0,
        waitingCount: 0,
      }),
    );
    const output = JSON.stringify(logged.mock.calls);
    expect(output).not.toContain("synthetic-secret");
    expect(output).not.toContain("00000000-0000-4000-8000-000000000001");
    expect(output).not.toContain("00000000-0000-4000-8000-000000000002");
  } finally {
    await pool.end();
  }
});

test("login key saturation fails closed without evicting active limits and expires old keys", async () => {
  vi.resetModules();
  const { consumeLoginAttempt } =
    await import("../../src/server/auth/rate-limit");
  for (let index = 0; index < 10_000; index++) {
    expect(
      consumeLoginAttempt(`127.0.0.1:person${index}@example.test`, 1000),
    ).toBe(true);
  }
  expect(consumeLoginAttempt("127.0.0.1:another@example.test", 1000)).toBe(
    false,
  );
  for (let index = 1; index < 10; index++)
    expect(consumeLoginAttempt("127.0.0.1:person0@example.test", 1000)).toBe(
      true,
    );
  expect(consumeLoginAttempt("127.0.0.1:person0@example.test", 1000)).toBe(
    false,
  );
  expect(consumeLoginAttempt("127.0.0.1:another@example.test", 301001)).toBe(
    true,
  );
  expect(consumeLoginAttempt("127.0.0.1:person0@example.test", 301001)).toBe(
    true,
  );
});

test.each(["names", "annotation", "launch", "indirect-launch"] as const)(
  "external PDF rejects nested direct %s active content",
  async (kind) => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([100, 100]);
    if (kind === "names") {
      pdf.catalog.set(
        PDFName.of("Names"),
        pdf.context.obj({
          JavaScript: {
            Names: [
              PDFString.of("action"),
              {
                S: PDFName.of("JavaScript"),
                JS: PDFString.of("app.alert('synthetic')"),
              },
            ],
          },
        }),
      );
    } else {
      page.node.set(
        PDFName.of("Annots"),
        pdf.context.obj([
          {
            Type: PDFName.of("Annot"),
            Subtype: PDFName.of("Link"),
            Rect: [0, 0, 10, 10],
            A:
              kind === "launch" || kind === "indirect-launch"
                ? {
                    S:
                      kind === "indirect-launch"
                        ? pdf.context.register(PDFName.of("Launch"))
                        : PDFName.of("Launch"),
                    F: PDFString.of("synthetic.txt"),
                  }
                : {
                    S: PDFName.of("JavaScript"),
                    JS: PDFString.of("app.alert('synthetic')"),
                  },
          },
        ]),
      );
    }
    const bytes = Buffer.from(await pdf.save({ useObjectStreams: false }));
    await expect(inspectStoredBytes(bytes, "application/pdf")).rejects.toThrow(
      "INVALID_FILE_CONTENT",
    );
  },
);

test("ordinary nested direct PDF dictionaries preserve the exact uploaded bytes", async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([100, 100]);
  page.node.set(
    PDFName.of("Annots"),
    pdf.context.obj([
      {
        Type: PDFName.of("Annot"),
        Subtype: PDFName.of("Link"),
        Rect: [0, 0, 10, 10],
        A: { S: PDFName.of("GoTo"), D: [page.ref, PDFName.of("Fit")] },
      },
    ]),
  );
  const bytes = Buffer.from(await pdf.save({ useObjectStreams: false }));
  await expect(
    inspectStoredBytes(bytes, "application/pdf"),
  ).resolves.toMatchObject({
    detectedMime: "application/pdf",
    actualBytes: BigInt(bytes.length),
  });
});
