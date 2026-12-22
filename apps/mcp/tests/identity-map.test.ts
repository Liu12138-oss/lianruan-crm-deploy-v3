import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { McpIdentityMapError, 加载MCP身份映射, 查询身份映射 } from "../src/auth/identity-map.js";

const 签发方 = "https://iam.example.com";
const 临时目录列表: string[] = [];

afterEach(() => {
  for (const 目录 of 临时目录列表.splice(0)) fs.rmSync(目录, { recursive: true, force: true });
});

describe("MCP显式身份映射", () => {
  it("按issuer和subject绑定唯一V3用户", () => {
    const 文件 = 写入映射([
      { issuer: 签发方, subject: "iam-sub-001", userId: "11111111-1111-4111-8111-111111111111" },
    ]);

    const 映射 = 加载MCP身份映射(文件, 签发方);

    expect(查询身份映射(映射, 签发方, "iam-sub-001")).toMatchObject({
      userId: "11111111-1111-4111-8111-111111111111",
    });
    expect(查询身份映射(映射, 签发方, "other-sub")).toBeNull();
  });

  it("拒绝重复的issuer和subject组合", () => {
    const 文件 = 写入映射([
      { issuer: 签发方, subject: "same-sub", userId: "11111111-1111-4111-8111-111111111111" },
      { issuer: 签发方, subject: "same-sub", userId: "22222222-2222-4222-8222-222222222222" },
    ]);

    expect(() => 加载MCP身份映射(文件, 签发方)).toThrow("重复的issuer与subject组合");
  });

  it("拒绝同一V3用户绑定多个IAM主体", () => {
    const 文件 = 写入映射([
      { issuer: 签发方, subject: "sub-a", userId: "11111111-1111-4111-8111-111111111111" },
      { issuer: 签发方, subject: "sub-b", userId: "11111111-1111-4111-8111-111111111111" },
    ]);

    expect(() => 加载MCP身份映射(文件, 签发方)).toThrow("同一个V3用户不能绑定多个IAM主体");
  });

  it("拒绝未知字段、错误签发方和非法用户编号", () => {
    const 未知字段文件 = 写入映射([
      {
        issuer: 签发方,
        subject: "sub-a",
        userId: "11111111-1111-4111-8111-111111111111",
        username: "alice",
      },
    ]);
    expect(() => 加载MCP身份映射(未知字段文件, 签发方)).toThrow(McpIdentityMapError);

    const 错误签发方文件 = 写入映射([
      {
        issuer: "https://other-iam.example.com",
        subject: "sub-a",
        userId: "11111111-1111-4111-8111-111111111111",
      },
    ]);
    expect(() => 加载MCP身份映射(错误签发方文件, 签发方)).toThrow("不一致");

    const 非法用户文件 = 写入映射([{ issuer: 签发方, subject: "sub-a", userId: "not-a-uuid" }]);
    expect(() => 加载MCP身份映射(非法用户文件, 签发方)).toThrow("不是合法UUID");
  });

  it("文件缺失、JSON损坏或绑定为空时拒绝启动", () => {
    expect(() => 加载MCP身份映射("/tmp/not-exists-mcp-identity.json")).toThrow("不存在");

    const 损坏文件 = 写入原始内容("{not-json");
    expect(() => 加载MCP身份映射(损坏文件, 签发方)).toThrow("不是合法JSON");

    const 空文件 = 写入映射([]);
    expect(() => 加载MCP身份映射(空文件, 签发方)).toThrow("必须是非空数组");
  });
});

function 写入映射(
  bindings: Array<{ issuer: string; subject: string; userId: string; [key: string]: unknown }>,
): string {
  return 写入原始内容(JSON.stringify({ version: 1, bindings }, null, 2));
}

function 写入原始内容(内容: string): string {
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "v3-mcp-identity-"));
  临时目录列表.push(目录);
  const 文件 = path.join(目录, "identity-map.json");
  fs.writeFileSync(文件, 内容, "utf8");
  return 文件;
}
