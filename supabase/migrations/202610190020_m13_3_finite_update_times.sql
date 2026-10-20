BEGIN;
SET LOCAL ROLE app_migrator;
ALTER TABLE app.recurrence_rules ADD CONSTRAINT recurrence_rule_updated_finite CHECK(isfinite(updated_at));
ALTER TABLE app.recurrence_occurrences ADD CONSTRAINT recurrence_occurrence_updated_finite CHECK(isfinite(updated_at));
COMMIT;
