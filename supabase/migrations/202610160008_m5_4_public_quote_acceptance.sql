BEGIN;
SET LOCAL ROLE app_migrator;
GRANT USAGE ON SCHEMA app TO app_public_runtime;
-- M5.4 only: no new tables and no public SALES grant. 03 families QUOTE/ACCEPT/CAP/
-- RECEIPT/AUDIT/OBJECT/LINK require the scoped column grants below. FORCE RLS stays on.
GRANT SELECT(id,organization_id,quote_id,action,token_hash,expires_at,revoked_at) ON app.public_capabilities TO app_bootstrap;
CREATE POLICY cap_public_bootstrap ON app.public_capabilities FOR SELECT TO app_bootstrap USING(session_user='app_public_runtime' AND token_hash=CASE WHEN current_setting('app.bootstrap_capability_hash',true)~'^[0-9a-f]{64}$' THEN decode(current_setting('app.bootstrap_capability_hash',true),'hex') ELSE NULL END);
CREATE FUNCTION app_private.resolve_quote_capability(p_hash bytea) RETURNS TABLE(organization_id uuid,capability_id uuid,quote_id uuid,action text) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 IF session_user<>'app_public_runtime' OR octet_length(p_hash) IS DISTINCT FROM 32 THEN RETURN;END IF;
 PERFORM set_config('app.bootstrap_capability_hash',encode(p_hash,'hex'),true);
 RETURN QUERY SELECT c.organization_id,c.id,c.quote_id,c.action FROM app.public_capabilities c WHERE c.token_hash=p_hash AND c.revoked_at IS NULL AND c.expires_at>statement_timestamp();
 PERFORM set_config('app.bootstrap_capability_hash','',true);
END $f$;
REVOKE ALL ON FUNCTION app_private.resolve_quote_capability(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.resolve_quote_capability(bytea) TO app_public_runtime;

GRANT SELECT(id,organization_id,quote_id,action,expires_at,revoked_at,consumed_at) ON app.public_capabilities TO app_authz_reader;
GRANT SELECT(id,organization_id,series_id,status,valid_until,presented_snapshot,snapshot_sha256) ON app.quotes TO app_authz_reader;
GRANT SELECT(id,organization_id,quote_id,series_id,channel,client_operation_id,snapshot_sha256,presented_snapshot) ON app.quote_acceptances TO app_authz_reader;
GRANT SELECT(organization_id,principal_mode,principal_key,command_name,client_operation_id,result_kind,result_ids) ON app.command_receipts TO app_authz_reader;
GRANT SELECT(id,organization_id,data_class,policy_version) ON app.retention_policies TO app_authz_reader;
CREATE POLICY cap_public_reader ON app.public_capabilities FOR SELECT TO app_authz_reader USING(app_private.context_is_valid() AND app_private.context_mode()='PUBLIC_CAPABILITY' AND organization_id=app_private.context_org() AND id=app_private.context_capability());
CREATE FUNCTION app_private.public_quote_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT c.quote_id FROM app.public_capabilities c WHERE app_private.context_is_valid() AND app_private.context_mode()='PUBLIC_CAPABILITY' AND c.organization_id=app_private.context_org() AND c.id=app_private.context_capability() AND c.revoked_at IS NULL AND c.expires_at>statement_timestamp() AND app_private.organization_is_operational()
$f$;
CREATE FUNCTION app_private.capability_allows(p_quote uuid,p_action text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.public_quote_id()=p_quote AND EXISTS(SELECT 1 FROM app.public_capabilities c WHERE c.id=app_private.context_capability() AND c.organization_id=app_private.context_org() AND c.quote_id=p_quote AND c.action=p_action AND c.consumed_at IS NULL AND c.revoked_at IS NULL AND c.expires_at>statement_timestamp())
$f$;
CREATE POLICY quote_public_reader ON app.quotes FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND id=app_private.public_quote_id());
CREATE POLICY acceptance_public_reader ON app.quote_acceptances FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND quote_id=app_private.public_quote_id() AND app_private.context_command()='AcceptQuote');
CREATE POLICY receipt_public_reader ON app.command_receipts FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.context_mode()='PUBLIC_CAPABILITY' AND principal_mode='PUBLIC_CAPABILITY' AND principal_key=app_private.context_capability()::text AND command_name='AcceptQuote');
CREATE POLICY retention_public_reader ON app.retention_policies FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND data_class='AUDIT' AND app_private.public_quote_id() IS NOT NULL);
CREATE FUNCTION app_private.public_acceptance_owned(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.public_quote_id() IS NOT NULL AND EXISTS(SELECT 1 FROM app.command_receipts r WHERE r.organization_id=app_private.context_org() AND r.principal_mode='PUBLIC_CAPABILITY' AND r.principal_key=app_private.context_capability()::text AND r.command_name='AcceptQuote' AND r.result_kind='quote_acceptance' AND r.result_ids[1]=p_id AND r.result_ids[2]=app_private.public_quote_id())
$f$;
CREATE FUNCTION app_private.public_acceptance_receipt_valid(p_ids uuid[],p_operation uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT cardinality(p_ids)=3 AND app_private.capability_allows(p_ids[2],'ACCEPT_QUOTE') AND EXISTS(SELECT 1 FROM app.quote_acceptances a JOIN app.quotes q ON q.organization_id=a.organization_id AND q.id=a.quote_id WHERE a.organization_id=app_private.context_org() AND a.id=p_ids[1] AND a.quote_id=p_ids[2] AND a.series_id=p_ids[3] AND a.client_operation_id=p_operation AND a.channel='PUBLIC_LINK' AND a.snapshot_sha256=q.snapshot_sha256 AND a.presented_snapshot=q.presented_snapshot AND q.status='SENT' AND q.valid_until>statement_timestamp())
$f$;
CREATE FUNCTION app_private.public_audit_policy() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT p.id FROM app.retention_policies p WHERE p.organization_id=app_private.context_org() AND p.data_class='AUDIT' AND app_private.public_quote_id() IS NOT NULL ORDER BY p.policy_version DESC LIMIT 1
$f$;
CREATE POLICY link_public_reader ON app.quote_attachments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND quote_id=app_private.public_quote_id() AND purpose='PDF');
CREATE POLICY object_public_reader ON app.stored_objects FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND intended_use='QUOTE_PDF' AND visibility='PRESENTED_QUOTE' AND status='READY' AND EXISTS(SELECT 1 FROM app.quote_attachments a WHERE a.organization_id=stored_objects.organization_id AND a.stored_object_id=stored_objects.id AND a.quote_id=app_private.public_quote_id() AND a.purpose='PDF'));
CREATE FUNCTION app_private.public_pdf_allows(p_object uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT (app_private.capability_allows(app_private.public_quote_id(),'VIEW_QUOTE') OR app_private.capability_allows(app_private.public_quote_id(),'ACCEPT_QUOTE')) AND EXISTS(SELECT 1 FROM app.stored_objects o JOIN app.quote_attachments a ON a.organization_id=o.organization_id AND a.stored_object_id=o.id WHERE o.organization_id=app_private.context_org() AND o.id=p_object AND o.status='READY' AND o.intended_use='QUOTE_PDF' AND o.visibility='PRESENTED_QUOTE' AND a.quote_id=app_private.public_quote_id() AND a.purpose='PDF')
$f$;
REVOKE ALL ON FUNCTION app_private.public_quote_id(),app_private.capability_allows(uuid,text),app_private.public_acceptance_owned(uuid),app_private.public_acceptance_receipt_valid(uuid[],uuid),app_private.public_audit_policy(),app_private.public_pdf_allows(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.public_quote_id(),app_private.capability_allows(uuid,text),app_private.public_acceptance_owned(uuid),app_private.public_acceptance_receipt_valid(uuid[],uuid),app_private.public_pdf_allows(uuid) TO app_public_runtime,app_authz_reader,app_row_locker;
GRANT EXECUTE ON FUNCTION app_private.public_audit_policy() TO app_public_runtime;

-- Exact ERRATA-03-001 helper role, with no public runtime membership/direct series grant.
GRANT SELECT,UPDATE(id) ON app.quote_series TO app_row_locker;
GRANT SELECT(id,organization_id,series_id) ON app.quotes TO app_row_locker;
GRANT SELECT(id,organization_id,quote_id,action,expires_at,revoked_at,consumed_at) ON app.public_capabilities TO app_row_locker;
CREATE POLICY cap_public_locker ON app.public_capabilities FOR SELECT TO app_row_locker USING(app_private.context_is_valid() AND app_private.context_mode()='PUBLIC_CAPABILITY' AND app_private.context_command()='AcceptQuote' AND organization_id=app_private.context_org() AND id=app_private.context_capability() AND action='ACCEPT_QUOTE' AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>transaction_timestamp());
CREATE POLICY quote_public_locker ON app.quotes FOR SELECT TO app_row_locker USING(organization_id=app_private.context_org() AND app_private.context_command()='AcceptQuote' AND app_private.capability_allows(id,'ACCEPT_QUOTE'));
CREATE POLICY series_public_locker_select ON app.quote_series FOR SELECT TO app_row_locker USING(app_private.context_is_valid() AND app_private.context_mode()='PUBLIC_CAPABILITY' AND app_private.context_command()='AcceptQuote' AND organization_id=app_private.context_org() AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.organization_id=quote_series.organization_id AND q.series_id=quote_series.id AND app_private.capability_allows(q.id,'ACCEPT_QUOTE')));
CREATE POLICY series_public_locker_update ON app.quote_series FOR UPDATE TO app_row_locker USING(app_private.context_is_valid() AND app_private.context_mode()='PUBLIC_CAPABILITY' AND app_private.context_command()='AcceptQuote' AND organization_id=app_private.context_org() AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.organization_id=quote_series.organization_id AND q.series_id=quote_series.id AND app_private.capability_allows(q.id,'ACCEPT_QUOTE'))) WITH CHECK(false);
CREATE POLICY org_public_locker_select ON app.organizations FOR SELECT TO app_row_locker USING(app_private.context_is_valid() AND app_private.context_mode()='PUBLIC_CAPABILITY' AND app_private.context_command()='AcceptQuote' AND id=app_private.context_org() AND app_private.capability_allows(app_private.public_quote_id(),'ACCEPT_QUOTE'));
CREATE POLICY org_public_locker_update ON app.organizations FOR UPDATE TO app_row_locker USING(app_private.context_is_valid() AND app_private.context_mode()='PUBLIC_CAPABILITY' AND app_private.context_command()='AcceptQuote' AND id=app_private.context_org() AND app_private.capability_allows(app_private.public_quote_id(),'ACCEPT_QUOTE')) WITH CHECK(false);
CREATE FUNCTION app_private.lock_quote_series_for_public_acceptance() RETURNS TABLE(organization_id uuid,capability_id uuid,quote_id uuid,series_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
BEGIN
 IF NOT(app_private.context_is_valid() AND session_user='app_public_runtime' AND app_private.context_mode()='PUBLIC_CAPABILITY' AND app_private.context_command()='AcceptQuote') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='CAPABILITY_UNAVAILABLE';END IF;
 PERFORM g.id FROM app.organizations g WHERE g.id=app_private.context_org() FOR KEY SHARE OF g;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='CAPABILITY_UNAVAILABLE';END IF;
 RETURN QUERY SELECT s.organization_id,c.id,q.id,s.id FROM app.quote_series s JOIN app.quotes q ON q.organization_id=s.organization_id AND q.series_id=s.id JOIN app.public_capabilities c ON c.organization_id=q.organization_id AND c.quote_id=q.id WHERE s.organization_id=app_private.context_org() AND c.id=app_private.context_capability() AND c.action='ACCEPT_QUOTE' AND c.revoked_at IS NULL AND c.consumed_at IS NULL AND c.expires_at>transaction_timestamp() FOR UPDATE OF s;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='CAPABILITY_UNAVAILABLE';END IF;
END $f$;
REVOKE ALL ON FUNCTION app_private.lock_quote_series_for_public_acceptance() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.lock_quote_series_for_public_acceptance() TO app_public_runtime;

-- Each runtime grant is column-specific; all rows remain exact-capability FORCE-RLS scoped.
GRANT SELECT(id,organization_id,series_id,status,version,presented_snapshot,snapshot_sha256,valid_until,sent_at) ON app.quotes TO app_public_runtime;
GRANT UPDATE(status,version) ON app.quotes TO app_public_runtime;
GRANT SELECT(id,organization_id,quote_id,action,version,expires_at,revoked_at,consumed_at) ON app.public_capabilities TO app_public_runtime;
GRANT UPDATE(consumed_at,version) ON app.public_capabilities TO app_public_runtime;
GRANT SELECT(id,organization_id,quote_id,series_id,accepted_at,channel,snapshot_sha256,presented_snapshot) ON app.quote_acceptances TO app_public_runtime;
GRANT INSERT(id,organization_id,provenance_source,correlation_id,client_operation_id,series_id,quote_id,accepted_at,channel,acceptor_name,acceptor_reference,snapshot_sha256,presented_snapshot) ON app.quote_acceptances TO app_public_runtime;
GRANT SELECT(organization_id,principal_mode,principal_key,command_name,client_operation_id,request_hash,result_kind,result_ids) ON app.command_receipts TO app_public_runtime;
GRANT INSERT(id,organization_id,provenance_source,correlation_id,client_operation_id,principal_mode,principal_key,command_name,request_hash,result_kind,result_ids,completed_at) ON app.command_receipts TO app_public_runtime;
GRANT INSERT(id,organization_id,provenance_source,correlation_id,client_operation_id,principal_mode,actor_user_id,system_operation,capability_id,command_name,target_kind,target_id,occurred_at,source,before_summary,after_summary,reason,retention_policy_id) ON app.audit_events TO app_public_runtime;
GRANT SELECT(id,organization_id,provider_key,bucket,object_key,reserved_bytes,status,intended_use,visibility) ON app.stored_objects TO app_public_runtime;
GRANT SELECT(organization_id,quote_id,stored_object_id,purpose) ON app.quote_attachments TO app_public_runtime;
CREATE POLICY quote_public_select ON app.quotes FOR SELECT TO app_public_runtime USING(organization_id=app_private.context_org() AND sent_at IS NOT NULL AND(app_private.capability_allows(id,'VIEW_QUOTE') OR app_private.capability_allows(id,'ACCEPT_QUOTE')));
CREATE POLICY quote_public_update ON app.quotes FOR UPDATE TO app_public_runtime USING(organization_id=app_private.context_org() AND app_private.context_command()='AcceptQuote' AND status='SENT' AND app_private.capability_allows(id,'ACCEPT_QUOTE')) WITH CHECK(organization_id=app_private.context_org() AND app_private.context_command()='AcceptQuote' AND status='ACCEPTED' AND app_private.capability_allows(id,'ACCEPT_QUOTE'));
CREATE POLICY cap_public_select ON app.public_capabilities FOR SELECT TO app_public_runtime USING(organization_id=app_private.context_org() AND id=app_private.context_capability() AND quote_id=app_private.public_quote_id());
CREATE POLICY cap_public_consume ON app.public_capabilities FOR UPDATE TO app_public_runtime USING(organization_id=app_private.context_org() AND id=app_private.context_capability() AND app_private.context_command()='AcceptQuote' AND app_private.capability_allows(quote_id,'ACCEPT_QUOTE')) WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND id=app_private.context_capability() AND action='ACCEPT_QUOTE' AND consumed_at IS NOT NULL AND revoked_at IS NULL AND expires_at>statement_timestamp());
CREATE POLICY acceptance_public_select ON app.quote_acceptances FOR SELECT TO app_public_runtime USING(organization_id=app_private.context_org() AND app_private.public_acceptance_owned(id));
CREATE POLICY acceptance_public_insert ON app.quote_acceptances FOR INSERT TO app_public_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.context_command()='AcceptQuote' AND provenance_source='PUBLIC_LINK' AND channel='PUBLIC_LINK' AND app_private.capability_allows(quote_id,'ACCEPT_QUOTE') AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.organization_id=quote_acceptances.organization_id AND q.id=quote_acceptances.quote_id AND q.series_id=quote_acceptances.series_id AND q.status='SENT' AND q.valid_until>statement_timestamp() AND q.snapshot_sha256=quote_acceptances.snapshot_sha256 AND q.presented_snapshot=quote_acceptances.presented_snapshot) AND EXISTS(SELECT 1 FROM app.quote_attachments a WHERE a.organization_id=quote_acceptances.organization_id AND a.quote_id=quote_acceptances.quote_id AND a.purpose='PDF' AND app_private.public_pdf_allows(a.stored_object_id)));
CREATE POLICY receipt_public_select ON app.command_receipts FOR SELECT TO app_public_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND principal_mode='PUBLIC_CAPABILITY' AND principal_key=app_private.context_capability()::text AND command_name='AcceptQuote' AND app_private.public_quote_id() IS NOT NULL);
CREATE POLICY receipt_public_insert ON app.command_receipts FOR INSERT TO app_public_runtime WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND principal_mode='PUBLIC_CAPABILITY' AND provenance_source='PUBLIC_LINK' AND principal_key=app_private.context_capability()::text AND command_name='AcceptQuote' AND app_private.context_command()='AcceptQuote' AND result_kind='quote_acceptance' AND app_private.public_acceptance_receipt_valid(result_ids,client_operation_id));
CREATE POLICY audit_public_insert ON app.audit_events FOR INSERT TO app_public_runtime WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND principal_mode='PUBLIC_CAPABILITY' AND provenance_source='PUBLIC_LINK' AND capability_id=app_private.context_capability() AND actor_user_id IS NULL AND system_operation IS NULL AND command_name='AcceptQuote' AND app_private.context_command()='AcceptQuote' AND target_kind='quote_acceptance' AND app_private.public_acceptance_owned(target_id) AND source='quote.accept_public' AND app_private.capability_allows(app_private.public_quote_id(),'ACCEPT_QUOTE') AND EXISTS(SELECT 1 FROM app.command_receipts r WHERE r.organization_id=audit_events.organization_id AND r.client_operation_id=audit_events.client_operation_id AND r.principal_mode='PUBLIC_CAPABILITY' AND r.principal_key=app_private.context_capability()::text AND r.command_name='AcceptQuote' AND r.result_ids[1]=audit_events.target_id));
CREATE POLICY object_public_select ON app.stored_objects FOR SELECT TO app_public_runtime USING(organization_id=app_private.context_org() AND app_private.public_pdf_allows(id));
CREATE POLICY link_public_select ON app.quote_attachments FOR SELECT TO app_public_runtime USING(organization_id=app_private.context_org() AND quote_id=app_private.public_quote_id() AND purpose='PDF' AND app_private.public_pdf_allows(stored_object_id));
ALTER TABLE app.command_receipts DROP CONSTRAINT command_receipts_principal_mode_ck,DROP CONSTRAINT command_receipts_provenance_ck;
ALTER TABLE app.command_receipts ADD CONSTRAINT command_receipts_principal_mode_ck CHECK(principal_mode IN ('USER','PUBLIC_CAPABILITY','SYSTEM')),ADD CONSTRAINT command_receipts_provenance_ck CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER'));
CREATE OR REPLACE FUNCTION app_private.guard_capability_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','revoked_at','consumed_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','revoked_at','consumed_at']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_CAPABILITY';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.revoked_at IS NOT NULL OR OLD.consumed_at IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_CAPABILITY_TRANSITION';END IF;
 IF app_private.context_mode()='USER' AND app_private.context_command()='RevokeCapability' AND NEW.revoked_at IS NOT NULL AND NEW.consumed_at IS NULL THEN NULL;
 ELSIF app_private.context_mode()='PUBLIC_CAPABILITY' AND app_private.context_command()='AcceptQuote' AND NEW.revoked_at IS NULL AND NEW.consumed_at IS NOT NULL AND NEW.action='ACCEPT_QUOTE' AND NEW.id=app_private.context_capability() AND EXISTS(SELECT 1 FROM app.quote_acceptances a WHERE a.organization_id=NEW.organization_id AND a.quote_id=NEW.quote_id AND app_private.public_acceptance_owned(a.id)) AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.organization_id=NEW.organization_id AND q.id=NEW.quote_id AND q.status='ACCEPTED') THEN NULL;
 ELSE RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_CAPABILITY_TRANSITION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;

CREATE OR REPLACE FUNCTION app_private.context_is_valid() RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog AS $f$
 SELECT app_private.context_org() IS NOT NULL AND app_private.context_command() IS NOT NULL AND CASE app_private.context_mode()
 WHEN 'USER' THEN session_user='app_user_runtime' AND app_private.context_user() IS NOT NULL AND app_private.context_capability() IS NULL AND app_private.context_system_operation() IS NULL AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL
 WHEN 'SYSTEM' THEN session_user='app_system_runtime' AND app_private.context_user() IS NULL AND app_private.context_capability() IS NULL AND(
 (app_private.context_system_operation()='PLATFORM_ACCESS' AND app_private.context_command()='SetAdministrativeAccess' AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL)
 OR(app_private.context_system_operation() IN ('OUTBOX_DELIVER','PDF') AND app_private.context_claim_id() IS NOT NULL AND pg_catalog.pg_input_is_valid(app_private.context_claim_token(),'uuid') AND app_private.context_claim_generation()>0 AND((app_private.context_system_operation()='OUTBOX_DELIVER' AND app_private.context_command() IN ('ReadClaimedOutbox','FinalizeOutbox')) OR(app_private.context_system_operation()='PDF' AND app_private.context_command() IN ('ReadQuotePdf','ReserveQuotePdf','FinalizeQuotePdf')))))
 WHEN 'PUBLIC_CAPABILITY' THEN session_user='app_public_runtime' AND app_private.context_user() IS NULL AND app_private.context_capability() IS NOT NULL AND app_private.context_system_operation() IS NULL AND app_private.context_claim_id() IS NULL AND app_private.context_claim_token() IS NULL AND app_private.context_claim_generation() IS NULL AND app_private.context_command() IN ('ResolvePresentedQuoteCapability','AcceptQuote')
 ELSE false END
$f$;
CREATE OR REPLACE FUNCTION app_private.lookup_command_result(p_client_operation_id uuid)
RETURNS TABLE(request_hash bytea, result_kind text, result_ids uuid[])
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $function$
  SELECT receipt.request_hash, receipt.result_kind, receipt.result_ids
  FROM app.command_receipts AS receipt
  WHERE receipt.organization_id = app_private.context_org()
    AND receipt.command_name = app_private.context_command()
    AND receipt.client_operation_id = p_client_operation_id
    AND (
      (
        app_private.context_mode() = 'USER'
        AND receipt.principal_mode = 'USER'
        AND receipt.principal_key = app_private.context_user()::text
      )
      OR (app_private.context_mode()='PUBLIC_CAPABILITY' AND receipt.principal_mode='PUBLIC_CAPABILITY' AND receipt.principal_key=app_private.context_capability()::text)
      OR (
        app_private.context_mode() = 'SYSTEM'
        AND receipt.principal_mode = 'SYSTEM'
        AND receipt.principal_key = app_private.context_system_operation()
      )
    )
  LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION app_private.append_audit(
  p_id uuid,
  p_target_kind text,
  p_target_id uuid,
  p_source text,
  p_before_summary jsonb,
  p_after_summary jsonb,
  p_reason text,
  p_retention_policy_id uuid,
  p_correlation_id uuid,
  p_client_operation_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  INSERT INTO app.audit_events (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    principal_mode, actor_user_id, system_operation, command_name, target_kind,
    target_id, occurred_at, source, before_summary, after_summary, reason,
    retention_policy_id,capability_id
  ) VALUES (
    p_id, app_private.context_org(),
    CASE app_private.context_mode() WHEN 'USER' THEN 'USER_ENTRY' WHEN 'PUBLIC_CAPABILITY' THEN 'PUBLIC_LINK' ELSE 'SYSTEM' END,
    p_correlation_id, p_client_operation_id, app_private.context_mode(),
    app_private.context_user(), app_private.context_system_operation(),
    app_private.context_command(), p_target_kind, p_target_id,
    transaction_timestamp(), p_source, p_before_summary, p_after_summary, p_reason,
    p_retention_policy_id,app_private.context_capability()
  );
  RETURN p_id;
END
$function$;

CREATE OR REPLACE FUNCTION app_private.record_command_result(
  p_id uuid,
  p_client_operation_id uuid,
  p_request_hash bytea,
  p_result_kind text,
  p_result_ids uuid[],
  p_correlation_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  mode text := app_private.context_mode();
BEGIN
  INSERT INTO app.command_receipts (
    id, organization_id, provenance_source, correlation_id, client_operation_id,
    principal_mode, principal_key, command_name, request_hash, result_kind,
    result_ids, completed_at
  ) VALUES (
    p_id, app_private.context_org(),
    CASE mode WHEN 'USER' THEN 'USER_ENTRY' WHEN 'PUBLIC_CAPABILITY' THEN 'PUBLIC_LINK' ELSE 'SYSTEM' END,
    p_correlation_id, p_client_operation_id, mode,
    CASE mode
      WHEN 'USER' THEN app_private.context_user()::text
      WHEN 'PUBLIC_CAPABILITY' THEN app_private.context_capability()::text
      WHEN 'SYSTEM' THEN app_private.context_system_operation()
    END,
    app_private.context_command(), p_request_hash, p_result_kind, p_result_ids,
    transaction_timestamp()
  );
  RETURN p_id;
END
$function$;

GRANT EXECUTE ON FUNCTION app_private.lookup_command_result(uuid),app_private.record_command_result(uuid,uuid,bytea,text,uuid[],uuid),app_private.append_audit(uuid,text,uuid,text,jsonb,jsonb,text,uuid,uuid,uuid) TO app_public_runtime;
RESET ROLE;
GRANT EXECUTE ON FUNCTION app_private.organization_is_operational() TO app_public_runtime;
ALTER FUNCTION app_private.resolve_quote_capability(bytea) OWNER TO app_bootstrap;
ALTER FUNCTION app_private.lock_quote_series_for_public_acceptance() OWNER TO app_row_locker;
ALTER FUNCTION app_private.public_quote_id() OWNER TO app_authz_reader;
ALTER FUNCTION app_private.capability_allows(uuid,text) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.public_acceptance_owned(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.public_acceptance_receipt_valid(uuid[],uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.public_audit_policy() OWNER TO app_authz_reader;
ALTER FUNCTION app_private.public_pdf_allows(uuid) OWNER TO app_authz_reader;
COMMIT;
