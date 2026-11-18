BEGIN;
SET LOCAL ROLE app_migrator;
-- ON CONFLICT requires SELECT visibility for the proposed insertion. Expose
-- only a successor written by this live claim, never other queued messages.
CREATE POLICY recurrence_outbox_own_successor ON app.outbox_messages FOR SELECT TO app_system_runtime USING(
 organization_id=app_private.context_org() AND message_type='RECURRENCE_GENERATE' AND payload_version=1
 AND client_operation_id::text=app_private.context_claim_token() AND provenance_source='SYSTEM'
 AND payload->>'ruleId'=app_private.recurrence_message()->>'ruleId' AND payload->>'revisionNo'=app_private.recurrence_message()->>'revisionNo');
COMMIT;
