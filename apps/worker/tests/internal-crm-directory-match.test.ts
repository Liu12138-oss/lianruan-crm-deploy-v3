import { describe, expect, it } from "vitest";

import type { 内部Crm目录用户 } from "../src/internal-crm-client.js";
import { type 待匹配区管, 匹配唯一内部Crm用户 } from "../src/internal-crm-directory-match.js";

function 目录用户(覆盖: Partial<内部Crm目录用户>): 内部Crm目录用户 {
  return {
    internalCrmUserId: "2223986",
    displayName: "汪春朝",
    email: "wangchunchao@leagsoft.com",
    departmentId: "5772",
    departmentName: "大北区-北区（政府企业）-销售",
    statusCode: "visible",
    usable: true,
    ...覆盖,
  };
}

function 区管(覆盖: Partial<待匹配区管> = {}): 待匹配区管 {
  return {
    userId: "33333333-3333-4333-8333-333333333333",
    username: "wangchunchao",
    displayName: "汪春朝",
    email: "wangchunchao@leagsoft.com",
    ...覆盖,
  };
}

describe("内部 CRM 区管自动匹配规则", () => {
  it("邮箱完全一致优先，即使存在同名其他用户也按邮箱命中", () => {
    const 匹配 = 匹配唯一内部Crm用户(
      区管(),
      [
        目录用户({ internalCrmUserId: "2223986", displayName: "汪春朝" }),
        目录用户({
          internalCrmUserId: "2229999",
          displayName: "汪春朝",
          email: "another@leagsoft.com",
        }),
      ],
      new Set(),
    );
    expect(匹配).toMatchObject({
      internalCrmUserId: "2223986",
      internalCrmUsername: "汪春朝",
      internalCrmDepartmentId: "5772",
      matchBy: "email",
    });
  });

  it("邮箱存在但未命中时回退到唯一同名候选", () => {
    const 匹配 = 匹配唯一内部Crm用户(
      区管({ email: "old-email@leagsoft.com" }),
      [目录用户()],
      new Set(),
    );
    expect(匹配?.internalCrmUserId).toBe("2223986");
    expect(匹配?.matchBy).toBe("name");
  });

  it("邮箱命中多个或命中停用账号时不按姓名兜底", () => {
    const 多邮箱 = 匹配唯一内部Crm用户(
      区管(),
      [目录用户({ internalCrmUserId: "2223986" }), 目录用户({ internalCrmUserId: "2223987" })],
      new Set(),
    );
    expect(多邮箱).toBeNull();

    const 停用邮箱 = 匹配唯一内部Crm用户(区管(), [目录用户({ usable: false })], new Set());
    expect(停用邮箱).toBeNull();
  });

  it("同名多候选、停用候选、空姓名或已占用编号均不自动绑定", () => {
    expect(
      匹配唯一内部Crm用户(
        区管({ email: "" }),
        [目录用户({ internalCrmUserId: "2223986" }), 目录用户({ internalCrmUserId: "2223987" })],
        new Set(),
      ),
    ).toBeNull();
    expect(
      匹配唯一内部Crm用户(区管({ email: "" }), [目录用户({ usable: false })], new Set()),
    ).toBeNull();
    expect(
      匹配唯一内部Crm用户(区管({ displayName: "", email: "" }), [目录用户()], new Set()),
    ).toBeNull();
    expect(匹配唯一内部Crm用户(区管({ email: "" }), [目录用户()], new Set(["2223986"]))).toBeNull();
  });
});
