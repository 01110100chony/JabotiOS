BEGIN;
SET LOCAL ROLE app_migrator;
ALTER TABLE app.financial_corrections ALTER COLUMN created_at SET DEFAULT transaction_timestamp();
ALTER TABLE app.allocation_reversals ALTER COLUMN created_at SET DEFAULT transaction_timestamp();
ALTER TABLE app.receivable_adjustments ALTER COLUMN created_at SET DEFAULT transaction_timestamp();
COMMIT;
