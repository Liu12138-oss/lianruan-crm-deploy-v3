import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const 当前目录 = path.dirname(fileURLToPath(import.meta.url));
const 迁移SQL = fs.readFileSync(
  path.resolve(
    当前目录,
    "../../../database/migrations/20261201_S10_051_线索企业画像与批量处理.sql",
  ),
  "utf8",
);
const 回滚SQL = fs.readFileSync(
  path.resolve(
    当前目录,
    "../../../database/migrations/20261201_S10_051_线索企业画像与批量处理.rollback.sql",
  ),
  "utf8",
);
const 线索数据服务 = fs.readFileSync(path.resolve(当前目录, "../src/lead-store.ts"), "utf8");
const 线索路由 = fs.readFileSync(path.resolve(当前目录, "../src/lead-routes.ts"), "utf8");

describe("线索企业画像与批量处理", () => {
  it("迁移新增画像字段、价值等级约束和列表索引", () => {
    for (const 字段 of [
      "industry",
      "enterprise_scale",
      "customer_qualification",
      "province",
      "city",
      "district",
      "pricing_strategy",
      "security_demand_amount",
      "key_signals_json",
      "tender_info_json",
      "value_level",
    ]) {
      expect(迁移SQL).toContain(字段);
    }
    expect(迁移SQL).toContain("leads_value_level_check");
    expect(迁移SQL).toContain("idx_leads_status_updated");
    expect(迁移SQL).toContain("idx_leads_partner_dispatch");
    expect(回滚SQL).toContain("DROP COLUMN IF EXISTS value_level");
  });

  it("后端提供六项区域指标、批量派发和导入预检", () => {
    expect(线索数据服务).toContain("待派发");
    expect(线索数据服务).toContain("已转商机");
    expect(线索数据服务).toContain("public async 批量分派渠道");
    expect(线索数据服务).toContain("public async 校验导入行");
    expect(线索路由).toContain('router.post("/leads/batch/assign"');
    expect(线索路由).toContain('router.post("/leads/import/preview"');
    expect(线索路由).toContain('router.post("/leads/import/execute"');
  });

  it("线索转客户报备自动带入企业画像", () => {
    expect(线索数据服务).toContain("customerQualification: 当前.客户资质");
    expect(线索数据服务).toContain("address: [当前.省份, 当前.城市, 当前.区县]");
  });
});
