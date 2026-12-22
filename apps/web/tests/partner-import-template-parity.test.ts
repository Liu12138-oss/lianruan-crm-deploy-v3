import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

describe("渠道商导入预检字段", () => {
  it("与 V2 模板保持 32 列且包含主要行业", async () => {
    const 页面文本 = await readFile(
      resolve(process.cwd(), "src/features/import-export/BusinessImportPage.vue"),
      "utf8",
    );
    const 渠道商配置 = 页面文本.match(/partners:\s*\{([\s\S]*?)\n  staff:/)?.[1] || "";
    const 字段 = [...渠道商配置.matchAll(/\{ 键: "([^"]+)", 名称: "([^"]+)" \}/g)].map(
      (匹配) => [匹配[1], 匹配[2]],
    );

    expect(字段).toHaveLength(32);
    expect(字段[4]).toEqual(["bigRegion", "大区"]);
    expect(字段[23]).toEqual(["dataSource", "资料来源"]);
    expect(字段[24]).toEqual(["mainIndustry", "主要行业"]);
    expect(字段[25]).toEqual(["customerIndustries", "主要客户或行业"]);
  });
});
