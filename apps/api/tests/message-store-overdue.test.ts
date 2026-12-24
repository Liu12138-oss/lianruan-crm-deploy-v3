import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { 创建消息数据服务 } from "../src/message-store.js";

describe("消息数据服务超30天未跟进查询", () => {
  it("按负责人、渠道管理员和区管范围查询超过30天对象并转换返回结构", async () => {
    const 用户编号 = "c1d7fe44-0f71-4fc2-9c29-7ab62139c029";
    const 查询记录: Array<{ 语句: string; 参数: unknown[] }> = [];
    const 连接池 = {
      query: async (语句: string, 参数: unknown[] = []) => {
        查询记录.push({ 语句, 参数 });
        if (语句.includes("FROM iam.users") && 语句.includes("lower(username)")) {
          return { rows: [{ id: 用户编号 }] };
        }
        if (语句.includes("WITH 会话用户 AS")) {
          return {
            rows: [
              {
                aggregate_type: "registration",
                aggregate_id: "a941e15c-b180-4dc2-88f4-84f74c4feaa1",
                business_no: "BB-zuomeijun-20260815-0001",
                customer_name: "常州同惠电子股份有限公司",
                owner_name: "左梅君",
                partner_name: "江苏汉联网络科技有限公司",
                region_name: "江苏区",
                last_progress_date: "2026-08-15",
                inactive_days: 130,
                total: "13",
                registration_count: "10",
                opportunity_count: "3",
              },
              {
                aggregate_type: "opportunity",
                aggregate_id: "b941e15c-b180-4dc2-88f4-84f74c4feaa2",
                business_no: "SJ-20260723-0001",
                customer_name: "常州中能电力科技有限公司",
                owner_name: "左梅君",
                partner_name: "江苏汉联网络科技有限公司",
                region_name: "江苏区",
                last_progress_date: "2026-07-23",
                inactive_days: 153,
                total: "13",
                registration_count: "10",
                opportunity_count: "3",
              },
            ],
          };
        }
        throw new Error(`未覆盖的数据库语句：${语句}`);
      },
    } as unknown as Pool;
    const 服务 = 创建消息数据服务({ pool: 连接池 });

    const 结果 = await 服务.查询超30天未跟进({ username: "zuomeijun" }, 20);

    expect(结果).toEqual({
      total: 13,
      registrationCount: 10,
      opportunityCount: 3,
      items: [
        {
          aggregateType: "registration",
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
          aggregateType: "opportunity",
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
    });

    const 超期查询 = 查询记录.find((记录) => 记录.语句.includes("WITH 会话用户 AS"));
    expect(超期查询?.参数).toEqual([用户编号, 20]);
    expect(超期查询?.语句).toContain("partner_admin");
    expect(超期查询?.语句).toContain("region_manager");
    expect(超期查询?.语句).toContain("inactive_days > 30");
    expect(超期查询?.语句).toContain("COUNT(*) OVER()");
  });

  it("没有超过30天对象时返回空汇总", async () => {
    const 连接池 = {
      query: async (语句: string) => {
        if (语句.includes("FROM iam.users") && 语句.includes("lower(username)")) {
          return { rows: [{ id: "c1d7fe44-0f71-4fc2-9c29-7ab62139c029" }] };
        }
        if (语句.includes("WITH 会话用户 AS")) return { rows: [] };
        throw new Error(`未覆盖的数据库语句：${语句}`);
      },
    } as unknown as Pool;
    const 服务 = 创建消息数据服务({ pool: 连接池 });

    await expect(服务.查询超30天未跟进({ username: "zuomeijun" }, 20)).resolves.toEqual({
      total: 0,
      registrationCount: 0,
      opportunityCount: 0,
      items: [],
    });
  });
});
