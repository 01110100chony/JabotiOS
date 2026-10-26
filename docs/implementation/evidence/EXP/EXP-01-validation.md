# EXP-01 — Field completion prerequisites and feedback

Status PASS. Implementation SHA c775df269c6e8f86f723c53ca204b49b4b163ce6.

FIELD-01/ACCESS-01/STORAGE-01: one management-only repeatable-read snapshot reports job state, open/performed visits, pending mandatory checklist and ready/preparing relevant evidence. A visit-only worker is explicitly denied global counts; existing local checklist and visit access remain. No command, financial formula, role, grant, policy, migration or dependency changed.

The job page shows every prerequisite category with a link to its treatment section. Inline Field errors now share concrete translations. CommandForm focuses its error summary, announces confirmed success and preserves the existing operation/payload recovery behavior. Contextual customer navigation is limited to management.

Adversarial review checked no-show/cancelled visits versus performed work, READY-only operational evidence, absence versus pending reservation, scope under partial assignment, transaction snapshot coherence and stale UI versus authoritative CompleteJob. Two real connections proved checklist reopened after an advisory snapshot is still rejected by the completion command.

Validation: formatter/lint/typecheck/production build PASS; unit60 PASS; new RLS4 PASS; inherited Field RLS6 PASS; new two-connection test1 PASS; real production-browser Field flow1 PASS. The browser asserts simultaneous visit/checklist/evidence causes, server refusal, error focus, preserved delivery note, assigned-only worker, evidence upload/download, revocation, operational completion, PDF processing and technical return. Exact suite counts are in EXP-01-gates.json; repeated runs are not new cases.

Own test instances: PostgreSQL54371, Supabase65421/65422, application3260. Existing previews/providers preserved. No production/pooler claim. All final selected checks passed; prior setup/runner/format attempts are disclosed in the manifest. Four-width review and the combined financial/metric regression remain EXP-07.
