BEGIN;

DROP TABLE IF EXISTS org.certification_template_products;

ALTER TABLE org.certification_templates
  DROP CONSTRAINT IF EXISTS certification_templates_category_check;

COMMIT;
