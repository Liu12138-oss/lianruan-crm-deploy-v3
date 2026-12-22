import { describe, expect, it } from "vitest";

import type { 内部Crm目录用户 } from "../src/api/internal-crm-sync-client.js";
import {
  type 内部Crm映射草稿行,
  可以填入唯一候选,
  唯一内部Crm候选,
  映射有未保存变更,
} from "../src/features/platform/internal-crm-mapping-draft.js";

function 目录用户(编号: string, 姓名: string): 内部Crm目录用户 {
  return {
    internalCrmUserId: 编号,
    displayName: 姓名,
    email: `${编号}@example.com`,
    departmentId: "5649",
    departmentName: "大东区-江苏区",
    statusCode: "visible",
    usable: true,
    syncedAt: "2026-12-15T08:00:00.000Z",
  };
}

function 映射行(覆盖: Partial<内部Crm映射草稿行> = {}): 内部Crm映射草稿行 {
  return {
    userId: "11111111-1111-4111-8111-111111111111",
    username: "liuchengzhou",
    displayName: "刘成洲",
    email: "liuchengzhou@leagsoft.com",
    regionName: "江苏区",
    internalCrmUserId: "",
    internalCrmUsername: "",
    internalCrmDepartmentId: "",
    statusCode: "unmapped",
    选中候选编号: "",
    草稿: {
      internalCrmUserId: "",
      internalCrmUsername: "",
      internalCrmDepartmentId: "",
      statusCode: "active",
    },
    ...覆盖,
  };
}

describe("内部 CRM 区管映射草稿", () => {
  it("只有一个同名候选时允许填入，多个候选时不猜测", () => {
    const 唯一候选行 = 映射行({ internalCrmCandidates: [目录用户("2224456", "刘成洲")] });
    expect(唯一内部Crm候选(唯一候选行)?.internalCrmUserId).toBe("2224456");
    expect(可以填入唯一候选(唯一候选行)).toBe(true);

    const 多候选行 = 映射行({
      internalCrmCandidates: [目录用户("2224456", "刘成洲"), 目录用户("2224999", "刘成洲")],
    });
    expect(唯一内部Crm候选(多候选行)).toBeNull();
    expect(可以填入唯一候选(多候选行)).toBe(false);
  });

  it("已填写不同手工编号时不覆盖，相同编号时允许继续填入", () => {
    const 候选 = 目录用户("2224456", "刘成洲");
    const 手工编号行 = 映射行({
      internalCrmCandidates: [候选],
      草稿: {
        internalCrmUserId: "9999999",
        internalCrmUsername: "手工账号",
        internalCrmDepartmentId: "",
        statusCode: "active",
      },
    });
    expect(可以填入唯一候选(手工编号行)).toBe(false);

    const 相同编号行 = 映射行({
      internalCrmCandidates: [候选],
      草稿: {
        internalCrmUserId: "2224456",
        internalCrmUsername: "",
        internalCrmDepartmentId: "",
        statusCode: "active",
      },
    });
    expect(可以填入唯一候选(相同编号行)).toBe(true);
  });

  it("检测编号、姓名、部门和状态是否发生未保存变更", () => {
    const 未修改 = 映射行({
      internalCrmUserId: "2224456",
      internalCrmUsername: "刘成洲",
      internalCrmDepartmentId: "5649",
      statusCode: "active",
      草稿: {
        internalCrmUserId: "2224456",
        internalCrmUsername: "刘成洲",
        internalCrmDepartmentId: "5649",
        statusCode: "active",
      },
    });
    expect(映射有未保存变更(未修改)).toBe(false);

    expect(
      映射有未保存变更({
        ...未修改,
        草稿: { ...未修改.草稿, internalCrmDepartmentId: "5772" },
      }),
    ).toBe(true);
    expect(
      映射有未保存变更({
        ...未修改,
        草稿: { ...未修改.草稿, statusCode: "disabled" },
      }),
    ).toBe(true);
    expect(
      映射有未保存变更({
        ...未修改,
        草稿: { ...未修改.草稿, internalCrmUserId: "" },
      }),
    ).toBe(false);
  });
});
