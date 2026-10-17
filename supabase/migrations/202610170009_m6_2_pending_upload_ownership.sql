BEGIN;
SET LOCAL ROLE app_migrator;
-- Assigned workers share READY evidence, but only the uploader controls a reservation.
DROP POLICY field_object_select ON app.stored_objects;
CREATE POLICY field_object_select ON app.stored_objects FOR SELECT TO app_user_runtime USING(
 organization_id=app_private.context_org() AND app_private.field_member() AND visibility='ASSIGNED_OPERATIONAL'
 AND (app_private.field_object_scope(id) OR (status='PENDING' AND client_operation_id::text=current_setting('app.field_object_operation',true)))
 AND (app_private.field_management() OR status='READY' OR EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=stored_objects.organization_id AND m.id=uploader_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE')));
DROP POLICY field_object_update ON app.stored_objects;
CREATE POLICY field_object_update ON app.stored_objects FOR UPDATE TO app_user_runtime USING(
 organization_id=app_private.context_org() AND app_private.field_member() AND app_private.field_object_scope(id) AND visibility='ASSIGNED_OPERATIONAL' AND status='PENDING' AND app_private.context_command() IN ('FinalizeUpload','RejectUpload')
 AND (app_private.field_management() OR EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=stored_objects.organization_id AND m.id=uploader_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE')))
 WITH CHECK(organization_id=app_private.context_org() AND app_private.field_member() AND app_private.field_object_scope(id) AND visibility='ASSIGNED_OPERATIONAL' AND status IN ('READY','REJECTED')
 AND (app_private.field_management() OR EXISTS(SELECT 1 FROM app.memberships m WHERE m.organization_id=stored_objects.organization_id AND m.id=uploader_membership_id AND m.user_id=app_private.context_user() AND m.status='ACTIVE')));
COMMIT;
