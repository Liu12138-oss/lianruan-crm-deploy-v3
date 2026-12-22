BEGIN;
ALTER TABLE org.certification_templates
  DROP COLUMN IF EXISTS certification_product_name;
COMMIT;
