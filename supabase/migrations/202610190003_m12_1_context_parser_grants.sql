BEGIN;

-- Context parsers are safe for all existing authority helpers; NULL fails closed.
GRANT EXECUTE ON FUNCTION app_private.context_account() TO app_user_runtime,app_public_runtime,app_bootstrap,app_queue_claim,app_storage_reader;
GRANT EXECUTE ON FUNCTION app_private.inbox_account(),app_private.inbox_evidence(),app_private.system_payment_scope(uuid),app_private.system_receivable_scope(uuid) TO app_user_runtime;
COMMIT;
