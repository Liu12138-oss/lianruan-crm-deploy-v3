BEGIN;

ALTER TABLE org.member_certifications
  DROP COLUMN IF EXISTS import_remark,
  DROP COLUMN IF EXISTS source_code,
  DROP COLUMN IF EXISTS partner_name_snapshot,
  DROP COLUMN IF EXISTS partner_id,
  DROP COLUMN IF EXISTS certification_region,
  DROP COLUMN IF EXISTS issue_batch,
  DROP COLUMN IF EXISTS exam_interview_score,
  DROP COLUMN IF EXISTS exam_written_score,
  DROP COLUMN IF EXISTS issue_status_code;

ALTER TABLE org.member_certifications
  DROP CONSTRAINT IF EXISTS member_certifications_status_code_check;

ALTER TABLE org.member_certifications
  ADD CONSTRAINT member_certifications_status_code_check
  CHECK (status_code IN ('active', 'expired', 'revoked'));

DROP INDEX IF EXISTS org.idx_member_certifications_cert_no;
DROP INDEX IF EXISTS org.idx_member_certifications_partner;

ALTER TABLE org.certification_templates
  DROP COLUMN IF EXISTS is_legacy,
  DROP COLUMN IF EXISTS product_family,
  DROP COLUMN IF EXISTS direction_name,
  DROP COLUMN IF EXISTS direction_code,
  DROP COLUMN IF EXISTS certification_level,
  DROP COLUMN IF EXISTS certification_family;

DROP INDEX IF EXISTS org.idx_cert_templates_family_level_direction;

COMMIT;
