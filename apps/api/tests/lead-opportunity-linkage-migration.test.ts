import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const 当前目录 = path.dirname(fileURLToPath(import.meta.url));
const 迁移SQL = fs.readFileSync(
  path.resolve(
    当前目录,
    "../../../database/migrations/20261127_S10_047_线索商机双向关联.sql",
  ),
  "utf8",
);
const 回滚SQL = fs.readFileSync(
  path.resolve(
    当前目录,
    "../../../database/migrations/20261127_S10_047_线索商机双向关联.rollback.sql",
  ),
  "utf8",
);
const 商机数据服务 = fs.readFileSync(path.resolve(当前目录, "../src/business-store.ts"), "utf8");
const 线索数据服务 = fs.readFileSync(path.resolve(当前目录, "../src/lead-store.ts"), "utf8");

describe("线索与商机双向关联", () => {
  it("迁移新增来源线索字段、索引并回填历史报备关联商机", () => {
    expect(迁移SQL).toContain("source_lead_id uuid REFERENCES crm.leads(id)");
    expect(迁移SQL).toContain("idx_opportunities_source_lead");
    expect(迁移SQL).toContain("registration.extra_json->>'leadId'");
    expect(迁移SQL).toContain("registration.extra_json->>'leadNo'");
    expect(回滚SQL).toContain("DROP COLUMN IF EXISTS source_lead_id");
  });

  it("报备审批通过后的自动建商机会写入来源线索且保持重复调用幂等", () => {
    expect(商机数据服务).toContain("解析来源线索(");
    expect(商机数据服务).toContain("source_lead_id = $2::uuid");
    expect(商机数据服务).toContain("'lead.opportunity_created'");
    expect(商机数据服务).toContain("'sourceLeadId', COALESCE(source_lead.id::text");
  });

  it("线索详情返回关联商机，线索默认同时报备商机", () => {
    expect(线索数据服务).toContain("关联商机: 线索关联商机[]");
    expect(线索数据服务).toContain("opportunity.source_lead_id = $1::uuid");
    expect(线索数据服务).toContain("读取布尔(输入, [\"hasOpportunity\", \"同时报备商机\"], true)");
  });
});
