import type { 构建信息 } from "@lianruan/shared";
import { 创建成功响应, 应用错误 } from "@lianruan/shared";
import type { Request, Router } from "express";
import { Router as 创建路由器 } from "express";

import { 读取当前业务用户 } from "./business-routes.js";
import type { 下钻口径, 态势感知服务 } from "./situation-awareness.js";

export interface 态势感知路由参数 {
  build: 构建信息;
  sessionSecret: string;
  service: 态势感知服务;
  env?: NodeJS.ProcessEnv;
}

export function 创建态势感知路由(参数: 态势感知路由参数): Router {
  const router = 创建路由器();
  const 读取用户 = (req: Request) => 读取当前业务用户(req, 参数);
  const 读取已登录用户 = (req: Request) => {
    const 用户 = 读取用户(req);
    if (!用户) throw new 应用错误("V3_AUTH_REQUIRED", "请先登录后再访问态势感知。", 401);
    return 用户;
  };

  router.get("/stage9/situation-awareness", async (req, res, next) => {
    try {
      const 数据 = await 参数.service.读取快照(读取已登录用户(req));
      res.json(创建成功响应({ requestId: req.requestId, build: 参数.build, data: 数据 }));
    } catch (error) {
      next(error);
    }
  });

  router.get("/stage9/situation-awareness/events", async (req, res, next) => {
    try {
      const cursor = 读取查询文本(req, "after");
      const limit = 读取整数(req, "limit", 50, 1, 100);
      const 数据 = await 参数.service.读取事件(读取已登录用户(req), {
        ...(cursor ? { cursor } : {}),
        limit,
      });
      res.json(创建成功响应({ requestId: req.requestId, build: 参数.build, data: 数据 }));
    } catch (error) {
      next(error);
    }
  });

  router.get("/stage9/situation-awareness/drilldown", async (req, res, next) => {
    try {
      const level = 读取查询文本(req, "level");
      if (level !== "province" && level !== "region") {
        throw new 应用错误(
          "V3_SITUATION_DRILLDOWN_INVALID",
          "下钻层级只能是 province 或 region。",
          400,
        );
      }
      const name = 读取查询文本(req, "name");
      if (!name) {
        throw new 应用错误("V3_SITUATION_DRILLDOWN_INVALID", "缺少下钻对象名称。", 400);
      }
      const 数据 = await 参数.service.读取下钻(读取已登录用户(req), {
        level,
        name,
        page: 读取整数(req, "page", 1, 1, 100000),
        pageSize: 读取整数(req, "pageSize", 20, 1, 100),
        metric: 读取下钻口径(req),
      });
      res.json(创建成功响应({ requestId: req.requestId, build: 参数.build, data: 数据 }));
    } catch (error) {
      next(error);
    }
  });

  return router;
}

function 读取下钻口径(req: Request): 下钻口径 {
  const 值 = 读取查询文本(req, "metric") || "effective";
  const 允许值: 下钻口径[] = [
    "effective",
    "registered",
    "opportunityCount",
    "opportunityAmount",
    "annualConfirmedOrderAmount",
  ];
  if (!允许值.includes(值 as 下钻口径)) {
    throw new 应用错误("V3_SITUATION_DRILLDOWN_INVALID", "地图口径不合法。", 400);
  }
  return 值 as 下钻口径;
}

function 读取查询文本(req: Request, key: string): string {
  const value = req.query[key];
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function 读取整数(req: Request, key: string, fallback: number, min: number, max: number): number {
  const value = req.query[key];
  if (typeof value !== "string") return fallback;
  if (!/^\d+$/.test(value)) {
    throw new 应用错误("V3_SITUATION_DRILLDOWN_INVALID", `${key}必须是整数。`, 400);
  }
  const parsed = Number(value);
  if (parsed < min || parsed > max) {
    throw new 应用错误("V3_SITUATION_DRILLDOWN_INVALID", `${key}超出允许范围。`, 400);
  }
  return parsed;
}
