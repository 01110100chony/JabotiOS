BEGIN;
SET LOCAL ROLE app_migrator;
ALTER POLICY recurrence_outbox_insert ON app.outbox_messages WITH CHECK(
 organization_id=app_private.context_org() AND app_private.recurrence_management()
 AND app_private.context_command() IN ('CreateRecurrenceRule','EditFutureRecurrenceRule')
 AND scope='TENANT' AND message_type='RECURRENCE_GENERATE' AND payload_version=1 AND status='READY' AND attempts=0 AND retry_limit=8 AND claim_generation=0
 AND EXISTS(SELECT 1 FROM app.recurrence_rules r WHERE r.id::text=payload->>'ruleId' AND r.status='ACTIVE'
  AND payload=jsonb_build_object('ruleId',r.id::text,'revisionNo',r.revision_no,'throughDate',(greatest((clock_timestamp() AT TIME ZONE r.timezone)::date,r.effective_from)+90)::text)
  AND idempotency_key='recurrence:'||r.id::text||':'||r.revision_no::text||':'||(greatest((clock_timestamp() AT TIME ZONE r.timezone)::date,r.effective_from)+90)::text));
ALTER POLICY recurrence_outbox_system_insert ON app.outbox_messages WITH CHECK(
 organization_id=app_private.context_org() AND scope='TENANT' AND message_type='RECURRENCE_GENERATE' AND payload_version=1
 AND status='READY' AND attempts=0 AND retry_limit=8 AND claim_generation=0 AND provenance_source='SYSTEM' AND client_operation_id::text=app_private.context_claim_token()
 AND EXISTS(SELECT 1 FROM app.recurrence_rules r WHERE r.id::text=app_private.recurrence_message()->>'ruleId' AND r.status='ACTIVE' AND r.revision_no::text=app_private.recurrence_message()->>'revisionNo'
  AND payload=jsonb_build_object('ruleId',r.id::text,'revisionNo',r.revision_no,'throughDate',(greatest((clock_timestamp() AT TIME ZONE r.timezone)::date+1,r.effective_from)+90)::text)
  AND available_at=(((clock_timestamp() AT TIME ZONE r.timezone)::date+1)::timestamp AT TIME ZONE r.timezone)
  AND idempotency_key='recurrence:'||r.id::text||':'||r.revision_no::text||':wake:'||((clock_timestamp() AT TIME ZONE r.timezone)::date+1)::text));
COMMIT;
