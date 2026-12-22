import type { 下钻结果, 总部信息, 覆盖省份 } from "../../api/situation-awareness-client.js";

export type 渠道网络层级 = "headquarters" | "province" | "primary" | "secondary" | "unclassified";
export type 渠道网络连线类型 =
  "headquarters-province" | "headquarters-primary" | "primary-secondary";

export interface 渠道网络节点 {
  id: string;
  name: string;
  level: 渠道网络层级;
  province: string;
  city: string;
  parentId?: string;
  metric?: number;
  statusName?: string;
}

export interface 渠道网络连线 {
  from: string;
  to: string;
  type: 渠道网络连线类型;
}

export function 构建全国渠道网络(
  省份列表: 覆盖省份[],
  总部: 总部信息,
  读取数值: (省份: 覆盖省份) => number,
  是否展示: (省份: 覆盖省份) => boolean,
): { nodes: 渠道网络节点[]; edges: 渠道网络连线[] } {
  const 总部节点: 渠道网络节点 = {
    id: "headquarters",
    name: 总部.name,
    level: "headquarters",
    province: 总部.province,
    city: 总部.city,
  };
  const 省份节点 = 省份列表.filter(是否展示).map<渠道网络节点>((省份) => ({
    id: `province:${省份.name}`,
    name: 省份.name,
    level: "province",
    province: 省份.name,
    city: "",
    parentId: 总部节点.id,
    metric: 读取数值(省份),
  }));
  return {
    nodes: [总部节点, ...省份节点],
    edges: 省份节点.map((节点) => ({
      from: 总部节点.id,
      to: 节点.id,
      type: "headquarters-province",
    })),
  };
}

export function 构建下钻渠道网络(结果: 下钻结果): {
  nodes: 渠道网络节点[];
  edges: 渠道网络连线[];
} {
  const 总部节点: 渠道网络节点 = {
    id: "headquarters",
    name: 结果.network.headquarters.name,
    level: "headquarters",
    province: 结果.network.headquarters.province,
    city: 结果.network.headquarters.city,
  };
  const 渠道节点 = 结果.network.nodes.map<渠道网络节点>((节点) => ({
    id: 节点.id,
    name: 节点.name,
    level: 节点.level,
    province: 节点.province,
    city: 节点.city,
    parentId: 节点.parentId || (节点.level === "primary" ? 总部节点.id : ""),
    metric: 节点.level === "primary" ? Math.max(1, 节点.childCount) : 1,
    statusName: 节点.statusName,
  }));
  const 节点层级 = new Map(渠道节点.map((节点) => [节点.id, 节点.level]));
  const 边: 渠道网络连线[] = [];
  for (const 节点 of 渠道节点) {
    if (节点.level === "primary") {
      边.push({ from: 总部节点.id, to: 节点.id, type: "headquarters-primary" });
      continue;
    }
    if (节点.level === "secondary" && 节点.parentId && 节点层级.get(节点.parentId) === "primary") {
      边.push({ from: 节点.parentId, to: 节点.id, type: "primary-secondary" });
    }
  }
  return { nodes: [总部节点, ...渠道节点], edges: 边 };
}
