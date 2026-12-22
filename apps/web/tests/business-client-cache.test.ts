import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  查询阶段9全部,
  清空阶段9列表缓存,
  请求,
  type 阶段9记录,
} from "../src/api/business-client.js";

const 商机记录: 阶段9记录 = {
  id: "opportunity-cache-1",
  编号: "SJ-CACHE-1",
  类型: "商机",
  标题: "缓存测试商机",
  客户名称: "缓存测试客户",
  渠道名称: "缓存测试渠道",
  负责人: "测试人",
  区域: "湘鄂区",
  状态: "active",
  状态名称: "进行中",
  金额: 1000,
  创建时间: "2026-11-24T00:00:00.000Z",
  更新时间: "2026-11-24T00:00:00.000Z",
  原始数据: {},
};

function 列表响应() {
  return new Response(
    JSON.stringify({
      success: true,
      data: { 数据: [商机记录], 分页: { 页码: 1, 每页: 100, 总数: 1 } },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("阶段九列表短时缓存", () => {
  beforeEach(() => {
    清空阶段9列表缓存();
  });

  afterEach(() => {
    清空阶段9列表缓存();
    vi.unstubAllGlobals();
  });

  it("相同模块和查询参数复用同一次请求", async () => {
    const 调用 = vi.fn(async () => 列表响应());
    vi.stubGlobal("fetch", 调用);

    const 第一次 = await 查询阶段9全部("opportunities");
    const 第二次 = await 查询阶段9全部("opportunities");

    expect(调用).toHaveBeenCalledTimes(1);
    expect(第二次.总数).toBe(第一次.总数);
    expect(第二次.数据).not.toBe(第一次.数据);
  });

  it("查询参数不同则分别读取", async () => {
    const 调用 = vi.fn(async () => 列表响应());
    vi.stubGlobal("fetch", 调用);

    await 查询阶段9全部("opportunities");
    await 查询阶段9全部("opportunities", { region: "湘鄂区" });

    expect(调用).toHaveBeenCalledTimes(2);
  });

  it("业务写入成功后清空缓存，下一次读取重新请求", async () => {
    const 调用 = vi.fn(async (地址: RequestInfo | URL) => {
      if (String(地址).includes("/api/opportunities/cache-1")) {
        return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return 列表响应();
    });
    vi.stubGlobal("fetch", 调用);

    await 查询阶段9全部("opportunities");
    await 请求("/api/opportunities/cache-1", { method: "PUT", body: JSON.stringify({}) });
    await 查询阶段9全部("opportunities");

    expect(调用).toHaveBeenCalledTimes(3);
  });
});
