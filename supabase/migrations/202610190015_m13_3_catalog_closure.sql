BEGIN;
SET LOCAL ROLE app_migrator;
CREATE INDEX m13_organizations_organization_id_status_created_at_id ON app.organizations(organization_id,status,created_at,id);
CREATE INDEX m13_memberships_user_id ON app.memberships(user_id);
CREATE INDEX m13_invitations_recipient_user_id ON app.invitations(recipient_user_id);
CREATE INDEX m13_contacts_organization_id_status_created_at_id ON app.contacts(organization_id,status,created_at,id);
CREATE INDEX m13_service_locations_organization_id_status_created_at_id ON app.service_locations(organization_id,status,created_at,id);
CREATE INDEX m13_catalog_items_organization_id_status_created_at_id ON app.catalog_items(organization_id,status,created_at,id);
CREATE INDEX m13_production_orders_organization_id_status_created_at_id ON app.production_orders(organization_id,status,created_at,id);
CREATE INDEX m13_production_operations_organization_id_status_created_at_id ON app.production_operations(organization_id,status,created_at,id);
CREATE INDEX m13_payment_attempts_organization_id_receivable_id ON app.payment_attempts(organization_id,receivable_id);
CREATE INDEX m13_payment_attempts_organization_id_status_created_at_id ON app.payment_attempts(organization_id,status,created_at,id);
CREATE INDEX m13_payments_organization_id_attempt_id ON app.payments(organization_id,attempt_id);
CREATE INDEX m13_payment_observations_organization_id_integration_account_i ON app.payment_observations(organization_id,integration_account_id);
CREATE INDEX m13_reconciliation_cases_organization_id_candidate_payment_id ON app.reconciliation_cases(organization_id,candidate_payment_id);
CREATE INDEX m13_reconciliation_cases_organization_id_resolved_payment_id ON app.reconciliation_cases(organization_id,resolved_payment_id);
CREATE INDEX m13_reconciliation_cases_organization_id_status_created_at_id ON app.reconciliation_cases(organization_id,status,created_at,id);
CREATE INDEX m13_recurrence_rules_organization_id_status_created_at_id ON app.recurrence_rules(organization_id,status,created_at,id);
CREATE INDEX m13_recurrence_occurrences_organization_id_status_created_at_i ON app.recurrence_occurrences(organization_id,status,created_at,id);
CREATE INDEX m13_stored_objects_organization_id_status_created_at_id ON app.stored_objects(organization_id,status,created_at,id);
CREATE INDEX m13_webhook_inbox_organization_id_status_created_at_id ON app.webhook_inbox(organization_id,status,created_at,id);
CREATE INDEX m13_external_references_organization_id_attempt_id ON app.external_references(organization_id,attempt_id);
CREATE INDEX m13_external_references_organization_id_payment_id ON app.external_references(organization_id,payment_id);
CREATE INDEX m13_external_references_organization_id_restoration_id ON app.external_references(organization_id,restoration_id);
CREATE INDEX m13_external_references_organization_id_reversal_id ON app.external_references(organization_id,reversal_id);
CREATE INDEX m13_integration_accounts_organization_id_status_created_at_id ON app.integration_accounts(organization_id,status,created_at,id);
CREATE VIEW app_read.quote_opportunities WITH(security_invoker=true) AS
 SELECT s.organization_id,s.id AS series_id,s.customer_id,s.service_request_id,s.recurrence_occurrence_id,
 q.first_sent_at,q.last_revision_no,a.accepted_at,a.acceptance_id
 FROM app.quote_series s
 LEFT JOIN (SELECT organization_id,series_id,min(sent_at) AS first_sent_at,max(revision_no) AS last_revision_no FROM app.quotes GROUP BY organization_id,series_id) q ON(q.organization_id,q.series_id)=(s.organization_id,s.id)
 LEFT JOIN (SELECT organization_id,series_id,min(accepted_at) AS accepted_at,(array_agg(id ORDER BY accepted_at,id))[1] AS acceptance_id FROM app.quote_acceptances GROUP BY organization_id,series_id) a ON(a.organization_id,a.series_id)=(s.organization_id,s.id);
GRANT SELECT ON app_read.quote_opportunities TO app_user_runtime;
COMMIT;
