import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const catalogSql = `SELECT jsonb_build_object(
 'tables',(SELECT jsonb_agg(jsonb_build_object('name',c.relname,'owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'forced',c.relforcerowsecurity) ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace='app'::regnamespace AND c.relkind IN ('r','p')),
 'columns',(SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'required',a.attnotnull) ORDER BY c.relname,a.attnum) FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped WHERE c.relnamespace='app'::regnamespace AND c.relkind='r'),
 'constraints',(SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',k.conname,'type',k.contype,'valid',k.convalidated,'deferred',k.condeferrable AND k.condeferred,'definition',pg_get_constraintdef(k.oid),'parent',p.relname,'parentSchema',n.nspname,'columns',ARRAY(SELECT a.attname FROM unnest(k.conkey) WITH ORDINALITY u(num,pos) JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=u.num ORDER BY u.pos),'parentColumns',ARRAY(SELECT a.attname FROM unnest(k.confkey) WITH ORDINALITY u(num,pos) JOIN pg_attribute a ON a.attrelid=p.oid AND a.attnum=u.num ORDER BY u.pos)) ORDER BY c.relname,k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid LEFT JOIN pg_class p ON p.oid=k.confrelid LEFT JOIN pg_namespace n ON n.oid=p.relnamespace WHERE c.relnamespace='app'::regnamespace),
 'indexes',(SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',x.relname,'valid',i.indisvalid AND i.indisready,'unique',i.indisunique,'partial',pg_get_expr(i.indpred,i.indrelid),'columns',ARRAY(SELECT a.attname FROM unnest(i.indkey::smallint[]) WITH ORDINALITY u(num,pos) JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=u.num WHERE u.pos<=i.indnkeyatts ORDER BY u.pos)) ORDER BY c.relname,x.relname) FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_class x ON x.oid=i.indexrelid WHERE c.relnamespace='app'::regnamespace),
 'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) FROM pg_policies p WHERE schemaname='app'),
 'views',(SELECT jsonb_agg(jsonb_build_object('name',c.relname,'invoker',coalesce(c.reloptions@>ARRAY['security_invoker=true'],false),'definition',pg_get_viewdef(c.oid)) ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace='app_read'::regnamespace AND c.relkind='v'),
 'helpers',(SELECT jsonb_agg(jsonb_build_object('name',p.oid::regprocedure::text,'definer',p.prosecdef,'owner',pg_get_userbyid(p.proowner),'config',p.proconfig,'publicExecute',EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace='app_private'::regnamespace),
 'grants',(SELECT jsonb_agg(to_jsonb(g) ORDER BY table_name,grantee,privilege_type) FROM information_schema.table_privileges g WHERE table_schema IN ('app','app_read')),
 'roles',(SELECT jsonb_agg(jsonb_build_object('name',rolname,'super',rolsuper,'bypass',rolbypassrls,'login',rolcanlogin,'inherit',rolinherit,'createDb',rolcreatedb,'createRole',rolcreaterole) ORDER BY rolname) FROM pg_roles WHERE rolname LIKE 'app_%'),
 'disabledTriggers',(SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='app'::regnamespace AND t.tgenabled='D'),
 'materializedViews',(SELECT count(*) FROM pg_class WHERE relnamespace IN ('app'::regnamespace,'app_read'::regnamespace) AND relkind='m')
) AS catalog`;
const common = {
  id: ["uuid", true],
  organization_id: ["uuid", true],
  created_at: ["timestamptz", true],
  provenance_source: ["text", true],
  correlation_id: ["uuid", true],
  client_operation_id: ["uuid", true],
};
function normalized(type) {
  return type
    .replaceAll("timestamp with time zone", "timestamptz")
    .replaceAll("character(3)", "char(3)")
    .replaceAll(" ", "")
    .toLowerCase();
}
export function verifyCatalog(catalog) {
  const source = readFileSync(
    "docs/schema_contracts/03_DATABASE_SCHEMA_AND_RLS.md",
    "utf8",
  ).replaceAll("\r\n", "\n");
  if (
    createHash("sha256").update(source).digest("hex") !==
    "c547b3f77ff97616e1f50dc8fc568ac9583c578dea10a29b04fc9a90dda2274b"
  )
    throw Error("SCHEMA_CONTRACT_IDENTITY_MISMATCH");
  const errors = [],
    expected = new Map();
  for (const match of source.matchAll(
    /^### T(\d{2}) — app\.([a-z_]+) ← E\d{2}\n([\s\S]*?)(?=^### T\d{2}|^## FKs reforçadas)/gmu,
  )) {
    const [, id, table, body] = match,
      columns = new Map(Object.entries(common));
    if (body.includes("modo M")) {
      columns.set("version", ["bigint", true]);
      columns.set("updated_at", ["timestamptz", true]);
    }
    for (const col of body.matchAll(
      /^\| ([a-z_][a-z0-9_]*) \| ([^|]+) \| (NOT NULL|NULL) \|/gmu,
    ))
      columns.set(col[1], [col[2].trim(), col[3] === "NOT NULL"]);
    expected.set(table, { id, columns, body });
  }
  if (expected.size !== 50)
    throw Error(`SCHEMA_CONTRACT_PARSE_FAILED:${expected.size}`);
  const names = catalog.tables.map((t) => t.name);
  for (const table of names)
    if (!expected.has(table)) errors.push(`extra table ${table}`);
  for (const [table, e] of expected) {
    const actual = catalog.tables.find((t) => t.name === table);
    if (!actual) {
      errors.push(`missing T${e.id} ${table}`);
      continue;
    }
    if (!actual.rls || !actual.forced || actual.owner !== "app_migrator")
      errors.push(`owner/FORCE RLS ${table}`);
    const columns = catalog.columns.filter((c) => c.table === table);
    for (const [name, [type, required]] of e.columns) {
      const c = columns.find((c) => c.name === name);
      if (!c) errors.push(`missing ${table}.${name}`);
      else if (
        normalized(c.type) !== normalized(type) ||
        c.required !== required
      )
        errors.push(
          `shape ${table}.${name}: ${c.type}/${c.required}, expected ${type}/${required}`,
        );
    }
    for (const c of columns)
      if (!e.columns.has(c.name))
        errors.push(`extra column ${table}.${c.name}`);
    const constraints = catalog.constraints.filter((c) => c.table === table);
    for (const relation of e.body.matchAll(
      /\(organization_id,([a-z_][a-z0-9_]*)\) → ([a-z_]+)\(organization_id,id\)/gu,
    )) {
      const [, field, parent] = relation;
      if (
        !constraints.some(
          (c) =>
            c.type === "f" &&
            c.parentSchema === "app" &&
            c.parent === parent &&
            c.columns.includes("organization_id") &&
            c.columns.some(
              (name, i) => name === field && c.parentColumns[i] === "id",
            ),
        )
      )
        errors.push(`missing contract FK ${table}.${field} → ${parent}`);
    }
    for (const unique of e.body.matchAll(/\bUNIQUE\(([a-z_,]+)\)/gu)) {
      if (
        !catalog.indexes.some(
          (i) =>
            i.table === table &&
            i.unique &&
            !i.partial &&
            i.columns.join(",") === unique[1],
        )
      )
        errors.push(`missing contract unique ${table}(${unique[1]})`);
    }
    if (
      !constraints.some((c) => c.type === "p" && c.columns.join(",") === "id")
    )
      errors.push(`PK ${table}`);
    if (
      !catalog.indexes.some(
        (i) =>
          i.table === table &&
          i.unique &&
          !i.partial &&
          i.columns.join(",") === "organization_id,id",
      )
    )
      errors.push(`tenant alternate key ${table}`);
    if (
      !catalog.policies.some((p) => p.tablename === table && p.cmd === "SELECT")
    )
      errors.push(`SELECT policy ${table}`);
    if (!constraints.some((c) => c.type === "c"))
      errors.push(`CHECK constraints ${table}`);
    for (const fk of constraints.filter((c) => c.type === "f")) {
      const conversionTables = [
        "service_requests",
        "quote_series",
        "jobs",
        "production_orders",
        "recurrence_occurrences",
      ];
      if (
        table !== fk.parent &&
        conversionTables.includes(table) &&
        conversionTables.includes(fk.parent) &&
        !fk.deferred
      )
        errors.push(
          `conversion FK must be initially deferred ${table}.${fk.name}`,
        );
      if (
        fk.definition.includes("CASCADE") ||
        !fk.definition.includes("ON UPDATE RESTRICT ON DELETE RESTRICT")
      )
        errors.push(`FK actions ${fk.name}`);
      if (
        fk.parentSchema === "app" &&
        fk.parent !== "organizations" &&
        (!fk.columns.includes("organization_id") ||
          !fk.parentColumns.includes("organization_id"))
      )
        errors.push(`tenant FK ${fk.name}`);
      if (
        !catalog.indexes.some(
          (i) =>
            i.table === table &&
            (!i.partial ||
              fk.columns.some((c) => i.partial === `(${c} IS NOT NULL)`)) &&
            fk.columns.slice(0, 2).every((c, n) => i.columns[n] === c),
        )
      )
        errors.push(`FK index ${table}.${fk.columns.join(",")}`);
    }
    if (
      e.columns.has("version") &&
      e.columns.has("status") &&
      !catalog.indexes.some(
        (i) =>
          i.table === table &&
          !i.partial &&
          ["organization_id", "status", "created_at", "id"].every(
            (c, n) => i.columns[n] === c,
          ),
      )
    )
      errors.push(`status index ${table}`);
  }
  const reinforced = [];
  const requireFk = (table, columns, parent, parentColumns) =>
    reinforced.push({
      table,
      columns: columns.split(","),
      parent,
      parentColumns: parentColumns.split(","),
    });
  requireFk(
    "quotes",
    "organization_id,series_id,supersedes_id",
    "quotes",
    "organization_id,series_id,id",
  );
  requireFk(
    "quote_acceptances",
    "organization_id,series_id,quote_id",
    "quotes",
    "organization_id,series_id,id",
  );
  for (const table of ["checklist_items", "material_usages"])
    requireFk(
      table,
      "organization_id,job_id,visit_id",
      "visits",
      "organization_id,job_id,id",
    );
  for (const [field, parent] of [
    ["item_id", "production_items"],
    ["operation_id", "production_operations"],
  ])
    requireFk(
      "production_quantity_events",
      `organization_id,order_id,${field}`,
      parent,
      "organization_id,order_id,id",
    );
  for (const table of [
    "payment_allocations",
    "payment_reversals",
    "payment_restorations",
    "financial_corrections",
  ])
    requireFk(
      table,
      "organization_id,payment_id,currency",
      "payments",
      "organization_id,id,currency",
    );
  for (const table of [
    "payment_allocations",
    "receivable_adjustments",
    "payment_attempts",
  ])
    requireFk(
      table,
      "organization_id,receivable_id,currency",
      "receivables",
      "organization_id,id,currency",
    );
  requireFk(
    "allocation_reversals",
    "organization_id,payment_id,allocation_id,currency",
    "payment_allocations",
    "organization_id,payment_id,id,currency",
  );
  for (const table of ["allocation_reversals", "payment_restorations"])
    requireFk(
      table,
      "organization_id,payment_id,payment_reversal_id,currency",
      "payment_reversals",
      "organization_id,payment_id,id,currency",
    );
  requireFk(
    "financial_corrections",
    "organization_id,canonical_payment_id,currency",
    "payments",
    "organization_id,id,currency",
  );
  for (const table of ["allocation_reversals", "payment_allocations"])
    requireFk(
      table,
      "organization_id,payment_id,correction_id,currency",
      "financial_corrections",
      "organization_id,payment_id,id,currency",
    );
  requireFk(
    "production_quantity_events",
    "organization_id,order_id,item_id,operation_id,original_event_id",
    "production_quantity_events",
    "organization_id,order_id,item_id,operation_id,id",
  );
  requireFk(
    "receivable_adjustments",
    "organization_id,receivable_id,original_adjustment_id,currency",
    "receivable_adjustments",
    "organization_id,receivable_id,id,currency",
  );
  requireFk(
    "payment_observations",
    "organization_id,payment_id,supersedes_id",
    "payment_observations",
    "organization_id,payment_id,id",
  );
  for (const required of reinforced)
    if (
      !catalog.constraints.some(
        (c) =>
          c.type === "f" &&
          c.parentSchema === "app" &&
          c.table === required.table &&
          c.parent === required.parent &&
          c.columns.join(",") === required.columns.join(",") &&
          c.parentColumns.join(",") === required.parentColumns.join(","),
      )
    )
      errors.push(
        `reinforced FK ${required.table}(${required.columns.join(",")})`,
      );
  for (const c of catalog.constraints)
    if (!c.valid) errors.push(`unvalidated constraint ${c.name}`);
  for (const i of catalog.indexes)
    if (!i.valid) errors.push(`invalid index ${i.name}`);
  for (const name of [
    "payment_balances",
    "receivable_balances",
    "canonical_payment_facts",
    "quote_opportunities",
    "production_item_balances",
    "recurrence_lineage",
  ])
    if (!catalog.views.some((v) => v.name === name && v.invoker))
      errors.push(`invoker view ${name}`);
  for (const h of catalog.helpers) {
    if (h.publicExecute) errors.push(`PUBLIC helper ${h.name}`);
    if (h.definer && !h.config?.includes("search_path=pg_catalog"))
      errors.push(`unsafe definer search_path ${h.name}`);
  }
  for (const r of catalog.roles)
    if (r.super || r.bypass || r.inherit || r.createDb || r.createRole)
      errors.push(`unsafe role ${r.name}`);
  const runtimes = [
    "app_user_runtime",
    "app_public_runtime",
    "app_system_runtime",
  ];
  const expectedRoles = [
    ...runtimes,
    "app_migrator",
    "app_bootstrap",
    "app_authz_reader",
    "app_row_locker",
    "app_queue_claim",
    "app_storage_reader",
  ];
  for (const name of expectedRoles) {
    const role = catalog.roles.find((r) => r.name === name);
    if (!role || role.login !== runtimes.includes(name))
      errors.push(`role identity/login ${name}`);
  }
  if (catalog.disabledTriggers !== 0 || catalog.materializedViews !== 0)
    errors.push("disabled trigger/materialized view");
  return {
    status: errors.length ? "FAIL" : "PASS",
    tables: expected.size,
    errors,
  };
}
