BEGIN;
DO $roles$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='app_queue_claim') THEN
    CREATE ROLE app_queue_claim NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END $roles$;
SET LOCAL ROLE app_migrator;
CREATE TABLE app.outbox_messages (
  id uuid PRIMARY KEY, organization_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  provenance_source text NOT NULL CHECK (provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
  correlation_id uuid NOT NULL, client_operation_id uuid NOT NULL,
  version bigint NOT NULL DEFAULT 1 CHECK (version>0),
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  scope text NOT NULL CHECK (scope='TENANT'),
  message_type text NOT NULL CHECK (length(btrim(message_type)) BETWEEN 1 AND 200),
  payload_version integer NOT NULL CHECK (payload_version>0), payload jsonb NOT NULL,
  idempotency_key text NOT NULL CHECK (length(btrim(idempotency_key)) BETWEEN 1 AND 512),
  status text NOT NULL DEFAULT 'READY' CHECK (status IN ('READY','CLAIMED','DONE','RECONCILIATION','TERMINAL')),
  available_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts>=0),
  retry_limit integer NOT NULL DEFAULT 8 CHECK (retry_limit>0),
  claim_token uuid, claim_generation bigint NOT NULL DEFAULT 0 CHECK (claim_generation>=0),
  lease_until timestamptz, completed_at timestamptz,
  last_error_code text CHECK (last_error_code IS NULL OR length(btrim(last_error_code)) BETWEEN 1 AND 200),
  UNIQUE(organization_id,id), UNIQUE(organization_id,message_type,idempotency_key),
  FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK ((status='CLAIMED' AND claim_token IS NOT NULL AND lease_until IS NOT NULL)
     OR (status<>'CLAIMED' AND claim_token IS NULL AND lease_until IS NULL)),
  CHECK ((status='DONE') = (completed_at IS NOT NULL)),
  CHECK (isfinite(created_at) AND isfinite(updated_at) AND isfinite(available_at)),
  CHECK (lease_until IS NULL OR isfinite(lease_until)),
  CHECK (completed_at IS NULL OR isfinite(completed_at))
);
CREATE INDEX outbox_status_idx ON app.outbox_messages(organization_id,status,created_at,id);
CREATE INDEX outbox_ready_idx ON app.outbox_messages(organization_id,available_at,id) WHERE status='READY';
CREATE INDEX outbox_lease_idx ON app.outbox_messages(organization_id,lease_until,id) WHERE status='CLAIMED';
ALTER TABLE app.outbox_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.outbox_messages FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON app.outbox_messages TO app_user_runtime;
GRANT SELECT,UPDATE ON app.outbox_messages TO app_system_runtime;
GRANT SELECT,UPDATE ON app.outbox_messages TO app_queue_claim;
GRANT SELECT(id,organization_id),UPDATE(id) ON app.organizations TO app_queue_claim;
GRANT SELECT (id,organization_id,status,claim_token,claim_generation,lease_until) ON app.outbox_messages TO app_authz_reader;
GRANT USAGE ON SCHEMA app,app_private TO app_queue_claim;
GRANT EXECUTE ON FUNCTION app_private.context_org(),app_private.context_mode(),app_private.context_command(),app_private.context_claim_id(),app_private.context_claim_token(),app_private.context_claim_generation() TO app_queue_claim;

-- Syntax validity is separate from current durable claim authorization.
CREATE OR REPLACE FUNCTION app_private.context_is_valid() RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_org() IS NOT NULL AND app_private.context_command() IS NOT NULL AND CASE app_private.context_mode()
 WHEN 'USER' THEN session_user='app_user_runtime' AND app_private.context_user() IS NOT NULL
  AND app_private.context_capability() IS NULL AND app_private.context_system_operation() IS NULL
  AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL
 WHEN 'SYSTEM' THEN session_user='app_system_runtime' AND app_private.context_user() IS NULL AND app_private.context_capability() IS NULL AND (
  (app_private.context_system_operation()='PLATFORM_ACCESS' AND app_private.context_command()='SetAdministrativeAccess'
   AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL)
  OR (app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command() IN ('ReadClaimedOutbox','FinalizeOutbox')
   AND app_private.context_claim_id() IS NOT NULL AND pg_catalog.pg_input_is_valid(app_private.context_claim_token(),'uuid')
   AND app_private.context_claim_generation()>0))
 ELSE false END
$f$;
CREATE POLICY org_outbox_lock_select ON app.organizations FOR SELECT TO app_row_locker USING (
 app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.organization_is_operational()
 AND ((app_private.context_command()='EnqueueEffect' AND app_private.active_role() IN ('OWNER','MANAGER'))
 OR (app_private.context_command()='ReplayOutbox' AND app_private.active_role()='OWNER')));
CREATE POLICY org_outbox_lock_update ON app.organizations FOR UPDATE TO app_row_locker USING (
 app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.organization_is_operational()
 AND ((app_private.context_command()='EnqueueEffect' AND app_private.active_role() IN ('OWNER','MANAGER'))
 OR (app_private.context_command()='ReplayOutbox' AND app_private.active_role()='OWNER')))
 WITH CHECK (app_private.context_is_valid() AND organization_id=app_private.context_org());
CREATE POLICY outbox_authz_read ON app.outbox_messages FOR SELECT TO app_authz_reader USING (
 session_user='app_system_runtime' AND organization_id=app_private.context_org() AND id=app_private.context_claim_id()
 AND status='CLAIMED' AND claim_token::text=app_private.context_claim_token() AND claim_generation=app_private.context_claim_generation());
RESET ROLE;
CREATE FUNCTION app_private.outbox_claim_current(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.context_is_valid() AND app_private.context_mode()='SYSTEM' AND app_private.context_system_operation()='OUTBOX_DELIVER'
 AND EXISTS(SELECT 1 FROM app.outbox_messages m WHERE m.id=p_id AND m.lease_until>clock_timestamp())
$f$;
ALTER FUNCTION app_private.outbox_claim_current(uuid) OWNER TO app_authz_reader;
REVOKE ALL ON FUNCTION app_private.outbox_claim_current(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.outbox_claim_current(uuid) TO app_user_runtime,app_system_runtime;
SET LOCAL ROLE app_migrator;
CREATE POLICY outbox_select ON app.outbox_messages FOR SELECT TO app_user_runtime,app_system_runtime USING (
 app_private.context_is_valid() AND organization_id=app_private.context_org() AND (
 (app_private.context_mode()='USER' AND app_private.active_role() IN ('OWNER','MANAGER'))
 OR app_private.outbox_claim_current(id)));
CREATE POLICY outbox_insert ON app.outbox_messages FOR INSERT TO app_user_runtime WITH CHECK (
 app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.context_mode()='USER'
 AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational()
 AND app_private.context_command() IN ('EnqueueEffect','CreateInvitation')
 AND status='READY' AND attempts=0 AND claim_generation=0 AND retry_limit=8);
CREATE POLICY outbox_update ON app.outbox_messages FOR UPDATE TO app_user_runtime,app_system_runtime USING (
 app_private.context_is_valid() AND organization_id=app_private.context_org() AND (
 (app_private.context_mode()='USER' AND app_private.active_role()='OWNER' AND app_private.context_command()='ReplayOutbox' AND status IN ('TERMINAL','RECONCILIATION'))
 OR (app_private.context_command()='FinalizeOutbox' AND app_private.outbox_claim_current(id))))
 WITH CHECK (app_private.context_is_valid() AND organization_id=app_private.context_org() AND (
 (app_private.context_mode()='USER' AND app_private.active_role()='OWNER' AND app_private.context_command()='ReplayOutbox' AND status='READY')
 OR (app_private.context_mode()='SYSTEM' AND app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command()='FinalizeOutbox' AND id=app_private.context_claim_id() AND status IN ('READY','DONE','TERMINAL','RECONCILIATION'))));
CREATE POLICY org_queue_select ON app.organizations FOR SELECT TO app_queue_claim USING (
 session_user='app_system_runtime' AND app_private.context_command()='ClaimOutbox');
CREATE POLICY org_queue_update ON app.organizations FOR UPDATE TO app_queue_claim USING (
 session_user='app_system_runtime' AND app_private.context_command()='ClaimOutbox') WITH CHECK (false);
CREATE POLICY outbox_queue_select ON app.outbox_messages FOR SELECT TO app_queue_claim USING (
 session_user='app_system_runtime' AND app_private.context_command()='ClaimOutbox' AND status IN ('READY','CLAIMED','TERMINAL'));
CREATE POLICY outbox_queue_update ON app.outbox_messages FOR UPDATE TO app_queue_claim USING (
 session_user='app_system_runtime' AND app_private.context_command()='ClaimOutbox'
 AND ((status='READY' AND available_at<=clock_timestamp()) OR (status='CLAIMED' AND lease_until<=clock_timestamp())))
 WITH CHECK (session_user='app_system_runtime' AND app_private.context_command()='ClaimOutbox' AND status IN ('CLAIMED','TERMINAL'));

CREATE FUNCTION app_private.guard_outbox_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['version','updated_at','status','available_at','attempts','retry_limit','claim_token','claim_generation','lease_until','completed_at','last_error_code'])
 IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['version','updated_at','status','available_at','attempts','retry_limit','claim_token','claim_generation','lease_until','completed_at','last_error_code']) THEN
  RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_OUTBOX_FIELD'; END IF;
 IF NEW.version<>OLD.version+1 OR NEW.attempts<OLD.attempts OR NEW.claim_generation<OLD.claim_generation THEN
  RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_OUTBOX_VERSION'; END IF;
 IF current_user='app_queue_claim' AND app_private.context_command()='ClaimOutbox' THEN
  IF NOT ((OLD.status='READY' AND OLD.available_at<=clock_timestamp()) OR (OLD.status='CLAIMED' AND OLD.lease_until<=clock_timestamp()))
   OR NEW.retry_limit<>OLD.retry_limit OR NOT (
    (OLD.attempts<OLD.retry_limit AND NEW.status='CLAIMED' AND NEW.attempts=OLD.attempts+1 AND NEW.claim_generation=OLD.claim_generation+1 AND NEW.claim_token IS DISTINCT FROM OLD.claim_token AND NEW.lease_until<=clock_timestamp()+interval '90 seconds')
    OR (OLD.attempts>=OLD.retry_limit AND NEW.status='TERMINAL' AND NEW.attempts=OLD.attempts AND NEW.claim_generation=OLD.claim_generation)) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_OUTBOX_CLAIM'; END IF;
 ELSIF app_private.context_command()='ReplayOutbox' THEN
  IF app_private.active_role() IS DISTINCT FROM 'OWNER' OR OLD.status NOT IN ('TERMINAL','RECONCILIATION') OR NEW.status<>'READY'
   OR NEW.retry_limit<>OLD.attempts+8 OR NEW.attempts<>OLD.attempts OR NEW.claim_generation<>OLD.claim_generation THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_OUTBOX_REPLAY'; END IF;
 ELSIF app_private.context_command()='FinalizeOutbox' THEN
  IF OLD.status<>'CLAIMED' OR OLD.lease_until<=clock_timestamp() OR OLD.id IS DISTINCT FROM app_private.context_claim_id()
   OR OLD.claim_token::text IS DISTINCT FROM app_private.context_claim_token() OR OLD.claim_generation IS DISTINCT FROM app_private.context_claim_generation()
   OR NEW.status NOT IN ('READY','DONE','RECONCILIATION','TERMINAL') OR NEW.retry_limit<>OLD.retry_limit OR NEW.attempts<>OLD.attempts OR NEW.claim_generation<>OLD.claim_generation
   OR (NEW.status='READY' AND NEW.attempts>=NEW.retry_limit) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='STALE_OUTBOX_CLAIM'; END IF;
 ELSE RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_OUTBOX_COMMAND'; END IF;
 NEW.updated_at=transaction_timestamp(); RETURN NEW;
END $f$;
CREATE TRIGGER outbox_guard BEFORE UPDATE ON app.outbox_messages FOR EACH ROW EXECUTE FUNCTION app_private.guard_outbox_update();
CREATE TRIGGER outbox_delete BEFORE DELETE ON app.outbox_messages FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
REVOKE ALL ON FUNCTION app_private.guard_outbox_update() FROM PUBLIC;

-- A delivery principal can only append evidence for its current durable row.
CREATE POLICY audit_outbox_restrict ON app.audit_events AS RESTRICTIVE FOR INSERT TO app_system_runtime WITH CHECK (
 app_private.context_system_operation()<>'OUTBOX_DELIVER' OR (
 app_private.outbox_claim_current(target_id) AND target_kind='outbox_message' AND command_name='FinalizeOutbox'
 AND source='outbox.finalize'));
CREATE POLICY receipt_outbox_select_restrict ON app.command_receipts AS RESTRICTIVE FOR SELECT TO app_system_runtime USING (
 app_private.context_system_operation()<>'OUTBOX_DELIVER' OR (command_name='FinalizeOutbox' AND result_kind='outbox_message'
 AND result_ids=ARRAY[app_private.context_claim_id()] AND client_operation_id::text=app_private.context_claim_token()));
CREATE POLICY receipt_outbox_insert_restrict ON app.command_receipts AS RESTRICTIVE FOR INSERT TO app_system_runtime WITH CHECK (
 app_private.context_system_operation()<>'OUTBOX_DELIVER' OR (command_name='FinalizeOutbox' AND result_kind='outbox_message'
 AND result_ids=ARRAY[app_private.context_claim_id()] AND client_operation_id::text=app_private.context_claim_token() AND app_private.outbox_claim_current(result_ids[1])));
CREATE POLICY retention_outbox_select ON app.retention_policies FOR SELECT TO app_system_runtime USING (
 app_private.context_is_valid() AND organization_id=app_private.context_org() AND data_class='AUDIT' AND app_private.outbox_claim_current(app_private.context_claim_id()));

-- The queue helper has no runtime membership and no domain read permission.
GRANT SELECT (id,organization_id,data_class,policy_version) ON app.retention_policies TO app_queue_claim;
GRANT INSERT ON app.audit_events,app.command_receipts TO app_queue_claim;
CREATE POLICY retention_queue_select ON app.retention_policies FOR SELECT TO app_queue_claim USING (
 session_user='app_system_runtime' AND app_private.context_command()='ClaimOutbox' AND organization_id=app_private.context_org() AND data_class='AUDIT');
CREATE POLICY audit_queue_insert ON app.audit_events FOR INSERT TO app_queue_claim WITH CHECK (
 session_user='app_system_runtime' AND app_private.context_command()='ClaimOutbox' AND organization_id=app_private.context_org()
 AND principal_mode='SYSTEM' AND system_operation='OUTBOX_DELIVER' AND command_name='ClaimOutbox' AND target_kind='outbox_message');
CREATE POLICY receipt_queue_insert ON app.command_receipts FOR INSERT TO app_queue_claim WITH CHECK (
 session_user='app_system_runtime' AND app_private.context_command()='ClaimOutbox' AND organization_id=app_private.context_org()
 AND principal_mode='SYSTEM' AND principal_key='OUTBOX_DELIVER' AND command_name='ClaimOutbox' AND result_kind='outbox_message');
RESET ROLE;
CREATE FUNCTION app_private.claim_outbox(p_limit integer) RETURNS TABLE(organization_id uuid,id uuid,claim_token uuid,claim_generation bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE m record; token uuid; policy_id uuid; exhausted boolean;
BEGIN
 IF session_user<>'app_system_runtime' OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_QUEUE_CLAIM'; END IF;
 PERFORM set_config('app.command_name','ClaimOutbox',true);
 FOR m IN
  WITH roots AS MATERIALIZED (
   SELECT o.id FROM app.organizations o WHERE EXISTS (
    SELECT 1 FROM app.outbox_messages q WHERE q.organization_id=o.id AND ((q.status='READY' AND q.available_at<=clock_timestamp()) OR (q.status='CLAIMED' AND q.lease_until<=clock_timestamp())))
   ORDER BY o.id FOR KEY SHARE OF o SKIP LOCKED
  ), ranked AS (
   SELECT q.id,row_number() OVER(PARTITION BY q.organization_id,q.message_type ORDER BY q.available_at,q.id) AS turn
   FROM app.outbox_messages q JOIN roots o ON o.id=q.organization_id WHERE (q.status='READY' AND q.available_at<=clock_timestamp()) OR (q.status='CLAIMED' AND q.lease_until<=clock_timestamp())
  )
  SELECT q.* FROM app.outbox_messages q JOIN ranked r ON r.id=q.id
  ORDER BY r.turn,q.available_at,q.id LIMIT p_limit FOR UPDATE OF q SKIP LOCKED
 LOOP
  token=gen_random_uuid(); exhausted=m.attempts>=m.retry_limit;
  UPDATE app.outbox_messages q SET status=CASE WHEN exhausted THEN 'TERMINAL' ELSE 'CLAIMED' END,
   attempts=q.attempts+CASE WHEN exhausted THEN 0 ELSE 1 END,
   claim_generation=q.claim_generation+CASE WHEN exhausted THEN 0 ELSE 1 END,
   claim_token=CASE WHEN exhausted THEN NULL ELSE token END,
   lease_until=CASE WHEN exhausted THEN NULL ELSE clock_timestamp()+interval '90 seconds' END,
   last_error_code=CASE WHEN exhausted THEN 'RETRY_EXHAUSTED' ELSE q.last_error_code END,version=q.version+1 WHERE q.id=m.id;
  PERFORM set_config('app.organization_id',m.organization_id::text,true);
  SELECT p.id INTO STRICT policy_id FROM app.retention_policies p WHERE p.data_class='AUDIT' ORDER BY p.policy_version DESC LIMIT 1;
  INSERT INTO app.audit_events(id,organization_id,provenance_source,correlation_id,client_operation_id,principal_mode,system_operation,command_name,target_kind,target_id,occurred_at,source,after_summary,retention_policy_id)
   VALUES(gen_random_uuid(),m.organization_id,'SYSTEM',m.correlation_id,token,'SYSTEM','OUTBOX_DELIVER','ClaimOutbox','outbox_message',m.id,transaction_timestamp(),'outbox.claim',jsonb_build_object('status',CASE WHEN exhausted THEN 'TERMINAL' ELSE 'CLAIMED' END,'generation',m.claim_generation+CASE WHEN exhausted THEN 0 ELSE 1 END),policy_id);
  INSERT INTO app.command_receipts(id,organization_id,provenance_source,correlation_id,client_operation_id,principal_mode,principal_key,command_name,request_hash,result_kind,result_ids,completed_at)
   VALUES(gen_random_uuid(),m.organization_id,'SYSTEM',m.correlation_id,token,'SYSTEM','OUTBOX_DELIVER','ClaimOutbox',sha256(convert_to(token::text,'UTF8')),'outbox_message',ARRAY[m.id],transaction_timestamp());
  IF NOT exhausted THEN
   organization_id=m.organization_id; id=m.id; claim_token=token; claim_generation=m.claim_generation+1; RETURN NEXT;
  END IF;
 END LOOP;
END $f$;
ALTER FUNCTION app_private.claim_outbox(integer) OWNER TO app_queue_claim;
REVOKE ALL ON FUNCTION app_private.claim_outbox(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.claim_outbox(integer) TO app_system_runtime;
COMMIT;
