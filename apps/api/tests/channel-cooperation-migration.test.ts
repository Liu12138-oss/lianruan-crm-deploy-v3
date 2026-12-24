import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 正向迁移路径 = resolve(
  process.cwd(),
  "../../database/migrations/20261224_S10_060_渠道商合作状态与期限.sql",
);
const 回滚迁移路径 = resolve(
  process.cwd(),
  "../../database/migrations/20261224_S10_060_渠道商合作状态与期限.rollback.sql",
);

describe("渠道商合作状态与期限迁移", () => {
  it("新增独立合作状态、起止日期、约束和索引", async () => {
    const 迁移 = await readFile(正向迁移路径, "utf8");

    expect(迁移).toContain("cooperation_status_code text NOT NULL DEFAULT 'active'");
    expect(迁移).toContain("cooperation_start_date date");
    expect(迁移).toContain("cooperation_end_date date");
    expect(迁移).toContain("partners_cooperation_status_code_check");
    expect(迁移).toContain("partners_cooperation_date_range_check");
    expect(迁移).toContain("idx_partners_cooperation_status");
    expect(迁移).toContain("idx_partners_cooperation_end_date");
    expect(迁移).not.toContain("UPDATE channel.partners");
  });

  it("回滚删除新增字段、约束和索引，不修改既有状态和数据", async () => {
    const 回滚 = await readFile(回滚迁移路径, "utf8");

    expect(回滚).toContain("DROP INDEX IF EXISTS channel.idx_partners_cooperation_status");
    expect(回滚).toContain("DROP INDEX IF EXISTS channel.idx_partners_cooperation_end_date");
    expect(回滚).toContain("DROP CONSTRAINT IF EXISTS partners_cooperation_date_range_check");
    expect(回滚).toContain("DROP CONSTRAINT IF EXISTS partners_cooperation_status_code_check");
    expect(回滚).toContain("DROP COLUMN IF EXISTS cooperation_status_code");
    expect(回滚).not.toContain("UPDATE channel.partners");
  });
});
