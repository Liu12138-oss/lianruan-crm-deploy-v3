import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const 根目录 = process.cwd();

async function 读取(路径: string): Promise<string> {
  return readFile(resolve(根目录, 路径), "utf8");
}

describe("产品报价可组合维保服务", () => {
  it("产品目录保留维保服务，套餐报价下维保服务仍可勾选", async () => {
    const 报价页 = await 读取("src/features/quote/QuoteCreatePage.vue");

    expect(报价页).toContain("const 功能模块列表 = computed(() => 全部功能模块.value);");
    expect(报价页).toContain("const 维保产品编号集合");
    expect(报价页).toContain("return 是维保报价产品(产品);");
    expect(报价页).toContain(':disabled="!可勾选产品(功能.产品)"');
    expect(报价页).toContain(':disabled="!模块可勾选(模块)"');
    expect(报价页).toContain("维保服务合计");
    expect(报价页).toContain("维保明细.length");
  });

  it("维保商机仍只展示和接受维保服务项", async () => {
    const 报价页 = await 读取("src/features/quote/QuoteCreatePage.vue");

    expect(报价页).toContain("if (是维保报价.value) return 维保服务列表.value;");
    expect(报价页).toContain("if (是维保报价.value) return 是维保报价产品(产品);");
  });
});
