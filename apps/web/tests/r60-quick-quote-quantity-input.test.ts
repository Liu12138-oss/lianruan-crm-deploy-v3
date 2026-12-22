import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import QuickQuoteDialog from "../src/features/quote/QuickQuoteDialog.vue";

vi.mock("../src/features/product/product-catalog-client", () => ({
  查询产品树: vi.fn(async () => [
    {
      id: "cat-1",
      name: "网络准入",
      code: "CAT",
      type: "software",
      modules: [
        {
          id: "mod-1",
          categoryId: "cat-1",
          name: "准入模块",
          code: "MOD",
          features: [{ id: "feat-1", name: "准入端点", productCode: "P-1", unit: "端点" }],
        },
      ],
    },
  ]),
  查询产品套餐: vi.fn(async () => []),
  查询硬件产品: vi.fn(async () => []),
}));

vi.mock("../src/api/business-client", () => ({
  快速报价试算: vi.fn(async () => ({
    endpoints: 120,
    productIds: ["feat-1"],
    hardwareIds: [],
    items: [],
    total: 0,
    workloadDays: 0,
    workloadSummary: "",
  })),
}));

const 根目录 = process.cwd();

function 读取(路径: string): string {
  return readFileSync(resolve(根目录, 路径), "utf8");
}

describe("快速报价器数量输入", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("退格清空后保持空白，并可重新输入自定义数量", async () => {
    const 包装器 = mount(QuickQuoteDialog, {
      props: { modelValue: false },
      global: { stubs: { teleport: true } },
    });
    await 包装器.setProps({ modelValue: true });
    await flushPromises();

    const 功能勾选 = 包装器.find('.quick-quote-feature input[type="checkbox"]');
    expect(功能勾选.exists()).toBe(true);
    await 功能勾选.setValue(true);
    await flushPromises();

    const 数量输入 = 包装器.find(".quick-quote-quantity input");
    const 输入元素 = 数量输入.element as HTMLInputElement;
    expect(输入元素.value).toBe("120");

    await 数量输入.setValue("");
    expect(输入元素.value).toBe("");

    await 数量输入.setValue("5");
    expect(输入元素.value).toBe("5");

    await 数量输入.trigger("blur");
    expect(输入元素.value).toBe("5");
    包装器.unmount();
  });

  it("清空数量时保留空白草稿，失焦后再恢复默认值", () => {
    const 桌面端 = 读取("src/features/quote/QuickQuoteDialog.vue");
    const 手机端脚本 = 读取("public/mobile-app.js");
    const 手机端页面 = 读取("public/mobile.html");

    expect(桌面端).toContain("const 数量草稿 = reactive<Record<string, string>>({});");
    expect(桌面端).toContain(':value="数量展示(项)"');
    expect(桌面端).toContain('@blur="归一化数量(项)"');
    expect(桌面端).not.toContain(':value="项.数量 ?? (项.端点计价 ? 端点数量 : 1)"');

    expect(手机端脚本).toContain("quickQuote.quantityDrafts[item.key] = raw");
    expect(手机端脚本).toContain("function normalizeQuickQuoteQuantity(item)");
    expect(手机端页面).toContain(':value="quickQuoteQuantityValue(item)"');
    expect(手机端页面).toContain('@blur="normalizeQuickQuoteQuantity(item)"');
    expect(手机端页面).not.toContain(':value="item.quantity ?? (item.endpointPriced ? quickQuote.endpoints : 1)"');
  });
});
