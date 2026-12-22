import type { 构建信息 } from "@lianruan/shared";
import { 创建成功响应, 应用错误 } from "@lianruan/shared";
import type { Request, Router } from "express";
import { Router as 创建路由器 } from "express";
import multer from "multer";

import { 读取当前业务用户 } from "./business-routes.js";
import { 线索导入表头, 解析线索导入文件, 生成线索导入模板 } from "./lead-import.js";
import type { 线索数据服务, 线索列表查询 } from "./lead-store.js";
import { 移除敏感字段 } from "./sensitive-fields.js";

export interface 线索路由参数 {
  build: 构建信息;
  service: 线索数据服务;
  sessionSecret?: string;
  env?: NodeJS.ProcessEnv;
}

export function 创建线索路由(参数: 线索路由参数): Router {
  const router = 创建路由器();
  const 上传文件 = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
  });
  const 读取用户 = (req: Request) =>
    读取当前业务用户(req, {
      ...(参数.sessionSecret ? { sessionSecret: 参数.sessionSecret } : {}),
      ...(参数.env ? { env: 参数.env } : {}),
    });

  router.get("/leads", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.查询列表(读取列表查询(req), 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/batch/assign", async (req, res, next) => {
    try {
      const 主体 = req.body || {};
      const 编号列表 = Array.isArray(主体.ids)
        ? 主体.ids.map((值: unknown) => String(值 || ""))
        : [];
      const 结果 = await 参数.service.批量分派渠道(编号列表, 主体, 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.get("/leads/import/template", async (req, res, next) => {
    try {
      // 先读取当前用户，确保未登录账号不能下载业务模板。
      读取用户(req);
      const 文件 = 生成线索导入模板();
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent("线索导入模板.xlsx")}`,
      );
      res.send(文件);
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/import/preview", 上传文件.single("file"), async (req, res, next) => {
    try {
      const 用户 = 读取用户(req);
      const 文件 = (req as Request & { file?: Express.Multer.File }).file;
      if (!文件)
        throw new 应用错误("V3_LEAD_IMPORT_FILE_REQUIRED", "请选择要导入的线索文件。", 400);
      const 解析结果 = 解析线索导入文件(文件.buffer);
      const 错误明细: Array<{ rowIndex: number; message: string }> = [];
      let 待补区域条数 = 0;
      for (const 行 of 解析结果.rows) {
        if (行.errors.length) {
          错误明细.push({ rowIndex: 行.rowIndex, message: 行.errors.join("；") });
          continue;
        }
        const 校验 = await 参数.service.校验导入行(行.data, 用户, 解析结果.mode);
        行.data.regionId = 校验.区域编号;
        if (校验.errors.length) {
          行.errors.push(...校验.errors);
          错误明细.push({ rowIndex: 行.rowIndex, message: 校验.errors.join("；") });
        } else if (!校验.区域编号) {
          待补区域条数++;
        }
      }
      res.json(
        成功(req, 参数.build, {
          totalCount: 解析结果.totalCount,
          validCount: 解析结果.rows.filter((行) => 行.errors.length === 0).length,
          errorCount: 解析结果.rows.filter((行) => 行.errors.length > 0).length,
          preview: 解析结果.rows.slice(0, 50),
          previewCount: Math.min(解析结果.rows.length, 50),
          headers: [...线索导入表头],
          mode: 解析结果.mode,
          regionEmptyCount: 待补区域条数,
        }),
      );
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/import/execute", 上传文件.single("file"), async (req, res, next) => {
    try {
      const 用户 = 读取用户(req);
      const 文件 = (req as Request & { file?: Express.Multer.File }).file;
      if (!文件)
        throw new 应用错误("V3_LEAD_IMPORT_FILE_REQUIRED", "请选择要导入的线索文件。", 400);
      const 解析结果 = 解析线索导入文件(文件.buffer);
      let 成功条数 = 0;
      let 待补区域条数 = 0;
      const 错误明细: Array<{ rowIndex: number; message: string }> = [];
      for (const 行 of 解析结果.rows) {
        if (行.errors.length) {
          错误明细.push({ rowIndex: 行.rowIndex, message: 行.errors.join("；") });
          continue;
        }
        try {
          const 线索 = await 参数.service.导入线索(行.data, 用户, 解析结果.mode);
          成功条数++;
          if (!线索.区域编号) 待补区域条数++;
        } catch (错误) {
          错误明细.push({
            rowIndex: 行.rowIndex,
            message: 错误 instanceof Error ? 错误.message : "线索写入失败。",
          });
        }
      }
      res.json(
        成功(req, 参数.build, {
          totalCount: 解析结果.totalCount,
          success: 成功条数,
          failed: 错误明细.length,
          errors: 错误明细,
          mode: 解析结果.mode,
          regionEmptyCount: 待补区域条数,
        }),
      );
    } catch (错误) {
      next(错误);
    }
  });

  router.get("/leads/:id", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.查询详情(读取路由编号(req), 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.创建线索(req.body || {}, 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.put("/leads/:id", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.更新线索(读取路由编号(req), req.body || {}, 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/:id/assign", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.分派渠道(读取路由编号(req), req.body || {}, 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/:id/claim", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.申请认领(读取路由编号(req), 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/:id/claim/cancel", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.撤销认领(读取路由编号(req), 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/:id/followups", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.新增跟进(读取路由编号(req), req.body || {}, 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/:id/close", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.关闭线索(读取路由编号(req), req.body || {}, 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/:id/archive", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.归档线索(读取路由编号(req), req.body || {}, 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  router.post("/leads/:id/convert", async (req, res, next) => {
    try {
      const 结果 = await 参数.service.转客户报备(读取路由编号(req), req.body || {}, 读取用户(req));
      res.json(成功(req, 参数.build, 结果));
    } catch (错误) {
      next(错误);
    }
  });

  return router;
}

function 成功<T>(req: Request, build: 构建信息, data: T) {
  return 创建成功响应({ data: 移除敏感字段(data), requestId: req.requestId, build });
}

function 读取路由编号(req: Request): string {
  const 编号 = String(req.params.id || "").trim();
  if (!编号) throw new 应用错误("V3_LEAD_ID_REQUIRED", "缺少线索编号。", 400);
  return 编号;
}

function 读取列表查询(req: Request): 线索列表查询 {
  return {
    ...(读取查询文本(req, "keyword") ? { keyword: 读取查询文本(req, "keyword") } : {}),
    ...(读取查询文本(req, "status") ? { status: 读取查询文本(req, "status") } : {}),
    ...(读取查询文本(req, "type") ? { type: 读取查询文本(req, "type") } : {}),
    ...(读取查询文本(req, "source") ? { source: 读取查询文本(req, "source") } : {}),
    ...(读取查询文本(req, "regionId") ? { regionId: 读取查询文本(req, "regionId") } : {}),
    ...(读取查询文本(req, "industry") ? { industry: 读取查询文本(req, "industry") } : {}),
    ...(读取查询文本(req, "scale") ? { scale: 读取查询文本(req, "scale") } : {}),
    ...(读取查询文本(req, "qualification")
      ? { qualification: 读取查询文本(req, "qualification") }
      : {}),
    ...(读取查询文本(req, "province") ? { province: 读取查询文本(req, "province") } : {}),
    ...(读取查询文本(req, "city") ? { city: 读取查询文本(req, "city") } : {}),
    ...(读取查询文本(req, "district") ? { district: 读取查询文本(req, "district") } : {}),
    ...(读取查询文本(req, "valueLevel") ? { valueLevel: 读取查询文本(req, "valueLevel") } : {}),
    ...(读取查询文本(req, "dispatchStatus")
      ? { dispatchStatus: 读取查询文本(req, "dispatchStatus") }
      : {}),
    page: 读取正整数(req, "page", 1),
    pageSize: 读取正整数(req, "pageSize", 20),
  };
}

function 读取查询文本(req: Request, 键: string): string {
  const 原始值 = req.query[键];
  const 值 = Array.isArray(原始值) ? 原始值[0] : 原始值;
  return typeof 值 === "string" ? 值.trim() : "";
}

function 读取正整数(req: Request, 键: string, 默认值: number): number {
  const 原始值 = 读取查询文本(req, 键);
  const 数字值 = Number(原始值);
  return Number.isFinite(数字值) && 数字值 > 0 ? Math.floor(数字值) : 默认值;
}
