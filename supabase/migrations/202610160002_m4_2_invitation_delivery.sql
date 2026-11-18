BEGIN;
SET LOCAL ROLE app_migrator;
GRANT SELECT(payload,message_type,payload_version) ON app.outbox_messages TO app_authz_reader;
GRANT SELECT(id,organization_id,status,token_hash,recipient_email,expires_at) ON app.invitations TO app_authz_reader;
CREATE POLICY invitation_outbox_reader ON app.invitations FOR SELECT TO app_authz_reader USING (
 app_private.context_is_valid() AND app_private.context_mode()='SYSTEM'
 AND app_private.context_system_operation()='OUTBOX_DELIVER' AND organization_id=app_private.context_org()
 AND EXISTS(SELECT 1 FROM app.outbox_messages m WHERE m.id=app_private.context_claim_id()
  AND m.message_type='INVITATION_EMAIL' AND m.payload_version=1 AND m.payload->>'invitationId'=invitations.id::text));
RESET ROLE;
CREATE FUNCTION app_private.invitation_delivery_state(p_invitation_id uuid,p_token_hash bytea,p_email text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT CASE
 WHEN NOT app_private.outbox_claim_current(app_private.context_claim_id()) THEN 'STALE'
 WHEN NOT app_private.organization_is_operational() THEN 'RETRY'
 WHEN EXISTS(SELECT 1 FROM app.invitations i WHERE i.id=p_invitation_id AND i.status='PENDING'
  AND i.expires_at>clock_timestamp() AND i.token_hash=p_token_hash AND i.recipient_email=p_email) THEN 'SEND'
 ELSE 'SUPPRESS' END
$f$;
ALTER FUNCTION app_private.invitation_delivery_state(uuid,bytea,text) OWNER TO app_authz_reader;
REVOKE ALL ON FUNCTION app_private.invitation_delivery_state(uuid,bytea,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.invitation_delivery_state(uuid,bytea,text) TO app_system_runtime;
COMMIT;
