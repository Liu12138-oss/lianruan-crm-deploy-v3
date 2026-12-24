import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 测试状态 = vi.hoisted(() => ({
  路径: "/admin/dashboard",
  查询提醒: vi.fn(),
  路由推送: vi.fn(),
}));

vi.mock("vue-router", async (importOriginal) => {
  const 原始 = await importOriginal<typeof import("vue-router")>();
  return {
    ...原始,
    useRoute: () => ({ path: 测试状态.路径 }),
    useRouter: () => ({ push: 测试状态.路由推送 }),
  };
});

vi.mock("../src/api/message-client.js", () => ({
  查询超30天未跟进提醒: 测试状态.查询提醒,
}));

import InactivityOverdueReminder from "../src/components/InactivityOverdueReminder.vue";

const 测试提醒 = {
  total: 3,
  registrationCount: 2,
  opportunityCount: 1,
  items: [
    {
      aggregateType: "registration" as const,
      aggregateId: "a941e15c-b180-4dc2-88f4-84f74c4feaa1",
      businessNo: "BB-zuomeijun-20260815-0001",
      customerName: "常州同惠电子股份有限公司",
      ownerName: "左梅君",
      partnerName: "江苏汉联网络科技有限公司",
      regionName: "江苏区",
      lastProgressDate: "2026-08-15",
      inactiveDays: 130,
    },
    {
      aggregateType: "opportunity" as const,
      aggregateId: "b941e15c-b180-4dc2-88f4-84f74c4feaa2",
      businessNo: "SJ-20260723-0001",
      customerName: "常州中能电力科技有限公司",
      ownerName: "左梅君",
      partnerName: "江苏汉联网络科技有限公司",
      regionName: "江苏区",
      lastProgressDate: "2026-07-23",
      inactiveDays: 153,
    },
  ],
};

function 挂载组件() {
  return mount(InactivityOverdueReminder, {
    global: {
      stubs: {
        Teleport: true,
      },
    },
  });
}

describe("超过30天未跟进登录提醒", () => {
  beforeEach(() => {
    window.localStorage.clear();
    测试状态.路径 = "/admin/dashboard";
    测试状态.查询提醒.mockReset();
    测试状态.路由推送.mockReset();
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("每次登录后展示一次提醒，刷新不重复，重新登录后再次展示", async () => {
    测试状态.查询提醒.mockResolvedValue(测试提醒);

    const 首次 = 挂载组件();
    await flushPromises();
    expect(首次.find(".overdue-login-modal").exists()).toBe(true);
    expect(首次.text()).toContain("当前有 3 条记录超过 30 天未跟进");
    expect(首次.text()).toContain("客户 2 条、商机 1 条");
    expect(首次.text()).toContain("常州同惠电子股份有限公司");
    expect(首次.text()).toContain("已 153 天未跟进");
    expect(window.localStorage.getItem("lianruan_overdue_login_prompted_admin")).toBe("1");
    首次.unmount();

    const 刷新 = 挂载组件();
    await flushPromises();
    expect(刷新.find(".overdue-login-modal").exists()).toBe(false);
    expect(测试状态.查询提醒).toHaveBeenCalledTimes(1);
    刷新.unmount();

    window.localStorage.removeItem("lianruan_overdue_login_prompted_admin");
    const 重新登录 = 挂载组件();
    await flushPromises();
    expect(重新登录.find(".overdue-login-modal").exists()).toBe(true);
    expect(测试状态.查询提醒).toHaveBeenCalledTimes(2);
    重新登录.unmount();
  });

  it("无超期对象时不弹窗，并记录本次登录已检查", async () => {
    测试状态.查询提醒.mockResolvedValue({
      total: 0,
      registrationCount: 0,
      opportunityCount: 0,
      items: [],
    });

    const 首次 = 挂载组件();
    await flushPromises();
    expect(首次.find(".overdue-login-modal").exists()).toBe(false);
    expect(window.localStorage.getItem("lianruan_overdue_login_prompted_admin")).toBe("1");
    首次.unmount();

    const 刷新 = 挂载组件();
    await flushPromises();
    expect(测试状态.查询提醒).toHaveBeenCalledTimes(1);
    刷新.unmount();
  });

  it("点击查看按钮跳转到对应客户或商机列表", async () => {
    测试状态.查询提醒.mockResolvedValue(测试提醒);
    const 包装 = 挂载组件();
    await flushPromises();

    await 包装.find(".modal-footer .btn-default").trigger("click");
    expect(测试状态.路由推送).toHaveBeenCalledWith("/admin/registration");
    expect(测试状态.路由推送).toHaveBeenCalledTimes(1);
    包装.unmount();
  });

  it("渠道端使用独立登录标记，布局与登录清理逻辑已接入", async () => {
    测试状态.路径 = "/partner/dashboard";
    测试状态.查询提醒.mockResolvedValue(测试提醒);
    const 包装 = 挂载组件();
    await flushPromises();

    expect(包装.find(".overdue-login-modal").exists()).toBe(true);
    expect(window.localStorage.getItem("lianruan_overdue_login_prompted_partner")).toBe("1");
    包装.unmount();

    const [认证客户端, 管理布局, 渠道布局] = await Promise.all([
      readFile(resolve(process.cwd(), "src/api/auth-client.ts"), "utf8"),
      读取布局("AdminLayout.vue"),
      读取布局("PartnerLayout.vue"),
    ]);
    expect(认证客户端).toContain('"lianruan_overdue_login_prompted_admin"');
    expect(认证客户端).toContain('"lianruan_overdue_login_prompted_partner"');
    expect(管理布局).toContain("InactivityOverdueReminder");
    expect(渠道布局).toContain("InactivityOverdueReminder");
  });
});

function 读取布局(文件名: string): Promise<string> {
  return readFile(resolve(process.cwd(), "src/layouts", 文件名), "utf8");
}
