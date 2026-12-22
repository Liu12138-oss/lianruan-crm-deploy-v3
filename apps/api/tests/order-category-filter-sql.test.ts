import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("订单产品大类筛选字段", () => {
  it("订单列表 SQL 增量返回产品分类，且不改变既有明细字段", async () => {
    const 源码 = await readFile(resolve(process.cwd(), "src/business-store.ts"), "utf8");

    expect(源码).toContain("'categoryCode', COALESCE(产品分类.category_code, '')");
    expect(源码).toContain("'categoryName', COALESCE(产品分类.category_name, '')");
    expect(源码).toContain("'categoryNames', COALESCE(产品分类.category_names, '[]'::jsonb)");
    expect(源码).toContain("catalog.product_categories c ON c.id = m.category_id");
    expect(源码).toContain("catalog.package_items pi");
    expect(源码).toContain("'itemName', oi.item_name");
    expect(源码).toContain("'productRefType', qi.product_ref_type");
    expect(源码).toContain("'lineAmount', oi.line_amount");
  });
});
