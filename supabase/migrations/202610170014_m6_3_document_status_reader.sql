BEGIN;
SET LOCAL ROLE app_migrator;
GRANT SELECT(created_at) ON app.outbox_messages TO app_authz_reader;
CREATE POLICY outbox_field_pdf_status_reader ON app.outbox_messages FOR SELECT TO app_authz_reader USING(
 session_user='app_user_runtime' AND organization_id=app_private.context_org() AND app_private.context_command()='AuthorizedAggregateAttachments' AND app_private.field_management()
 AND message_type='JOB_PDF' AND payload_version=1 AND EXISTS(SELECT 1 FROM app.job_attachments a WHERE a.organization_id=outbox_messages.organization_id AND a.stored_object_id::text=outbox_messages.payload->>'objectId' AND a.purpose='PDF'));
COMMIT;
