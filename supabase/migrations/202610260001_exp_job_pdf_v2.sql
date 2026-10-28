BEGIN;
-- Existing helper ownership protocol, atomic and restored before commit.
ALTER FUNCTION app_private.job_pdf_object_id() OWNER TO app_migrator;
SET LOCAL ROLE app_migrator;

-- EXP-06: explicit V2 presentation; keep V1 in-flight and every existing claim,
-- tenant, action, token, generation, lease, attachment and private-object gate.
-- CREATE OR REPLACE preserves ownership and grants; no new purpose or authority.
CREATE OR REPLACE FUNCTION app_private.job_pdf_object_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT CASE WHEN pg_catalog.pg_input_is_valid(m.payload->>'objectId','uuid') AND pg_catalog.pg_input_is_valid(m.payload->>'jobId','uuid') AND m.payload->>'snapshotSha256'~'^[0-9a-f]{64}$' AND m.payload->'snapshot'->>'templateVersion' IN ('job-v1','job-v2') AND m.payload->'snapshot'->>'jobId'=m.payload->>'jobId' THEN (m.payload->>'objectId')::uuid ELSE NULL END
 FROM app.outbox_messages m WHERE app_private.context_is_valid() AND session_user='app_system_runtime' AND (app_private.context_system_operation()='PDF' AND app_private.context_command() IN ('ReadJobPdf','FinalizeJobPdf') OR app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command()='FinalizeOutbox') AND m.organization_id=app_private.context_org() AND m.id=app_private.context_claim_id() AND m.status='CLAIMED' AND m.claim_token::text=app_private.context_claim_token() AND m.claim_generation=app_private.context_claim_generation() AND m.lease_until>clock_timestamp() AND m.message_type='JOB_PDF' AND m.payload_version=1
$f$;

RESET ROLE;
ALTER FUNCTION app_private.job_pdf_object_id() OWNER TO app_authz_reader;
COMMIT;
