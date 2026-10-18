BEGIN;
SET LOCAL ROLE app_migrator;
CREATE TABLE app.production_orders (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 customer_id uuid NOT NULL,public_number text NOT NULL,title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 256),
 status text NOT NULL CHECK(status IN ('DRAFT','READY','IN_PROGRESS','ON_HOLD','READY_FOR_DELIVERY','DELIVERED','CANCELLED')),
 due_date date NOT NULL CHECK(isfinite(due_date)),source_request_id uuid,template_version text NOT NULL CHECK(length(btrim(template_version)) BETWEEN 1 AND 128),
 ready_at timestamptz,started_at timestamptz,ready_for_delivery_at timestamptz,delivered_at timestamptz,cancelled_at timestamptz,
 UNIQUE(organization_id,id),UNIQUE(organization_id,public_number),UNIQUE(organization_id,customer_id,id),
 FOREIGN KEY(organization_id,customer_id) REFERENCES app.customers(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,source_request_id) REFERENCES app.service_requests(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CHECK(status IN ('DRAFT','CANCELLED') OR ready_at IS NOT NULL),
 CHECK(status NOT IN ('IN_PROGRESS','ON_HOLD','READY_FOR_DELIVERY','DELIVERED') OR started_at IS NOT NULL),
 CHECK((status IN ('READY_FOR_DELIVERY','DELIVERED'))=(ready_for_delivery_at IS NOT NULL)),
 CHECK((status='DELIVERED')=(delivered_at IS NOT NULL)),CHECK((status='CANCELLED')=(cancelled_at IS NOT NULL)),
 CHECK(ready_at IS NULL OR started_at IS NULL OR ready_at<=started_at),CHECK(started_at IS NULL OR ready_for_delivery_at IS NULL OR started_at<=ready_for_delivery_at),
 CHECK(ready_for_delivery_at IS NULL OR delivered_at IS NULL OR ready_for_delivery_at<=delivered_at),
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND(ready_at IS NULL OR isfinite(ready_at)) AND(started_at IS NULL OR isfinite(started_at)) AND(ready_for_delivery_at IS NULL OR isfinite(ready_for_delivery_at)) AND(delivered_at IS NULL OR isfinite(delivered_at)) AND(cancelled_at IS NULL OR isfinite(cancelled_at)))
);
CREATE INDEX production_order_board_idx ON app.production_orders(organization_id,status,due_date,id);
CREATE INDEX production_order_customer_idx ON app.production_orders(organization_id,customer_id);
CREATE INDEX production_order_request_idx ON app.production_orders(organization_id,source_request_id);
CREATE TABLE app.production_items (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 order_id uuid NOT NULL,position integer NOT NULL CHECK(position>0),description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 512),unit text NOT NULL CHECK(length(btrim(unit)) BETWEEN 1 AND 32),quantity_scale smallint NOT NULL CHECK(quantity_scale BETWEEN 0 AND 6),
 planned_quantity numeric(18,6) NOT NULL CHECK(planned_quantity>0 AND planned_quantity<>'NaN'::numeric AND planned_quantity=trunc(planned_quantity,quantity_scale)),
 UNIQUE(organization_id,id),UNIQUE(organization_id,order_id,id),UNIQUE(organization_id,order_id,position),
 FOREIGN KEY(organization_id,order_id) REFERENCES app.production_orders(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE TABLE app.production_operations (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 version bigint NOT NULL DEFAULT 1 CHECK(version>0),updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 order_id uuid NOT NULL,sequence_no integer NOT NULL CHECK(sequence_no>0),name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 256),required boolean NOT NULL,status text NOT NULL CHECK(status IN ('PENDING','IN_PROGRESS','COMPLETED','SKIPPED')),
 responsible_membership_id uuid,external_executor_label text CHECK(length(btrim(external_executor_label)) BETWEEN 1 AND 256),started_at timestamptz,completed_at timestamptz,skipped_at timestamptz,skip_reason text,skip_effect text,
 UNIQUE(organization_id,id),UNIQUE(organization_id,order_id,id),UNIQUE(organization_id,order_id,sequence_no),
 FOREIGN KEY(organization_id,order_id) REFERENCES app.production_orders(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,responsible_membership_id) REFERENCES app.memberships(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(status<>'IN_PROGRESS' OR(started_at IS NOT NULL AND responsible_membership_id IS NOT NULL)),CHECK((status='COMPLETED')=(completed_at IS NOT NULL)),CHECK(status<>'COMPLETED' OR(started_at IS NOT NULL AND started_at<=completed_at)),
 CHECK((status='SKIPPED')=(skipped_at IS NOT NULL)),CHECK((status='SKIPPED')=(skip_reason IS NOT NULL)),CHECK((status='SKIPPED')=(skip_effect IS NOT NULL)),CHECK(skip_reason IS NULL OR length(btrim(skip_reason)) BETWEEN 1 AND 1000),CHECK(skip_effect IS NULL OR skip_effect='BYPASS_NO_OUTPUT'),CHECK(status NOT IN ('PENDING','SKIPPED') OR started_at IS NULL),
 CHECK(isfinite(created_at) AND isfinite(updated_at) AND(started_at IS NULL OR isfinite(started_at)) AND(completed_at IS NULL OR isfinite(completed_at)) AND(skipped_at IS NULL OR isfinite(skipped_at)))
);
CREATE INDEX production_operation_member_idx ON app.production_operations(organization_id,responsible_membership_id);
CREATE TABLE app.production_quantity_events (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 order_id uuid NOT NULL,item_id uuid NOT NULL,operation_id uuid NOT NULL,unit text NOT NULL,kind text NOT NULL CHECK(kind IN ('GOOD','LOSS','REWORK_OPEN','REWORK_PASS','REWORK_RESOLVE','FINAL_LOSS','DELIVERY','SCOPE_REDUCTION','COMPENSATION')),
 quantity numeric(18,6) NOT NULL CHECK(quantity>0 AND quantity<>'NaN'::numeric),occurred_at timestamptz NOT NULL,original_event_id uuid,reason text,
 UNIQUE(organization_id,id),UNIQUE(organization_id,order_id,item_id,operation_id,id),
 FOREIGN KEY(organization_id,order_id) REFERENCES app.production_orders(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,order_id,item_id) REFERENCES app.production_items(organization_id,order_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,order_id,operation_id) REFERENCES app.production_operations(organization_id,order_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,order_id,item_id,operation_id,original_event_id) REFERENCES app.production_quantity_events(organization_id,order_id,item_id,operation_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK((kind='COMPENSATION')=(original_event_id IS NOT NULL)),CHECK(id IS DISTINCT FROM original_event_id),CHECK(kind NOT IN ('COMPENSATION','FINAL_LOSS','SCOPE_REDUCTION') OR length(btrim(reason))>0 AND reason IS NOT NULL),CHECK(reason IS NULL OR length(reason)<=1000),CHECK(isfinite(created_at) AND isfinite(occurred_at))
);
CREATE INDEX production_event_grain_idx ON app.production_quantity_events(organization_id,order_id,item_id,operation_id,occurred_at,id);
CREATE INDEX production_event_original_idx ON app.production_quantity_events(organization_id,order_id,item_id,operation_id,original_event_id);
CREATE TABLE app.production_order_attachments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 order_id uuid NOT NULL,stored_object_id uuid NOT NULL,purpose text NOT NULL CHECK(purpose IN ('PDF','EVIDENCE','REFERENCE')),attached_at timestamptz NOT NULL DEFAULT transaction_timestamp(),UNIQUE(organization_id,id),UNIQUE(organization_id,stored_object_id),
 FOREIGN KEY(organization_id,order_id) REFERENCES app.production_orders(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,stored_object_id) REFERENCES app.stored_objects(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,CHECK(isfinite(created_at) AND isfinite(attached_at))
);
CREATE INDEX production_order_attachment_parent_idx ON app.production_order_attachments(organization_id,order_id);
CREATE TABLE app.production_operation_attachments (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL REFERENCES app.organizations(id) ON UPDATE RESTRICT ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),provenance_source text NOT NULL CHECK(provenance_source IN ('USER_ENTRY','IMPORT','PUBLIC_LINK','SYSTEM','PROVIDER')),correlation_id uuid NOT NULL,client_operation_id uuid NOT NULL,
 operation_id uuid NOT NULL,stored_object_id uuid NOT NULL,purpose text NOT NULL CHECK(purpose IN ('PDF','EVIDENCE','REFERENCE')),attached_at timestamptz NOT NULL DEFAULT transaction_timestamp(),UNIQUE(organization_id,id),UNIQUE(organization_id,stored_object_id),
 FOREIGN KEY(organization_id,operation_id) REFERENCES app.production_operations(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(organization_id,stored_object_id) REFERENCES app.stored_objects(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,CHECK(isfinite(created_at) AND isfinite(attached_at))
);
CREATE INDEX production_operation_attachment_parent_idx ON app.production_operation_attachments(organization_id,operation_id);
-- Close only the conversion prefix owned by M7; recurrence remains M13.
ALTER TABLE app.service_requests ADD COLUMN converted_order_id uuid,
 ADD CONSTRAINT requests_order_fk FOREIGN KEY(organization_id,converted_order_id) REFERENCES app.production_orders(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE app.service_requests DROP CONSTRAINT service_requests_conversion_ck;
ALTER TABLE app.service_requests ADD CONSTRAINT service_requests_conversion_ck CHECK((status='CONVERTED' AND converted_at IS NOT NULL AND num_nonnulls(converted_series_id,converted_job_id,converted_order_id)=1) OR(status<>'CONVERTED' AND converted_at IS NULL AND num_nonnulls(converted_series_id,converted_job_id,converted_order_id)=0));
GRANT UPDATE(converted_order_id) ON app.service_requests TO app_user_runtime;
CREATE INDEX requests_order_idx ON app.service_requests(organization_id,converted_order_id);
ALTER TABLE app.quote_acceptances ADD COLUMN converted_order_id uuid,
 ADD CONSTRAINT acceptance_order_fk FOREIGN KEY(organization_id,converted_order_id) REFERENCES app.production_orders(organization_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE app.quote_acceptances DROP CONSTRAINT acceptance_conversion_ck;
ALTER TABLE app.quote_acceptances ADD CONSTRAINT acceptance_conversion_ck CHECK((converted_at IS NULL AND num_nonnulls(converted_job_id,converted_order_id)=0) OR(converted_at IS NOT NULL AND num_nonnulls(converted_job_id,converted_order_id)=1));
CREATE UNIQUE INDEX acceptance_order_destination_uk ON app.quote_acceptances(organization_id,converted_order_id) WHERE converted_order_id IS NOT NULL;
GRANT SELECT(converted_order_id),UPDATE(converted_order_id) ON app.quote_acceptances TO app_user_runtime;
CREATE OR REPLACE FUNCTION app_private.guard_acceptance_conversion() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF app_private.context_command() IS DISTINCT FROM 'ConvertAcceptedQuote' OR(to_jsonb(NEW)-ARRAY['version','updated_at','converted_job_id','converted_order_id','converted_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','converted_job_id','converted_order_id','converted_at']) OR OLD.converted_at IS NOT NULL OR NEW.converted_at IS NULL OR num_nonnulls(NEW.converted_job_id,NEW.converted_order_id)<>1 THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_ACCEPTANCE';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE OR REPLACE FUNCTION app_private.guard_service_requests_update() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF(to_jsonb(NEW)-ARRAY['version','updated_at','customer_id','description','status','qualified_at','closed_at','converted_at','converted_series_id','converted_job_id','converted_order_id']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at','customer_id','description','status','qualified_at','closed_at','converted_at','converted_series_id','converted_job_id','converted_order_id']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='immutable service request field';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='stale service request version';END IF;
 IF OLD.status IN ('CONVERTED','CLOSED') THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='cannot modify closed or converted service request';END IF;
 IF(OLD.status='OPEN' AND NEW.status NOT IN ('OPEN','QUALIFIED','CLOSED')) OR(OLD.status='QUALIFIED' AND NEW.status NOT IN ('QUALIFIED','CONVERTED','CLOSED')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='invalid service request transition';END IF;
 IF NEW.status='CONVERTED' AND app_private.context_command() IS DISTINCT FROM 'ConvertRequest' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='INVALID_CONVERSION_COMMAND';END IF;
 IF NEW.status='QUALIFIED' AND OLD.status='OPEN' THEN NEW.qualified_at=coalesce(NEW.qualified_at,transaction_timestamp());END IF;
 IF NEW.status='CLOSED' THEN NEW.closed_at=coalesce(NEW.closed_at,transaction_timestamp());END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE FUNCTION app_private.textile_operation_scope(p_op uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.field_member() AND EXISTS(SELECT 1 FROM app.production_operations o WHERE o.organization_id=app_private.context_org() AND o.id=p_op AND(app_private.field_management() OR EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=o.organization_id AND m.id=o.responsible_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE')))
$f$;
CREATE FUNCTION app_private.textile_order_scope(p_order uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app_private.field_management() OR(app_private.field_member() AND EXISTS(SELECT 1 FROM app.production_operations o WHERE o.organization_id=app_private.context_org() AND o.order_id=p_order AND app_private.textile_operation_scope(o.id)))
$f$;
ALTER TABLE app.production_orders ENABLE ROW LEVEL SECURITY;ALTER TABLE app.production_orders FORCE ROW LEVEL SECURITY;
ALTER TABLE app.production_items ENABLE ROW LEVEL SECURITY;ALTER TABLE app.production_items FORCE ROW LEVEL SECURITY;
ALTER TABLE app.production_operations ENABLE ROW LEVEL SECURITY;ALTER TABLE app.production_operations FORCE ROW LEVEL SECURITY;
ALTER TABLE app.production_quantity_events ENABLE ROW LEVEL SECURITY;ALTER TABLE app.production_quantity_events FORCE ROW LEVEL SECURITY;
ALTER TABLE app.production_order_attachments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.production_order_attachments FORCE ROW LEVEL SECURITY;
ALTER TABLE app.production_operation_attachments ENABLE ROW LEVEL SECURITY;ALTER TABLE app.production_operation_attachments FORCE ROW LEVEL SECURITY;
GRANT SELECT ON app.production_orders,app.production_items,app.production_operations,app.production_quantity_events,app.production_order_attachments,app.production_operation_attachments TO app_authz_reader;
CREATE POLICY textile_orders_authz ON app.production_orders FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.field_member());
CREATE POLICY textile_items_authz ON app.production_items FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.field_member());
CREATE POLICY textile_operations_authz ON app.production_operations FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.field_member());
CREATE POLICY textile_events_authz ON app.production_quantity_events FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.field_member());
CREATE POLICY textile_order_links_authz ON app.production_order_attachments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.field_member());
CREATE POLICY textile_operation_links_authz ON app.production_operation_attachments FOR SELECT TO app_authz_reader USING(organization_id=app_private.context_org() AND app_private.field_member());
GRANT SELECT,INSERT,UPDATE ON app.production_orders,app.production_items,app.production_operations TO app_user_runtime;
GRANT SELECT,INSERT ON app.production_quantity_events,app.production_order_attachments,app.production_operation_attachments TO app_user_runtime;
CREATE POLICY textile_orders_select ON app.production_orders FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_order_scope(id));
CREATE POLICY textile_orders_insert ON app.production_orders FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command() IN ('CreateProductionOrder','ConvertRequest','ConvertAcceptedQuote') AND status='DRAFT');
CREATE POLICY textile_orders_update ON app.production_orders FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command() IN ('ReleaseProductionOrder','StartProductionOrder','HoldProductionOrder','MarkReadyForDelivery','DeliverOrder','CancelProductionOrder')) WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management());
-- FOR UPDATE can lock under USING; WITH CHECK false forbids a real order write.
CREATE POLICY textile_orders_lock ON app.production_orders FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_order_scope(id)) WITH CHECK(false);
CREATE POLICY textile_items_select ON app.production_items FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_order_scope(order_id));
CREATE POLICY textile_items_insert ON app.production_items FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command() IN ('CreateProductionOrder','AddProductionItem','ConvertRequest','ConvertAcceptedQuote') AND EXISTS(SELECT 1 FROM app.production_orders o WHERE o.id=order_id AND o.status='DRAFT'));
CREATE POLICY textile_items_update ON app.production_items FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command()='EditDraftProductionItem' AND EXISTS(SELECT 1 FROM app.production_orders o WHERE o.id=order_id AND o.status='DRAFT')) WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management());
CREATE POLICY textile_operations_select ON app.production_operations FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_operation_scope(id));
CREATE POLICY textile_operations_insert ON app.production_operations FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command() IN ('CreateProductionOrder','ConvertRequest','ConvertAcceptedQuote') AND status='PENDING' AND EXISTS(SELECT 1 FROM app.production_orders o WHERE o.id=order_id AND o.status='DRAFT'));
CREATE POLICY textile_operations_update ON app.production_operations FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_operation_scope(id) AND(app_private.field_management() OR app_private.context_command() IN ('StartOperation','CompleteOperation'))) WITH CHECK(organization_id=app_private.context_org() AND app_private.textile_operation_scope(id));
CREATE POLICY textile_events_select ON app.production_quantity_events FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_operation_scope(operation_id));
CREATE POLICY textile_events_insert ON app.production_quantity_events FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.textile_operation_scope(operation_id) AND(app_private.field_management() OR(kind IN ('GOOD','LOSS','REWORK_OPEN','REWORK_PASS','REWORK_RESOLVE') AND app_private.context_command() IN ('RecordQuantity','RecordGood','RecordLoss','OpenRework','RecordReworkPass','ResolveRework'))));
CREATE POLICY textile_order_link_select ON app.production_order_attachments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_order_scope(order_id));
CREATE POLICY textile_order_link_insert ON app.production_order_attachments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.field_management() AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject'));
CREATE POLICY textile_operation_link_select ON app.production_operation_attachments FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_operation_scope(operation_id));
CREATE POLICY textile_operation_link_insert ON app.production_operation_attachments FOR INSERT TO app_user_runtime WITH CHECK(organization_id=app_private.context_org() AND app_private.textile_operation_scope(operation_id) AND app_private.context_command() IN ('ReserveUpload','ReplaceObject','AttachReservedObject'));
CREATE POLICY textile_org_lock_select ON app.organizations FOR SELECT TO app_row_locker USING(id=app_private.context_org() AND app_private.field_member() AND app_private.context_command() IN ('CreateProductionOrder','AddProductionItem','EditDraftProductionItem','ReleaseProductionOrder','AssignOperation','StartProductionOrder','HoldProductionOrder','StartOperation','CompleteOperation','SkipOperation','RecordQuantity','RecordGood','RecordLoss','OpenRework','RecordReworkPass','ResolveRework','CompensateQuantity','RecordFinalLoss','ReduceProductionScope','ReduceScope','RecordDelivery','MarkReadyForDelivery','DeliverOrder','CancelProductionOrder'));
CREATE POLICY textile_org_lock_update ON app.organizations FOR UPDATE TO app_row_locker USING(id=app_private.context_org() AND app_private.field_member() AND app_private.context_command() IN ('CreateProductionOrder','AddProductionItem','EditDraftProductionItem','ReleaseProductionOrder','AssignOperation','StartProductionOrder','HoldProductionOrder','StartOperation','CompleteOperation','SkipOperation','RecordQuantity','RecordGood','RecordLoss','OpenRework','RecordReworkPass','ResolveRework','CompensateQuantity','RecordFinalLoss','ReduceProductionScope','ReduceScope','RecordDelivery','MarkReadyForDelivery','DeliverOrder','CancelProductionOrder')) WITH CHECK(false);
CREATE FUNCTION app_private.guard_textile_mutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE allowed text[];parent_status text;
BEGIN
 IF TG_TABLE_NAME='production_orders' THEN
  allowed=ARRAY['version','updated_at','title','due_date','template_version','status','ready_at','started_at','ready_for_delivery_at','delivered_at','cancelled_at'];
  IF OLD.status<>'DRAFT' AND(NEW.title,NEW.due_date,NEW.template_version) IS DISTINCT FROM(OLD.title,OLD.due_date,OLD.template_version) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='SEALED_PRODUCTION_ORDER';END IF;
  IF NOT((app_private.context_command()='ReleaseProductionOrder' AND OLD.status='DRAFT' AND NEW.status='READY') OR(app_private.context_command()='StartProductionOrder' AND OLD.status IN ('READY','ON_HOLD') AND NEW.status='IN_PROGRESS') OR(app_private.context_command()='HoldProductionOrder' AND OLD.status='IN_PROGRESS' AND NEW.status='ON_HOLD') OR(app_private.context_command()='MarkReadyForDelivery' AND OLD.status='IN_PROGRESS' AND NEW.status='READY_FOR_DELIVERY') OR(app_private.context_command()='DeliverOrder' AND OLD.status='READY_FOR_DELIVERY' AND NEW.status='DELIVERED') OR(app_private.context_command()='CancelProductionOrder' AND OLD.status NOT IN ('DELIVERED','CANCELLED') AND NEW.status='CANCELLED')) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_ORDER_TRANSITION';END IF;
 ELSIF TG_TABLE_NAME='production_items' THEN
  allowed=ARRAY['version','updated_at','position','description','unit','quantity_scale','planned_quantity'];
  IF app_private.context_command()<>'EditDraftProductionItem' OR NOT EXISTS(SELECT 1 FROM app.production_orders o WHERE o.id=OLD.order_id AND o.organization_id=OLD.organization_id AND o.status='DRAFT') THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='SEALED_PRODUCTION_ITEM';END IF;
 ELSE
  allowed=ARRAY['version','updated_at','responsible_membership_id','status','started_at','completed_at','skipped_at','skip_reason','skip_effect'];
  SELECT status INTO parent_status FROM app.production_orders WHERE id=OLD.order_id AND organization_id=OLD.organization_id;
  IF parent_status IN ('CANCELLED','DELIVERED') OR NOT((app_private.context_command()='AssignOperation' AND NEW.status=OLD.status AND OLD.status IN ('PENDING','IN_PROGRESS')) OR(app_private.context_command()='StartOperation' AND OLD.status='PENDING' AND NEW.status='IN_PROGRESS') OR(app_private.context_command()='CompleteOperation' AND OLD.status='IN_PROGRESS' AND NEW.status='COMPLETED') OR(app_private.context_command()='SkipOperation' AND OLD.status='PENDING' AND NEW.status='SKIPPED' AND app_private.field_management())) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OPERATION_TRANSITION';END IF;
  IF app_private.context_command()<>'AssignOperation' AND NEW.responsible_membership_id IS DISTINCT FROM OLD.responsible_membership_id THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FORBIDDEN_ASSIGNMENT';END IF;
 END IF;
 IF(to_jsonb(NEW)-allowed) IS DISTINCT FROM(to_jsonb(OLD)-allowed) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_TEXTILE_IDENTITY';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;
CREATE TRIGGER production_orders_guard BEFORE UPDATE ON app.production_orders FOR EACH ROW EXECUTE FUNCTION app_private.guard_textile_mutable();
CREATE TRIGGER production_items_guard BEFORE UPDATE ON app.production_items FOR EACH ROW EXECUTE FUNCTION app_private.guard_textile_mutable();
CREATE TRIGGER production_operations_guard BEFORE UPDATE ON app.production_operations FOR EACH ROW EXECUTE FUNCTION app_private.guard_textile_mutable();
CREATE TRIGGER production_orders_no_delete BEFORE DELETE ON app.production_orders FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER production_items_no_delete BEFORE DELETE ON app.production_items FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER production_operations_no_delete BEFORE DELETE ON app.production_operations FOR EACH ROW EXECUTE FUNCTION app_private.reject_delete();
CREATE TRIGGER production_events_immutable BEFORE UPDATE OR DELETE ON app.production_quantity_events FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE TRIGGER production_order_links_immutable BEFORE UPDATE OR DELETE ON app.production_order_attachments FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE TRIGGER production_operation_links_immutable BEFORE UPDATE OR DELETE ON app.production_operation_attachments FOR EACH ROW EXECUTE FUNCTION app_private.reject_fact_change();
CREATE FUNCTION app_private.guard_textile_event() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM app.production_items i WHERE i.id=NEW.item_id AND i.organization_id=NEW.organization_id AND i.order_id=NEW.order_id AND i.unit=NEW.unit AND NEW.quantity=trunc(NEW.quantity,i.quantity_scale)) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_QUANTITY_UNIT_SCALE';END IF;
 IF NEW.kind='COMPENSATION' AND NOT EXISTS(SELECT 1 FROM app.production_quantity_events e WHERE e.organization_id=NEW.organization_id AND e.id=NEW.original_event_id AND e.kind<>'COMPENSATION') THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_COMPENSATION_ORIGIN';END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER production_event_shape BEFORE INSERT ON app.production_quantity_events FOR EACH ROW EXECUTE FUNCTION app_private.guard_textile_event();
REVOKE ALL ON FUNCTION app_private.textile_operation_scope(uuid),app_private.textile_order_scope(uuid),app_private.guard_textile_mutable(),app_private.guard_textile_event() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.textile_operation_scope(uuid),app_private.textile_order_scope(uuid) TO app_user_runtime,app_authz_reader,app_row_locker;
RESET ROLE;
ALTER FUNCTION app_private.textile_operation_scope(uuid) OWNER TO app_authz_reader;
ALTER FUNCTION app_private.textile_order_scope(uuid) OWNER TO app_authz_reader;
COMMIT;
