import { readFile, writeFile, mkdir } from "node:fs/promises";
import { runSql } from "../../../../scripts/db/docker-postgres.mjs";
const names = [
  "organizations",
  "memberships",
  "retention_policies",
  "audit_events",
  "command_receipts",
  "invitations",
  "customers",
  "contacts",
  "service_locations",
  "service_requests",
  "catalog_items",
  "outbox_messages",
  "quote_series",
  "quotes",
  "quote_items",
  "quote_acceptances",
  "public_capabilities",
  "stored_objects",
  "quote_attachments",
];
const digest = {};
for (const name of names)
  digest[name] = runSql(
    "SELECT count(*)||':'||md5(coalesce(jsonb_agg(t ORDER BY id)::text,'[]')) FROM app." +
      name +
      " t",
  );
const path = "test-results/m5-4-upgrade-digest.json";
if (process.argv[2] === "capture") {
  if (
    Number(
      runSql(
        "SELECT count(*) FROM app.quote_acceptances WHERE channel='MANUAL'",
      ),
    ) < 1 ||
    Number(
      runSql(
        "SELECT count(*) FROM app.stored_objects WHERE status='READY' AND intended_use='QUOTE_PDF'",
      ),
    ) < 1
  )
    throw Error("POPULATED_M5_3_HISTORY_MISSING");
  await mkdir("test-results", { recursive: true });
  await writeFile(path, JSON.stringify(digest));
  console.log(
    "M5_4_HISTORY_CAPTURE=PASS tables=19 manual_acceptance_and_issued_pdf",
  );
} else if (process.argv[2] === "verify") {
  if (JSON.stringify(digest) !== (await readFile(path, "utf8")))
    throw Error("UPGRADE_HISTORY_CHANGED");
  console.log(
    "M5_4_UPGRADE_PRESERVATION=PASS tables=19 all_rows_all_columns_unchanged",
  );
} else throw Error("EXPECTED_CAPTURE_OR_VERIFY");
