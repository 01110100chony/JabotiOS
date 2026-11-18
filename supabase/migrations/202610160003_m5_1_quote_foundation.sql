BEGIN;
SET LOCAL ROLE app_migrator;
CREATE TABLE app.quote_series (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 customer_id uuid NOT NULL,service_request_id uuid,public_number text NOT NULL CHECK(length(btrim(public_number)) BETWEEN 1 AND 512),
 UNIQUE(organization_id,id),UNIQUE(organization_id,public_number),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,customer_id) REFERENCES app.customers(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,service_request_id) REFERENCES app.service_requests(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CHECK(isfinite(created_at) AND isfinite(updated_at))
);
CREATE UNIQUE INDEX quote_series_request_uk ON app.quote_series(organization_id,service_request_id) WHERE service_request_id IS NOT NULL;
CREATE INDEX quote_series_customer_idx ON app.quote_series(organization_id,customer_id);
CREATE TABLE app.quotes (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 series_id uuid NOT NULL,revision_no integer NOT NULL CHECK(revision_no>0),supersedes_id uuid,
 status text NOT NULL CHECK(status IN ('DRAFT','SENT','ACCEPTED','REJECTED','SUPERSEDED','CANCELLED')),
 currency char(3) NOT NULL CHECK(currency='BRL'),total_minor bigint NOT NULL CHECK(total_minor BETWEEN 0 AND 9000000000000000),
 terms text NOT NULL CHECK(length(terms)<=10000),customer_name_snapshot text NOT NULL CHECK(length(btrim(customer_name_snapshot)) BETWEEN 1 AND 200),
 customer_document_snapshot text CHECK(customer_document_snapshot IS NULL OR length(customer_document_snapshot)<=512),
 customer_address_snapshot text CHECK(customer_address_snapshot IS NULL OR length(customer_address_snapshot)<=10000),
 template_version text NOT NULL CHECK(length(btrim(template_version)) BETWEEN 1 AND 200),
 presented_snapshot jsonb,snapshot_sha256 bytea CHECK(snapshot_sha256 IS NULL OR octet_length(snapshot_sha256)=32),
 sent_at timestamptz,valid_until timestamptz,rejected_at timestamptz,cancelled_at timestamptz,superseded_at timestamptz,
 UNIQUE(organization_id,id),UNIQUE(organization_id,series_id,revision_no),UNIQUE(organization_id,series_id,id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,series_id) REFERENCES app.quote_series(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,series_id,supersedes_id) REFERENCES app.quotes(organization_id,series_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK((status='DRAFT' AND sent_at IS NULL AND snapshot_sha256 IS NULL AND presented_snapshot IS NULL)
 OR(status<>'DRAFT' AND sent_at IS NOT NULL AND snapshot_sha256 IS NOT NULL AND presented_snapshot IS NOT NULL AND valid_until IS NOT NULL AND valid_until>sent_at)),
 CHECK(isfinite(created_at) AND isfinite(updated_at)),
 CHECK((sent_at IS NULL OR isfinite(sent_at)) AND (valid_until IS NULL OR isfinite(valid_until)) AND (rejected_at IS NULL OR isfinite(rejected_at)) AND (cancelled_at IS NULL OR isfinite(cancelled_at)) AND (superseded_at IS NULL OR isfinite(superseded_at)))
);
CREATE UNIQUE INDEX quotes_one_sent_uk ON app.quotes(organization_id,series_id) WHERE status='SENT';
CREATE INDEX quotes_status_idx ON app.quotes(organization_id,status,created_at,id);
CREATE INDEX quotes_series_sent_idx ON app.quotes(organization_id,series_id,sent_at,id);
CREATE INDEX quotes_supersedes_idx ON app.quotes(organization_id,supersedes_id);
CREATE TABLE app.quote_items (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 quote_id uuid NOT NULL,position integer NOT NULL CHECK(position>0),catalog_item_id uuid,
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 10000),unit text NOT NULL CHECK(length(btrim(unit)) BETWEEN 1 AND 200),quantity_scale smallint NOT NULL CHECK(quantity_scale BETWEEN 0 AND 6),
 quantity numeric(18,6) NOT NULL CHECK(quantity>0 AND quantity NOT IN ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)),
 unit_price_minor bigint NOT NULL CHECK(unit_price_minor BETWEEN 0 AND 9000000000000000),discount_minor bigint NOT NULL CHECK(discount_minor BETWEEN 0 AND 9000000000000000),
 line_total_minor bigint NOT NULL CHECK(line_total_minor BETWEEN 0 AND 9000000000000000),currency char(3) NOT NULL CHECK(currency='BRL'),
 UNIQUE(organization_id,id),UNIQUE(organization_id,quote_id,position),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,quote_id) REFERENCES app.quotes(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,catalog_item_id) REFERENCES app.catalog_items(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(quantity=trunc(quantity,quantity_scale)),CHECK(line_total_minor::numeric=round(quantity*unit_price_minor)-discount_minor),
 CHECK(isfinite(created_at) AND isfinite(updated_at))
);
CREATE INDEX quote_items_catalog_idx ON app.quote_items(organization_id,catalog_item_id);
CREATE TABLE app.quote_acceptances (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 series_id uuid NOT NULL,quote_id uuid NOT NULL,accepted_at timestamptz NOT NULL,channel text NOT NULL CHECK(channel IN ('MANUAL','PUBLIC_LINK')),
 acceptor_name text NOT NULL CHECK(length(btrim(acceptor_name)) BETWEEN 1 AND 200),acceptor_reference text CHECK(acceptor_reference IS NULL OR length(acceptor_reference)<=512),
 snapshot_sha256 bytea NOT NULL CHECK(octet_length(snapshot_sha256)=32),presented_snapshot jsonb NOT NULL,
 UNIQUE(organization_id,id),UNIQUE(organization_id,series_id),UNIQUE(organization_id,quote_id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,series_id) REFERENCES app.quote_series(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,series_id,quote_id) REFERENCES app.quotes(organization_id,series_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND isfinite(accepted_at))
);
CREATE TABLE app.public_capabilities (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),
 correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 quote_id uuid NOT NULL,token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),action text NOT NULL CHECK(action IN ('VIEW_QUOTE','ACCEPT_QUOTE')),
 expires_at timestamptz NOT NULL,revoked_at timestamptz,consumed_at timestamptz,
 UNIQUE(organization_id,id),
 FOREIGN KEY(organization_id) REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,quote_id) REFERENCES app.quotes(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND isfinite(expires_at)),CHECK(revoked_at IS NULL OR isfinite(revoked_at)),CHECK(consumed_at IS NULL OR isfinite(consumed_at))
);
CREATE INDEX capabilities_quote_expiry_idx ON app.public_capabilities(organization_id,quote_id,expires_at);
ALTER TABLE app.service_requests ADD COLUMN converted_series_id uuid,ADD COLUMN converted_at timestamptz;
ALTER TABLE app.service_requests ADD CONSTRAINT service_requests_series_fk FOREIGN KEY(organization_id,converted_series_id) REFERENCES app.quote_series(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE app.service_requests DROP CONSTRAINT service_requests_status_ck;
ALTER TABLE app.service_requests ADD CONSTRAINT service_requests_status_ck CHECK(status IN ('OPEN','QUALIFIED','CONVERTED','CLOSED')),
 ADD CONSTRAINT service_requests_conversion_ck CHECK((status='CONVERTED' AND converted_series_id IS NOT NULL AND converted_at IS NOT NULL) OR(status<>'CONVERTED' AND converted_series_id IS NULL AND converted_at IS NULL)),
 ADD CONSTRAINT service_requests_converted_finite_ck CHECK(converted_at IS NULL OR isfinite(converted_at));
CREATE INDEX service_requests_series_idx ON app.service_requests(organization_id,converted_series_id);
GRANT UPDATE(converted_series_id,converted_at) ON app.service_requests TO app_user_runtime;
ALTER TABLE app.audit_events ADD COLUMN capability_id uuid;
ALTER TABLE app.audit_events DROP CONSTRAINT audit_events_provenance_ck;
ALTER TABLE app.audit_events ADD CONSTRAINT audit_events_provenance_ck CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER'));
ALTER TABLE app.audit_events ADD CONSTRAINT audit_capability_fk FOREIGN KEY(organization_id,capability_id) REFERENCES app.public_capabilities(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE INDEX audit_capability_idx ON app.audit_events(organization_id,capability_id);
ALTER TABLE app.audit_events DROP CONSTRAINT audit_events_principal_mode_ck,DROP CONSTRAINT audit_events_actor_ck;
ALTER TABLE app.audit_events ADD CONSTRAINT audit_events_principal_mode_ck CHECK(principal_mode IN ('USER','PUBLIC_CAPABILITY','SYSTEM')),
 ADD CONSTRAINT audit_events_actor_ck CHECK((principal_mode='USER' AND actor_user_id IS NOT NULL AND capability_id IS NULL AND system_operation IS NULL) OR(principal_mode='PUBLIC_CAPABILITY' AND actor_user_id IS NULL AND capability_id IS NOT NULL AND system_operation IS NULL) OR(principal_mode='SYSTEM' AND actor_user_id IS NULL AND capability_id IS NULL AND system_operation IS NOT NULL));

CREATE FUNCTION app_private.guard_quote_series_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['version','updated_at','customer_id']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','customer_id']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_QUOTE_SERIES';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF NEW.customer_id IS DISTINCT FROM OLD.customer_id AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.organization_id=OLD.organization_id AND q.series_id=OLD.id AND q.sent_at IS NOT NULL) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='SEALED_QUOTE_SERIES';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.guard_quotes_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['version','updated_at','terms','customer_name_snapshot','customer_document_snapshot','customer_address_snapshot','template_version','total_minor','valid_until']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','terms','customer_name_snapshot','customer_document_snapshot','customer_address_snapshot','template_version','total_minor','valid_until']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_QUOTE_FIELD';END IF;
 IF OLD.status<>'DRAFT' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='QUOTE_NOT_DRAFT';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.guard_quote_item_change() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE parent_status text;
BEGIN
 SELECT q.status INTO parent_status FROM app.quotes q WHERE q.organization_id=OLD.organization_id AND q.id=OLD.quote_id;
 IF parent_status IS DISTINCT FROM 'DRAFT' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='QUOTE_NOT_DRAFT';END IF;
 IF TG_OP='DELETE' THEN
  IF app_private.context_command() IS DISTINCT FROM 'RemoveDraftQuoteItem' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_QUOTE_ITEM_COMMAND';END IF;
  RETURN OLD;
 END IF;
 IF (to_jsonb(NEW)-ARRAY['version','updated_at','position','catalog_item_id','description','unit','quantity_scale','quantity','unit_price_minor','discount_minor','line_total_minor']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','position','catalog_item_id','description','unit','quantity_scale','quantity','unit_price_minor','discount_minor','line_total_minor']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_QUOTE_ITEM';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.guard_capability_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['version','updated_at','revoked_at','consumed_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','revoked_at','consumed_at']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_CAPABILITY';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.consumed_at IS DISTINCT FROM OLD.consumed_at OR app_private.context_command() IS DISTINCT FROM 'RevokeCapability' THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_CAPABILITY_TRANSITION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE OR REPLACE FUNCTION app_private.guard_service_requests_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['version','updated_at','customer_id','description','status','qualified_at','closed_at','converted_at','converted_series_id']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','customer_id','description','status','qualified_at','closed_at','converted_at','converted_series_id']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='immutable service request field';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='stale service request version';END IF;
 IF OLD.status IN ('CONVERTED','CLOSED') THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='cannot modify closed or converted service request';END IF;
 IF (OLD.status='OPEN' AND NEW.status NOT IN ('OPEN','QUALIFIED','CLOSED')) OR (OLD.status='QUALIFIED' AND NEW.status NOT IN ('QUALIFIED','CONVERTED','CLOSED')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='invalid service request transition';END IF;
 IF NEW.status='CONVERTED' AND app_private.context_command() IS DISTINCT FROM 'ConvertRequest' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_CONVERSION_COMMAND';END IF;
 IF NEW.status='QUALIFIED' AND OLD.status='OPEN' THEN NEW.qualified_at=coalesce(NEW.qualified_at,transaction_timestamp());END IF;
 IF NEW.status='CLOSED' THEN NEW.closed_at=coalesce(NEW.closed_at,transaction_timestamp());END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.quote_series_requires_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 PERFORM s.id FROM app.quote_series s WHERE s.organization_id=NEW.organization_id AND s.id=NEW.id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM app.quotes q WHERE q.organization_id=NEW.organization_id AND q.series_id=NEW.id) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='QUOTE_SERIES_REQUIRES_REVISION';END IF;
 RETURN NULL;
END $f$;
CREATE CONSTRAINT TRIGGER quote_series_min_revision AFTER INSERT OR UPDATE ON app.quote_series DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.quote_series_requires_revision();
CREATE TRIGGER series_guard BEFORE UPDATE ON app.quote_series FOR EACH ROW EXECUTE FUNCTION app_private.guard_quote_series_update();
CREATE TRIGGER series_no_delete BEFORE DELETE ON app.quote_series FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER quotes_guard BEFORE UPDATE ON app.quotes FOR EACH ROW EXECUTE FUNCTION app_private.guard_quotes_update();
CREATE TRIGGER quotes_no_delete BEFORE DELETE ON app.quotes FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER quote_items_guard BEFORE UPDATE OR DELETE ON app.quote_items FOR EACH ROW EXECUTE FUNCTION app_private.guard_quote_item_change();
CREATE TRIGGER acceptance_no_change BEFORE UPDATE OR DELETE ON app.quote_acceptances FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE TRIGGER capability_guard BEFORE UPDATE ON app.public_capabilities FOR EACH ROW EXECUTE FUNCTION app_private.guard_capability_update();
CREATE TRIGGER capability_no_delete BEFORE DELETE ON app.public_capabilities FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
REVOKE ALL ON FUNCTION app_private.guard_quote_series_update(),app_private.guard_quotes_update(),app_private.guard_quote_item_change(),app_private.guard_capability_update(),app_private.quote_series_requires_revision() FROM PUBLIC;

ALTER TABLE app.quote_series ENABLE ROW LEVEL SECURITY;ALTER TABLE app.quote_series FORCE ROW LEVEL SECURITY;
ALTER TABLE app.quotes ENABLE ROW LEVEL SECURITY;ALTER TABLE app.quotes FORCE ROW LEVEL SECURITY;
ALTER TABLE app.quote_items ENABLE ROW LEVEL SECURITY;ALTER TABLE app.quote_items FORCE ROW LEVEL SECURITY;
ALTER TABLE app.quote_acceptances ENABLE ROW LEVEL SECURITY;ALTER TABLE app.quote_acceptances FORCE ROW LEVEL SECURITY;
ALTER TABLE app.public_capabilities ENABLE ROW LEVEL SECURITY;ALTER TABLE app.public_capabilities FORCE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON app.quote_series,app.quotes,app.quote_items,app.public_capabilities TO app_user_runtime;
GRANT DELETE ON app.quote_items TO app_user_runtime;
GRANT SELECT ON app.quote_acceptances TO app_user_runtime;
CREATE POLICY series_select ON app.quote_series FOR SELECT TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational());
CREATE POLICY series_insert ON app.quote_series FOR INSERT TO app_user_runtime WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command() IN ('CreateQuoteSeries','ConvertRequest'));
CREATE POLICY series_update ON app.quote_series FOR UPDATE TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational()) WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational());
CREATE POLICY quotes_select ON app.quotes FOR SELECT TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational());
CREATE POLICY quotes_insert ON app.quotes FOR INSERT TO app_user_runtime WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND status='DRAFT' AND app_private.context_command() IN ('CreateQuoteSeries','CreateQuoteRevision','ConvertRequest'));
CREATE POLICY quotes_update ON app.quotes FOR UPDATE TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND status='DRAFT') WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND status='DRAFT');
CREATE POLICY items_select ON app.quote_items FOR SELECT TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational());
CREATE POLICY items_insert ON app.quote_items FOR INSERT TO app_user_runtime WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command() IN ('AddQuoteItem','CreateQuoteRevision') AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.id=quote_id AND q.organization_id=quote_items.organization_id AND q.status='DRAFT'));
CREATE POLICY items_update ON app.quote_items FOR UPDATE TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command()='EditQuoteItem' AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.id=quote_id AND q.organization_id=quote_items.organization_id AND q.status='DRAFT')) WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.id=quote_id AND q.organization_id=quote_items.organization_id AND q.status='DRAFT'));
CREATE POLICY items_delete ON app.quote_items FOR DELETE TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command()='RemoveDraftQuoteItem' AND EXISTS(SELECT 1 FROM app.quotes q WHERE q.id=quote_id AND q.organization_id=quote_items.organization_id AND q.status='DRAFT'));
CREATE POLICY acceptance_select ON app.quote_acceptances FOR SELECT TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational());
CREATE POLICY cap_select ON app.public_capabilities FOR SELECT TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational());
CREATE POLICY cap_insert ON app.public_capabilities FOR INSERT TO app_user_runtime WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command()='IssueQuoteCapability' AND revoked_at IS NULL AND consumed_at IS NULL);
CREATE POLICY cap_update ON app.public_capabilities FOR UPDATE TO app_user_runtime USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command()='RevokeCapability') WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational());
CREATE POLICY org_quote_lock_select ON app.organizations FOR SELECT TO app_row_locker USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command() IN ('CreateQuoteSeries','CreateQuoteRevision','EditDraftQuote','AddQuoteItem','EditQuoteItem','RemoveDraftQuoteItem','IssueQuoteCapability','RevokeCapability','ConvertRequest'));
CREATE POLICY org_quote_lock_update ON app.organizations FOR UPDATE TO app_row_locker USING(app_private.context_is_valid() AND organization_id=app_private.context_org() AND app_private.active_role() IN ('OWNER','MANAGER') AND app_private.organization_is_operational() AND app_private.context_command() IN ('CreateQuoteSeries','CreateQuoteRevision','EditDraftQuote','AddQuoteItem','EditQuoteItem','RemoveDraftQuoteItem','IssueQuoteCapability','RevokeCapability','ConvertRequest')) WITH CHECK(app_private.context_is_valid() AND organization_id=app_private.context_org());
COMMIT;
