-- M3 review: tighten the universal name ceiling, restore the documented
-- description ceiling, and make standard quantity-unit scales durable.

ALTER TABLE app.customers
  DROP CONSTRAINT customers_display_name_ck,
  ADD CONSTRAINT customers_display_name_ck CHECK (
    display_name = btrim(display_name) AND length(display_name) BETWEEN 1 AND 200
  );

ALTER TABLE app.contacts
  DROP CONSTRAINT contacts_name_ck,
  ADD CONSTRAINT contacts_name_ck CHECK (
    name = btrim(name) AND length(name) BETWEEN 1 AND 200
  );

ALTER TABLE app.service_requests
  DROP CONSTRAINT service_requests_description_ck,
  ADD CONSTRAINT service_requests_description_ck CHECK (
    description = btrim(description) AND length(description) BETWEEN 1 AND 10000
  );

ALTER TABLE app.catalog_items
  DROP CONSTRAINT catalog_items_name_ck,
  ADD CONSTRAINT catalog_items_name_ck CHECK (
    name = btrim(name) AND length(name) BETWEEN 1 AND 200
  ),
  DROP CONSTRAINT catalog_items_quantity_scale_ck,
  ADD CONSTRAINT catalog_items_quantity_scale_ck CHECK (
    quantity_scale BETWEEN 0 AND 6
    AND CASE upper(unit)
      WHEN 'UN' THEN quantity_scale = 0
      WHEN 'M' THEN quantity_scale = 3
      WHEN 'KG' THEN quantity_scale = 3
      WHEN 'H' THEN quantity_scale = 2
      ELSE true
    END
  );
