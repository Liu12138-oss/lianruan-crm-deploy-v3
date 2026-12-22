-- S10.45：新增真实销售线索域，支持手动创建、跟进、关闭、归档和转客户报备。
-- 线索本身不进入客户报备审批链；只有转为客户报备后才复用既有客户查重和审批流程。

BEGIN;

CREATE TABLE IF NOT EXISTS crm.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  v2_source_id text UNIQUE,
  lead_no text UNIQUE,
  lead_name text NOT NULL,
  customer_name text NOT NULL,
  credit_code text,
  lead_type_code text NOT NULL DEFAULT 'ordinary_sales'
    CHECK (lead_type_code IN (
      'ordinary_sales',
      'tender',
      'security_ransomware',
      'security_data_leak',
      'security_other'
    )),
  source_code text NOT NULL,
  source_name text,
  region_id uuid NOT NULL REFERENCES org.regions(id) ON DELETE RESTRICT,
  partner_id uuid REFERENCES channel.partners(id) ON DELETE RESTRICT,
  owner_user_id uuid REFERENCES iam.users(id) ON DELETE RESTRICT,
  created_by_user_id uuid REFERENCES iam.users(id) ON DELETE RESTRICT,
  updated_by_user_id uuid REFERENCES iam.users(id) ON DELETE RESTRICT,
  contact_name text NOT NULL,
  contact_phone text NOT NULL,
  contact_email text,
  requirement_summary text NOT NULL,
  status_code text NOT NULL DEFAULT 'pending_followup'
    CHECK (status_code IN (
      'pending_followup',
      'following',
      'qualified',
      'converted',
      'closed',
      'archived'
    )),
  converted_registration_id uuid REFERENCES crm.registrations(id) ON DELETE SET NULL,
  converted_at timestamptz,
  closed_at timestamptz,
  closed_by_user_id uuid REFERENCES iam.users(id) ON DELETE RESTRICT,
  closed_reason text,
  archived_at timestamptz,
  archived_by_user_id uuid REFERENCES iam.users(id) ON DELETE RESTRICT,
  archive_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 1,
  extra_json jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_leads_region_status
  ON crm.leads(region_id, status_code, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_partner_status
  ON crm.leads(partner_id, status_code, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_owner_status
  ON crm.leads(owner_user_id, status_code, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_type_source
  ON crm.leads(lead_type_code, source_code, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS ux_leads_converted_registration
  ON crm.leads(converted_registration_id)
  WHERE converted_registration_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS crm.lead_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES crm.leads(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES iam.users(id) ON DELETE RESTRICT,
  followup_content text NOT NULL,
  followed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lead_followups_lead_time
  ON crm.lead_followups(lead_id, followed_at DESC);

CREATE TABLE IF NOT EXISTS crm.lead_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES crm.leads(id) ON DELETE CASCADE,
  event_code text NOT NULL,
  from_status_code text,
  to_status_code text,
  actor_user_id uuid REFERENCES iam.users(id) ON DELETE RESTRICT,
  reason text,
  event_at timestamptz NOT NULL DEFAULT now(),
  extra_json jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_lead_events_lead_time
  ON crm.lead_events(lead_id, event_at DESC);

-- 在既有编号函数上仅增加 lead，保留报备、报价、订单和商机的原有编号规则。
CREATE OR REPLACE FUNCTION crm.next_business_number(
  p_document_type text,
  p_submitter_username text
)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_document_type text := btrim(COALESCE(p_document_type, ''));
  v_submitter_username text := btrim(COALESCE(p_submitter_username, ''));
  v_counter_username text;
  v_business_date date := (now() AT TIME ZONE 'Asia/Shanghai')::date;
  v_current_value integer;
  v_prefix text;
  v_business_number text;
  v_已占用 boolean;
BEGIN
  IF v_document_type NOT IN ('registration', 'quote', 'order', 'opportunity', 'lead') THEN
    RAISE EXCEPTION '不支持的业务编号类型：%', v_document_type;
  END IF;

  IF v_document_type IN ('registration', 'quote', 'order', 'lead') AND v_submitter_username = '' THEN
    RAISE EXCEPTION '生成业务编号时缺少提报账号。';
  END IF;

  v_counter_username := CASE
    WHEN v_document_type IN ('opportunity', 'lead') THEN 'global'
    ELSE lower(v_submitter_username)
  END;
  v_prefix := CASE v_document_type
    WHEN 'registration' THEN 'BB'
    WHEN 'quote' THEN 'BJ'
    WHEN 'order' THEN 'LS'
    WHEN 'lead' THEN 'XS'
    ELSE 'SJ'
  END;

  LOOP
    INSERT INTO crm.business_number_counters (
      document_type, submitter_username, business_date, current_value
    )
    VALUES (v_document_type, v_counter_username, v_business_date, 1)
    ON CONFLICT (document_type, submitter_username, business_date)
    DO UPDATE SET current_value = crm.business_number_counters.current_value + 1
    RETURNING current_value INTO v_current_value;

    IF v_current_value > 9999 THEN
      RAISE EXCEPTION '业务编号日流水已超过四位上限：类型 %，账号 %，日期 %。',
        v_document_type, v_counter_username, to_char(v_business_date, 'YYYYMMDD');
    END IF;

    v_business_number := CASE
      WHEN v_document_type IN ('opportunity', 'lead')
        THEN v_prefix || '-' || to_char(v_business_date, 'YYYYMMDD') || '-' || lpad(v_current_value::text, 4, '0')
      ELSE v_prefix || '-' || v_counter_username || '-' || to_char(v_business_date, 'YYYYMMDD') || '-' || lpad(v_current_value::text, 4, '0')
    END;

    v_已占用 := CASE v_document_type
      WHEN 'registration' THEN EXISTS (
        SELECT 1 FROM crm.registrations WHERE registration_no = v_business_number
      )
      WHEN 'opportunity' THEN EXISTS (
        SELECT 1 FROM crm.opportunities WHERE opportunity_no = v_business_number
      )
      WHEN 'quote' THEN EXISTS (
        SELECT 1 FROM crm.quotes WHERE quote_no = v_business_number
      )
      WHEN 'lead' THEN EXISTS (
        SELECT 1 FROM crm.leads WHERE lead_no = v_business_number
      )
      ELSE EXISTS (
        SELECT 1 FROM crm.orders WHERE order_no = v_business_number
      )
    END;

    IF NOT v_已占用 THEN
      RETURN v_business_number;
    END IF;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION crm.next_business_number(text, text)
  IS '生成报备、报价、订单、商机或线索业务编号；报备、报价、订单按提报账号递增，商机和线索按自然日全局递增。';

COMMENT ON TABLE crm.leads IS '销售线索主档；关闭和归档只变更状态，不做物理删除。';
COMMENT ON COLUMN crm.leads.converted_registration_id IS '线索转客户报备后关联的唯一报备编号；驳回重提沿用该报备。';

COMMIT;

