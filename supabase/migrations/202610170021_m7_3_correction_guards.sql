BEGIN;
ALTER FUNCTION app_private.textile_operation_balances(uuid) OWNER TO app_migrator;
SET LOCAL ROLE app_migrator;
-- Preserve the preparation timestamp when a ready order is later cancelled.
ALTER TABLE app.production_orders DROP CONSTRAINT production_orders_check2;
ALTER TABLE app.production_orders ADD CONSTRAINT production_order_ready_delivery_shape CHECK((status IN ('READY_FOR_DELIVERY','DELIVERED') AND ready_for_delivery_at IS NOT NULL) OR(status='CANCELLED') OR(status NOT IN ('READY_FOR_DELIVERY','DELIVERED','CANCELLED') AND ready_for_delivery_at IS NULL));
CREATE OR REPLACE FUNCTION app_private.textile_operation_balances(p_operation uuid) RETURNS TABLE(item_id uuid,unit text,input_quantity numeric,good_quantity numeric,loss_quantity numeric,pending_quantity numeric,rework_pass_quantity numeric,previous_closed boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 WITH op AS(SELECT p.* FROM app.production_operations p WHERE p.organization_id=app_private.context_org() AND p.id=p_operation AND app_private.textile_operation_scope(p.id)),
 comp AS(SELECT e.original_event_id,sum(e.quantity) q FROM app.production_quantity_events e JOIN op ON op.organization_id=e.organization_id AND op.order_id=e.order_id WHERE e.kind='COMPENSATION' GROUP BY e.original_event_id),
 net AS(SELECT e.*,e.quantity-coalesce(c.q,0) AS effective FROM app.production_quantity_events e JOIN op ON op.organization_id=e.organization_id AND op.order_id=e.order_id LEFT JOIN comp c ON c.original_event_id=e.id WHERE e.kind<>'COMPENSATION'),
 initial_scope AS(SELECT e.item_id,sum(e.quantity-coalesce((SELECT sum(c.quantity) FROM app.production_quantity_events c WHERE c.organization_id=e.organization_id AND c.original_event_id=e.id AND c.kind='COMPENSATION' AND(o.started_at IS NULL OR c.occurred_at<o.started_at)),0)) reduced FROM op JOIN app.production_orders o ON o.organization_id=op.organization_id AND o.id=op.order_id JOIN app.production_quantity_events e ON e.organization_id=op.organization_id AND e.order_id=op.order_id WHERE e.kind='SCOPE_REDUCTION' AND(o.started_at IS NULL OR e.occurred_at<o.started_at) GROUP BY e.item_id),
 totals AS(SELECT n.item_id,n.operation_id,coalesce(sum(n.effective) FILTER(WHERE n.kind IN ('GOOD','REWORK_RESOLVE')),0) g,coalesce(sum(n.effective) FILTER(WHERE n.kind='LOSS'),0) l,coalesce(sum(n.effective) FILTER(WHERE n.kind='REWORK_OPEN'),0)-coalesce(sum(n.effective) FILTER(WHERE n.kind='REWORK_RESOLVE'),0) p,coalesce(sum(n.effective) FILTER(WHERE n.kind='REWORK_PASS'),0) passes FROM net n GROUP BY n.item_id,n.operation_id)
 SELECT i.id,i.unit,CASE WHEN prev.id IS NULL THEN i.planned_quantity-coalesce(s.reduced,0) ELSE coalesce(prior.g,0) END,
 coalesce(t.g,0),coalesce(t.l,0),coalesce(t.p,0),coalesce(t.passes,0),
 NOT EXISTS(SELECT 1 FROM app.production_operations p WHERE p.organization_id=op.organization_id AND p.order_id=op.order_id AND p.sequence_no<op.sequence_no AND p.status NOT IN ('COMPLETED','SKIPPED'))
 FROM op JOIN app.production_items i ON i.organization_id=op.organization_id AND i.order_id=op.order_id
 LEFT JOIN LATERAL(SELECT p.id FROM app.production_operations p WHERE p.organization_id=op.organization_id AND p.order_id=op.order_id AND p.sequence_no<op.sequence_no AND p.status<>'SKIPPED' ORDER BY p.sequence_no DESC LIMIT 1) prev ON true
 LEFT JOIN initial_scope s ON s.item_id=i.id LEFT JOIN totals t ON t.item_id=i.id AND t.operation_id=op.id LEFT JOIN totals prior ON prior.item_id=i.id AND prior.operation_id=prev.id ORDER BY i.position,i.id
$f$;

CREATE OR REPLACE FUNCTION app_private.guard_textile_mutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $f$
DECLARE allowed text[];parent_status text;event_command boolean;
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
  event_command=app_private.context_command() IN ('RecordQuantity','RecordGood','RecordLoss','OpenRework','RecordReworkPass','ResolveRework','CompensateQuantity','RecordFinalLoss','RecordDelivery','ReduceProductionScope','ReduceScope');
  IF event_command THEN
   IF ((app_private.context_command() IN ('RecordQuantity','RecordGood','RecordLoss','OpenRework','RecordReworkPass','ResolveRework') AND(parent_status<>'IN_PROGRESS' OR OLD.status<>'IN_PROGRESS')) OR(app_private.context_command() IN ('CompensateQuantity','RecordFinalLoss','RecordDelivery','ReduceProductionScope','ReduceScope') AND NOT app_private.field_management())) OR(to_jsonb(NEW)-ARRAY['version','updated_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['version','updated_at']) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_QUANTITY_OPERATION';END IF;
  ELSE
   IF parent_status IN ('CANCELLED','DELIVERED') OR NOT((app_private.context_command()='AssignOperation' AND NEW.status=OLD.status AND OLD.status IN ('PENDING','IN_PROGRESS')) OR(app_private.context_command()='StartOperation' AND OLD.status='PENDING' AND NEW.status='IN_PROGRESS') OR(app_private.context_command()='CompleteOperation' AND OLD.status='IN_PROGRESS' AND NEW.status='COMPLETED') OR(app_private.context_command()='SkipOperation' AND OLD.status='PENDING' AND NEW.status='SKIPPED' AND app_private.field_management())) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='INVALID_OPERATION_TRANSITION';END IF;
   IF app_private.context_command()<>'AssignOperation' AND NEW.responsible_membership_id IS DISTINCT FROM OLD.responsible_membership_id THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='FORBIDDEN_ASSIGNMENT';END IF;
  END IF;
 END IF;
 IF(to_jsonb(NEW)-allowed) IS DISTINCT FROM(to_jsonb(OLD)-allowed) THEN RAISE EXCEPTION USING ERRCODE='55000',MESSAGE='IMMUTABLE_TEXTILE_IDENTITY';END IF;
 IF NEW.version<>OLD.version+1 THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='STALE_VERSION';END IF;
 NEW.updated_at=transaction_timestamp();RETURN NEW;
END $f$;

RESET ROLE;
ALTER FUNCTION app_private.textile_operation_balances(uuid) OWNER TO app_authz_reader;
COMMIT;
