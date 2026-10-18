BEGIN;
SET LOCAL ROLE app_migrator;
ALTER TABLE app.production_items DROP CONSTRAINT production_items_description_check;
ALTER TABLE app.production_items ADD CHECK(length(btrim(description)) BETWEEN 1 AND 10000);
ALTER TABLE app.production_items DROP CONSTRAINT production_items_unit_check;
ALTER TABLE app.production_items ADD CHECK(length(btrim(unit)) BETWEEN 1 AND 200);
ALTER TABLE app.production_orders DROP CONSTRAINT production_orders_title_check;
ALTER TABLE app.production_orders ADD CHECK(length(btrim(title)) BETWEEN 1 AND 200);
ALTER TABLE app.production_operations DROP CONSTRAINT production_operations_name_check;
ALTER TABLE app.production_operations ADD CHECK(length(btrim(name)) BETWEEN 1 AND 200);
CREATE FUNCTION app_private.guard_textile_creation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM app.production_items i WHERE i.organization_id=NEW.organization_id AND i.order_id=NEW.id) OR NOT EXISTS(SELECT 1 FROM app.production_operations o WHERE o.organization_id=NEW.organization_id AND o.order_id=NEW.id) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='ITEMS_OPERATIONS_REQUIRED';END IF;
 IF NEW.source_request_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM app.service_requests r WHERE r.organization_id=NEW.organization_id AND r.id=NEW.source_request_id AND r.customer_id=NEW.customer_id) THEN RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='INVALID_SOURCE_LINEAGE';END IF;
 RETURN NULL;
END $f$;
CREATE CONSTRAINT TRIGGER textile_creation_guard AFTER INSERT ON app.production_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_private.guard_textile_creation();
CREATE POLICY textile_customer_select ON app.customers FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.context_command()='AssignedCustomerContext' AND EXISTS(SELECT 1 FROM app.production_orders o WHERE o.customer_id=customers.id AND app_private.textile_order_scope(o.id)));
CREATE POLICY textile_contact_select ON app.contacts FOR SELECT TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.context_command()='AssignedOperationalContacts' AND operational_visible AND status='ACTIVE' AND EXISTS(SELECT 1 FROM app.production_orders o WHERE o.customer_id=contacts.customer_id AND app_private.textile_order_scope(o.id)));
DROP POLICY textile_orders_lock ON app.production_orders;
CREATE POLICY textile_orders_lock ON app.production_orders FOR UPDATE TO app_user_runtime USING(organization_id=app_private.context_org() AND app_private.textile_order_scope(id) AND app_private.context_command() IN ('AddProductionItem','EditDraftProductionItem','AssignOperation','StartOperation','CompleteOperation','SkipOperation','RecordQuantity','RecordGood','RecordLoss','OpenRework','RecordReworkPass','ResolveRework','CompensateQuantity','RecordFinalLoss','ReduceProductionScope','ReduceScope','RecordDelivery','ReserveUpload','ReplaceObject','AttachReservedObject','FinalizeUpload','RejectUpload')) WITH CHECK(false);
REVOKE ALL ON FUNCTION app_private.guard_textile_creation() FROM PUBLIC;
COMMIT;
