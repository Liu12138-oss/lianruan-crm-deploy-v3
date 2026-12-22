import { 创建测试环境变量 } from "@lianruan/testing";
import { Pool } from "pg";
import request from "supertest";
import { describe, expect, it } from "vitest";

import { 创建应用 } from "../src/index.js";

const 测试环境变量 = 创建测试环境变量();
if (!测试环境变量.DATABASE_URL) {
  throw new Error("渠道合作级别测试必须配置 PostgreSQL DATABASE_URL，禁止回退内存模式。");
}

describe("阶段九渠道合作级别投影", () => {
  it("历史合作级别保留为 cooperationLevel，分销层级继续使用 partnerLevel", async () => {
    const app = 创建应用({ env: 测试环境变量 });
    const pool = new Pool({ connectionString: 测试环境变量.DATABASE_URL });
    const 编号 = `REPORT_LEP_${Date.now()}`;
    const 名称 = `${编号}-历史核心渠道`;

    try {
      await pool.query(
        `
        INSERT INTO channel.partners(
          v2_source_id, partner_code, partner_name, normalized_name,
          partner_level_code, status_code, extra_json
        ) VALUES($1, $1, $2, $3, 'secondary', 'active', $4::jsonb)
        `,
        [
          编号,
          名称,
          编号.toLowerCase(),
          JSON.stringify({
            id: 编号,
            name: 名称,
            level: "lep",
            partnerLevel: "secondary",
            techServiceType: "full",
            region: "山东区",
            bigRegion: "大北区",
            status: "active",
          }),
        ],
      );

      const 响应 = await request(app)
        .get(`/api/stage9/partners?keyword=${encodeURIComponent(名称)}&pageSize=10`)
        .expect(200);
      const 行 = (
        响应.body.data.数据 as Array<{
          渠道名称?: string;
          原始数据?: Record<string, unknown>;
        }>
      ).find((项) => 项.渠道名称 === 名称);

      expect(行).toBeDefined();
      expect(行?.原始数据?.cooperationLevel).toBe("lep");
      expect(行?.原始数据?.partnerLevel).toBe("secondary");
      expect(行?.原始数据?.techServiceType).toBe("full");
      const 经营摘要 = 行?.原始数据?.经营摘要 as Record<string, unknown> | undefined;
      expect(typeof 经营摘要?.当年成交金额).toBe("number");
      expect(typeof 经营摘要?.当年客单价).toBe("number");
    } finally {
      await pool
        .query("DELETE FROM channel.partners WHERE v2_source_id=$1", [编号])
        .catch(() => {});
      await pool.end();
    }
  });
});
