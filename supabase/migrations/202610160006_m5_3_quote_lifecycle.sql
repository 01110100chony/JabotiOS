BEGIN;
SET LOCAL ROLE app_migrator;
CREATE OR REPLACE FUNCTION app_private.guard_quotes_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE cmd text=app_private.context_command();
BEGIN
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.status='DRAFT' AND NEW.status='DRAFT' THEN
  IF(to_jsonb(NEW)-ARRAY['version','updated_at','terms','customer_name_snapshot','customer_document_snapshot','customer_address_snapshot','template_version','total_minor','valid_until']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','terms','customer_name_snapshot','customer_document_snapshot','customer_address_snapshot','template_version','total_minor','valid_until']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_QUOTE_FIELD';END IF;
 ELSIF OLD.status='DRAFT' AND NEW.status='SENT' AND cmd='SendQuote' THEN
  IF(to_jsonb(NEW)-ARRAY['version','updated_at','status','sent_at','valid_until','presented_snapshot','snapshot_sha256']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','status','sent_at','valid_until','presented_snapshot','snapshot_sha256']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_QUOTE_FIELD';END IF;
  IF NOT EXISTS(SELECT 1 FROM app.quote_items i WHERE i.organization_id=OLD.organization_id AND i.quote_id=OLD.id) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='QUOTE_REQUIRES_ITEMS';END IF;
 ELSIF OLD.status='SENT' AND((NEW.status='SUPERSEDED' AND cmd='SendQuote') OR(NEW.status='REJECTED' AND cmd='RejectQuote') OR(NEW.status='CANCELLED' AND cmd='CancelQuote') OR(NEW.status='ACCEPTED' AND cmd='AcceptQuote')) THEN
  IF(to_jsonb(NEW)-ARRAY['version','updated_at','status','rejected_at','cancelled_at','superseded_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','status','rejected_at','cancelled_at','superseded_at']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='SEALED_QUOTE';END IF;
  IF NEW.status='ACCEPTED' AND NOT EXISTS(SELECT 1 FROM app.quote_acceptances a WHERE a.organization_id=NEW.organization_id AND a.quote_id=NEW.id AND a.snapshot_sha256=NEW.snapshot_sha256 AND a.presented_snapshot=NEW.presented_snapshot) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='ACCEPTANCE_REQUIRED';END IF;
 ELSE RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_QUOTE_TRANSITION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
ALTER TABLE app.quotes ADD CONSTRAINT quote_terminal_shape CHECK(
 (status='REJECTED')=(rejected_at IS NOT NULL) AND(status='CANCELLED')=(cancelled_at IS NOT NULL) AND(status='SUPERSEDED')=(superseded_at IS NOT NULL));
DROP POLICY quotes_update ON app.quotes;
CREATE POLICY quotes_update ON app.quotes FOR UPDATE TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND(status='DRAFT' OR(status='SENT' AND app_private.context_command() IN ('SendQuote','RejectQuote','CancelQuote','AcceptQuote')))) WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational());
GRANT INSERT ON app.quote_acceptances TO app_user_runtime;
CREATE POLICY acceptance_insert ON app.quote_acceptances FOR INSERT TO app_user_runtime WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command()='AcceptQuote' AND channel='MANUAL' AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.organization_id=quote_acceptances.organization_id AND q.id=quote_id AND q.series_id=quote_acceptances.series_id AND q.status='SENT' AND q.valid_until>statement_timestamp() AND q.snapshot_sha256=quote_acceptances.snapshot_sha256 AND q.presented_snapshot=quote_acceptances.presented_snapshot));
CREATE POLICY organization_quote_lifecycle_select ON app.organizations FOR SELECT TO app_row_locker USING(app_private.context_is_valid() AND id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command() IN ('SendQuote','RejectQuote','CancelQuote','AcceptQuote'));
CREATE POLICY organization_quote_lifecycle_update ON app.organizations FOR UPDATE TO app_row_locker USING(app_private.context_is_valid() AND id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command() IN ('SendQuote','RejectQuote','CancelQuote','AcceptQuote')) WITH CHECK(id=app_private.context_org());
CREATE POLICY outbox_quote_insert ON app.outbox_messages FOR INSERT TO app_user_runtime WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command()='SendQuote' AND message_type='QUOTE_PDF' AND payload_version=1 AND status='READY' AND attempts=0 AND retry_limit=8 AND claim_generation=0);
COMMIT;
