import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 正向迁移路径 = resolve(
  process.cwd(),
  "../../database/migrations/20261223_S10_059_客户商机未跟进升级提醒.sql",
);
const 回滚迁移路径 = resolve(
  process.cwd(),
  "../../database/migrations/20261223_S10_059_客户商机未跟进升级提醒.rollback.sql",
);

describe("客户商机未跟进升级提醒迁移", () => {
  it("放开未跟进类型并写入两条默认启用规则", async () => {
    const 迁移 = await readFile(正向迁移路径, "utf8");

    expect(迁移).toContain("reminder_type IN ('expiry', 'inactivity', 'event')");
    expect(迁移).toContain("'m3_registration_inactivity'");
    expect(迁移).toContain("'m3_opportunity_inactivity'");
    expect(迁移).toContain("ARRAY[7,14,30]");
    expect(迁移).toContain('{"type":"inactivity_escalation"}');
    expect(迁移).toContain('"in_app","wecom_app","email"');
  });

  it("回滚取消未完成计划并恢复提醒类型约束", async () => {
    const 回滚 = await readFile(回滚迁移路径, "utf8");

    expect(回滚).toContain("status_code = 'cancelled'");
    expect(回滚).toContain("DELETE FROM message.reminder_rules");
    expect(回滚).toContain("DELETE FROM message.reminder_templates");
    expect(回滚).toContain("reminder_type IN ('expiry', 'event')");
  });
});
