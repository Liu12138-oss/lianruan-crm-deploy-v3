import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const 当前目录 = path.dirname(fileURLToPath(import.meta.url));
const 线索迁移 = fs.readFileSync(
  path.resolve(当前目录, "../../../database/migrations/20261127_S10_045_线索手动创建与转报备.sql"),
  "utf8",
);
const 约束修正迁移 = fs.readFileSync(
  path.resolve(当前目录, "../../../database/migrations/20261127_S10_046_线索编号计数器约束修正.sql"),
  "utf8",
);

describe("线索业务编号迁移", () => {
  it("编号函数放行 lead 并使用 XS 前缀", () => {
    expect(线索迁移).toContain("'opportunity', 'lead'");
    expect(线索迁移).toContain("WHEN 'lead' THEN 'XS'");
    expect(线索迁移).toContain("FROM crm.leads WHERE lead_no = v_business_number");
  });

  it("计数器约束迁移先删除旧约束并把 lead 加入白名单", () => {
    const 删除位置 = 约束修正迁移.indexOf(
      "DROP CONSTRAINT IF EXISTS business_number_counters_document_type_check",
    );
    const 新增位置 = 约束修正迁移.indexOf(
      "ADD CONSTRAINT business_number_counters_document_type_check",
    );
    expect(删除位置).toBeGreaterThan(-1);
    expect(新增位置).toBeGreaterThan(删除位置);
    expect(约束修正迁移).toMatch(
      /document_type IN \('registration', 'quote', 'order', 'opportunity', 'lead'\)/,
    );
  });
});
