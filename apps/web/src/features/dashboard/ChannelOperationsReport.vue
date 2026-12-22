<script setup lang="ts">
import { computed } from "vue";

import type { 阶段9记录 } from "../../api/business-client.js";
import { 文本 } from "../../shared/format/business-format.js";
import { 是有效商机 } from "../../shared/stages/opportunity-stage.js";
import { 成交订单状态 } from "../order/order-list-filter.js";

const props = defineProps<{
  渠道列表: 阶段9记录[];
  商机列表: 阶段9记录[];
  订单列表: 阶段9记录[];
  客户列表: 阶段9记录[];
}>();

const 当前年份 = new Date().getFullYear();
const 大区顺序 = ["大北区", "大东区", "大南区", "大西区"];
const 大区映射: Record<string, string> = {
  "上海区（非金）": "大东区",
  浙赣区: "大东区",
  江苏区: "大东区",
  安徽区: "大东区",
  晋冀区: "大北区",
  "北区（政府企业）": "大北区",
  山东区: "大北区",
  东北区: "大北区",
  河南区: "大北区",
  广州区: "大南区",
  湖南区: "大南区",
  深圳区: "大南区",
  湖北区: "大南区",
  西区: "大西区",
};
const 环节定义 = [
  { 代码: "firstVisit", 名称: "初次拜访" },
  { 代码: "training", 名称: "统一培训" },
  { 代码: "customerOpen", 名称: "客户开放" },
  { 代码: "certification", 名称: "技术认证" },
  { 代码: "registration", 名称: "商机报备" },
  { 代码: "firstOrder", 名称: "首单合作" },
];
const 成交状态 = new Set(["confirmed", "primary_confirmed", "processing", "shipped", "completed"]);

function 原始(row: 阶段9记录 | null | undefined): Record<string, unknown> {
  return (row?.原始数据 as Record<string, unknown>) || {};
}

function 字段(row: 阶段9记录 | null | undefined, ...键列表: string[]): string {
  const 数据 = 原始(row);
  return 文本(
    ...键列表.map((键) => 数据[键]),
    ...键列表.map((键) => (row as unknown as Record<string, unknown>)?.[键]),
  );
}

function 规范团队名称(名称: string): string {
  return 名称 === "北区（政企企业）" ? "北区（政府企业）" : 名称;
}

function 区域(row: 阶段9记录): string {
  return 规范团队名称(文本(row.区域, 字段(row, "region", "区域"))) || "未归属区域";
}

function 大区(row: 阶段9记录): string {
  const 映射大区 = 大区映射[区域(row)];
  if (映射大区) return 映射大区;
  const 原始大区 = 文本(字段(row, "bigRegion", "big_region"));
  return 大区顺序.includes(原始大区) ? 原始大区 : 原始大区 || "未归属大区";
}

function 状态(row: 阶段9记录): string {
  return 文本(row.状态, 字段(row, "status", "statusCode")).toLowerCase();
}

function 合作级别(row: 阶段9记录): string {
  const 原始值 = 文本(字段(row, "cooperationLevel", "level")).toLowerCase();
  const 别名: Record<string, string> = {
    lep: "lep",
    核心渠道: "lep",
    diamond: "diamond",
    钻石: "diamond",
    gold: "gold",
    金牌: "gold",
    silver: "silver",
    银牌: "silver",
    bronze: "bronze",
    铜牌: "bronze",
    industry: "industry",
    行业总代: "industry",
    总代: "industry",
  };
  return 别名[原始值] || "none";
}

function 环节完成(row: 阶段9记录, 代码: string): boolean {
  const 步骤 = 原始(row).cooperationSteps;
  if (!步骤 || typeof 步骤 !== "object" || Array.isArray(步骤)) return false;
  return (步骤 as Record<string, unknown>)[代码] === true;
}

function 环节完成数(row: 阶段9记录): number {
  return 环节定义.filter((项) => 环节完成(row, 项.代码)).length;
}

function 运营中(row: 阶段9记录): boolean {
  return 环节完成数(row) === 环节定义.length;
}

function 技术服务商(row: 阶段9记录): boolean {
  const 类型 = 文本(字段(row, "techServiceType", "技术服务商类型"));
  return ["full", "nominated", "签约技术服务商", "提名技术服务商"].includes(类型) ||
    字段(row, "isTechService") === "true" ||
    原始(row).isTechService === true;
}

function 活跃渠道(): 阶段9记录[] {
  return props.渠道列表.filter((row) => ["active", "enabled"].includes(状态(row)));
}

function 金额(row: 阶段9记录): number {
  const 数值 = Number(row.金额 ?? 字段(row, "amount", "totalAmount", "合同总金额"));
  return Number.isFinite(数值) ? 数值 : 0;
}

function 年份(row: 阶段9记录): number {
  const 时间 = new Date(
    文本(
      字段(row, "actualSignDate", "实际签约日期", "signedAt", "signDate"),
      row.创建时间,
      row.更新时间,
    ),
  ).getTime();
  return Number.isNaN(时间) ? 0 : new Date(时间).getFullYear();
}

function 创建年份(row: 阶段9记录): number {
  const 时间 = new Date(
    文本(row.创建时间, 字段(row, "createdAt", "created_at", "createTime")),
  ).getTime();
  return Number.isNaN(时间) ? 0 : new Date(时间).getFullYear();
}

function 渠道名称(row: 阶段9记录): string {
  return 文本(row.渠道名称, 字段(row, "partnerName", "channelName", "渠道商"));
}

function 金额短(值: number): string {
  if (Math.abs(值) >= 100_000_000) return `${(值 / 100_000_000).toFixed(2)} 亿`;
  if (Math.abs(值) >= 10_000) return `${(值 / 10_000).toFixed(2)} 万`;
  return 值.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function 渠道编号集合(row: 阶段9记录): Set<string> {
  return new Set(
    [
      row.id,
      row.编号,
      字段(row, "id"),
      字段(row, "uuid"),
      字段(row, "partnerId"),
      字段(row, "partnerUuid"),
      字段(row, "partnerCode"),
    ]
      .map((值) => 文本(值))
      .filter(Boolean),
  );
}

/** 优先按渠道编号匹配业务记录；历史记录没有编号时才回退到渠道名称。 */
function 匹配渠道记录(row: 阶段9记录, 渠道行: 阶段9记录): boolean {
  const 目标编号 = 渠道编号集合(渠道行);
  const 记录编号 = [
    字段(row, "partnerId"),
    字段(row, "assignedPartnerId"),
    字段(row, "partnerUuid"),
    字段(row, "partnerCode"),
  ]
    .map((值) => 文本(值))
    .filter(Boolean);
  if (记录编号.length) return 记录编号.some((编号) => 目标编号.has(编号));
  const 目标名称 = 文本(渠道行.标题, 渠道行.渠道名称, 字段(渠道行, "partnerName", "name"));
  return 文本(渠道名称(row)) === 目标名称;
}

function 客户键(row: 阶段9记录): string {
  return 文本(
    字段(row, "customerUuid", "customerId", "creditCode", "统一社会信用代码"),
    row.客户名称,
    row.标题,
  );
}

const 渠道 = computed(活跃渠道);
const 本年订单 = computed(() =>
  props.订单列表.filter(
    (row) => 年份(row) === 当前年份 && 成交状态.has(状态(row)) && Boolean(渠道名称(row)),
  ),
);
const 本年商机 = computed(() => {
  const 终止 = new Set(["won", "lost", "cancelled"]);
  return props.商机列表.filter(
    (row) =>
      年份(row) === 当前年份 && 是有效商机(row) && !终止.has(状态(row)) && Boolean(渠道名称(row)),
  );
});
const 体系概况 = computed(() => {
  const 区域集合 = [...new Set(渠道.value.map(区域))].sort((甲, 乙) => {
    const 甲区 = 大区({ 区域: 甲 } as 阶段9记录);
    const 乙区 = 大区({ 区域: 乙 } as 阶段9记录);
    return 大区顺序.indexOf(甲区) - 大区顺序.indexOf(乙区) || 甲.localeCompare(乙, "zh-CN");
  });
  return 区域集合.map((团队) => {
    const 列表 = 渠道.value.filter((row) => 区域(row) === 团队);
    return {
      团队,
      大区: 大区(列表[0]!),
      渠道总数: 列表.length,
      行业总代: 列表.filter((row) => 合作级别(row) === "industry").length,
      金牌: 列表.filter((row) => 合作级别(row) === "gold").length,
      钻石: 列表.filter((row) => 合作级别(row) === "diamond").length,
      技术服务商: 列表.filter(技术服务商).length,
      发展中: 列表.filter((row) => !环节完成(row, "firstOrder")).length,
    };
  });
});

const 体系概况分组 = computed(() => {
  const 分组 = 大区顺序
    .map((大区名称) => {
      const 行 = 体系概况.value.filter((项) => 项.大区 === 大区名称);
      return {
        大区: 大区名称,
        label: `${大区名称}汇总`,
        行,
        汇总: {
          渠道总数: 行.reduce((合计, 项) => 合计 + 项.渠道总数, 0),
          行业总代: 行.reduce((合计, 项) => 合计 + 项.行业总代, 0),
          金牌: 行.reduce((合计, 项) => 合计 + 项.金牌, 0),
          钻石: 行.reduce((合计, 项) => 合计 + 项.钻石, 0),
          技术服务商: 行.reduce((合计, 项) => 合计 + 项.技术服务商, 0),
          发展中: 行.reduce((合计, 项) => 合计 + 项.发展中, 0),
        },
      };
    })
    .filter((组) => 组.行.length > 0);
  const 全国汇总 = 分组.reduce(
    (合计, 组) => ({
      渠道总数: 合计.渠道总数 + 组.汇总.渠道总数,
      行业总代: 合计.行业总代 + 组.汇总.行业总代,
      金牌: 合计.金牌 + 组.汇总.金牌,
      钻石: 合计.钻石 + 组.汇总.钻石,
      技术服务商: 合计.技术服务商 + 组.汇总.技术服务商,
      发展中: 合计.发展中 + 组.汇总.发展中,
    }),
    { 渠道总数: 0, 行业总代: 0, 金牌: 0, 钻石: 0, 技术服务商: 0, 发展中: 0 },
  );
  return [...分组, { 大区: "全国", label: "全国", 行: [], 汇总: 全国汇总 }];
});

const 六环节 = computed(() =>
  大区顺序.map((大区名称) => {
    const 列表 = 渠道.value.filter((row) => 大区(row) === 大区名称);
    return {
      大区: 大区名称,
      基数: 列表.length,
      环节: 环节定义.map((项) => {
        const 完成 = 列表.filter((row) => 环节完成(row, 项.代码)).length;
        const 完成率 = 列表.length ? 完成 / 列表.length : 0;
        return {
          ...项,
          完成,
          完成率,
          瓶颈: 列表.length > 0 && 完成率 < 0.5,
        };
      }),
    };
  }),
);

function 按大区团队聚合(列表: 阶段9记录[]) {
  const 分组 = new Map<
    string,
    { 大区: string; 团队: string; 数量: number; 金额: number }
  >();
  for (const row of 列表) {
    const 键 = `${大区(row)}|${区域(row)}`;
    if (!分组.has(键)) {
      分组.set(键, { 大区: 大区(row), 团队: 区域(row), 数量: 0, 金额: 0 });
    }
    const 组 = 分组.get(键)!;
    组.数量 += 1;
    组.金额 += 金额(row);
  }
  return [...分组.values()].sort(
    (甲, 乙) =>
      大区顺序.indexOf(甲.大区) - 大区顺序.indexOf(乙.大区) ||
      甲.团队.localeCompare(乙.团队, "zh-CN"),
  );
}

const 签单明细 = computed(() => 按大区团队聚合(本年订单.value));
const 商机明细 = computed(() => 按大区团队聚合(本年商机.value));

function 匹配渠道(row: 阶段9记录, 名称: string): boolean {
  return 渠道名称(row) === 名称 || 文本(字段(row, "partnerName", "渠道名称")) === 名称;
}

interface LEP报表行 {
  大区: string;
  区域: string;
  名称: string;
  报备客户: number;
  商机金额: number;
  签约客户: number;
  签约金额: number;
}

const LEP本年客户 = computed(() =>
  props.客户列表.filter((row) => 创建年份(row) === 当前年份),
);
const LEP本年商机 = computed(() =>
  props.商机列表.filter((row) => 创建年份(row) === 当前年份 && 是有效商机(row)),
);
const LEP本年签约订单 = computed(() =>
  props.订单列表.filter(
    (row) => 年份(row) === 当前年份 && 成交订单状态.has(状态(row)),
  ),
);

const LEP总代 = computed(() => {
  const 名单 = 渠道.value.filter((row) => ["lep", "industry"].includes(合作级别(row)));
  return 名单
    .map((row) => {
      const 名称 = 文本(row.标题, row.渠道名称, 字段(row, "partnerName"));
      const 报备客户 = LEP本年客户.value.filter((客户) => 匹配渠道记录(客户, row)).length;
      const 商机金额 = LEP本年商机.value
        .filter((商机) => 匹配渠道记录(商机, row))
        .reduce((合计, 商机) => 合计 + 金额(商机), 0);
      const 签约 = LEP本年签约订单.value.filter((订单) => 匹配渠道记录(订单, row));
      const 签约客户 = new Set(签约.map(客户键).filter(Boolean)).size;
      const 签约金额 = 签约.reduce((合计, 订单) => 合计 + 金额(订单), 0);
      return {
        大区: 大区(row),
        区域: 区域(row),
        名称,
        报备客户,
        商机金额,
        签约客户,
        签约金额,
      };
    })
    .sort((甲, 乙) => {
      return (
        大区顺序.indexOf(甲.大区) - 大区顺序.indexOf(乙.大区) ||
        甲.区域.localeCompare(乙.区域, "zh-CN") ||
        乙.签约金额 - 甲.签约金额 ||
        乙.商机金额 - 甲.商机金额 ||
        甲.名称.localeCompare(乙.名称, "zh-CN")
      );
    });
});

const LEP总代分组 = computed(() => {
  const 分组: Array<{ 区域: string; 行列表: LEP报表行[] }> = [];
  for (const 行 of LEP总代.value) {
    const 末组 = 分组[分组.length - 1];
    if (末组 && 末组.区域 === 行.区域) 末组.行列表.push(行);
    else 分组.push({ 区域: 行.区域, 行列表: [行] });
  }
  return 分组;
});

const 二级商机 = computed(() => {
  const 名称映射 = new Map<string, string>();
  for (const row of 渠道.value) {
    const 名称 = 文本(row.标题, row.渠道名称, 字段(row, "partnerName"));
    for (const 键 of [row.id, row.编号, 字段(row, "id"), 字段(row, "uuid")]) {
      if (键) 名称映射.set(键, 名称);
    }
  }
  const 结果: Array<{ 一级: string; 二级: string; 数量: number; 金额: number }> = [];
  for (const row of 渠道.value) {
    const 原始数据 = 原始(row);
    const 父编号 = Array.isArray(原始数据.parentPartnerIds)
      ? 原始数据.parentPartnerIds.map(文本).filter(Boolean)
      : [];
    const 父名称 = Array.isArray(原始数据.parentPartnerNames)
      ? 原始数据.parentPartnerNames.map(文本).filter(Boolean)
      : [];
    const 二级层级 = 文本(字段(row, "partnerLevel", "level")) === "secondary";
    if (!父编号.length && !父名称.length && !二级层级) continue;
    const 一级 = 父名称[0] || 名称映射.get(父编号[0] || "") || "未绑定一级";
    if (一级 === "未绑定一级") continue;
    const 名称 = 文本(row.标题, row.渠道名称, 字段(row, "partnerName"));
    const 商机 = props.商机列表.filter(
      (项) =>
        是有效商机(项) &&
        !["won", "lost", "cancelled"].includes(状态(项)) &&
        匹配渠道(项, 名称),
    );
    结果.push({
      一级,
      二级: 名称,
      数量: 商机.length,
      金额: 商机.reduce((合计, 项) => 合计 + 金额(项), 0),
    });
  }
  return 结果
    .filter((项) => 项.数量 > 0 || 项.金额 > 0)
    .sort((甲, 乙) => 乙.金额 - 甲.金额 || 乙.数量 - 甲.数量)
    .slice(0, 15);
});


</script>

<template>
  <section class="渠道报表">
    <section class="报表面板">
      <header><h3>全国合作伙伴情况</h3><span>按大区和团队汇总</span></header>
      <table>
        <thead><tr><th>大区</th><th>团队</th><th>总数</th><th>行业总代</th><th>金牌</th><th>钻石</th><th>技术服务商</th><th>发展中</th></tr></thead>
        <tbody>
          <template v-for="组 in 体系概况分组" :key="组.大区">
            <tr v-for="行 in 组.行" :key="行.团队">
              <td>{{ 行.大区 }}</td><td>{{ 行.团队 }}</td><td>{{ 行.渠道总数 }}</td>
              <td>{{ 行.行业总代 }}</td><td>{{ 行.金牌 }}</td><td>{{ 行.钻石 }}</td>
              <td>{{ 行.技术服务商 }}</td><td>{{ 行.发展中 }}</td>
            </tr>
            <tr class="汇总行">
              <td>{{ 组.label }}</td><td>—</td><td>{{ 组.汇总.渠道总数 }}</td>
              <td>{{ 组.汇总.行业总代 }}</td><td>{{ 组.汇总.金牌 }}</td><td>{{ 组.汇总.钻石 }}</td>
              <td>{{ 组.汇总.技术服务商 }}</td><td>{{ 组.汇总.发展中 }}</td>
            </tr>
          </template>
        </tbody>
      </table>
    </section>

    <section class="报表面板">
      <header><h3>合作伙伴六环节进展</h3><span>按大区汇总</span></header>
      <div class="环节大区">
        <article v-for="区 in 六环节" :key="区.大区" class="环节卡">
          <div class="环节卡头"><strong>{{ 区.大区 }}</strong><span>基数 {{ 区.基数 }} 家</span></div>
          <div v-for="项 in 区.环节" :key="项.代码" class="环节行">
            <span>{{ 项.名称 }}</span>
            <div class="环节轨道"><i :style="{ width: `${Math.round(项.完成率 * 100)}%` }" /></div>
            <b>{{ 项.完成 }}/{{ 区.基数 }}</b>
            <em :class="{ 瓶颈: 项.瓶颈 }">{{ Math.round(项.完成率 * 100) }}%</em>
          </div>
        </article>
      </div>
    </section>

    <div class="报表双列">
      <section class="报表面板">
        <header><h3>{{ 当前年份 }} 年 SMB（分销）订单情况</h3><span>分销订单口径</span></header>
        <table>
          <thead><tr><th>大区</th><th>团队</th><th>签单数量</th><th>签单金额</th></tr></thead>
          <tbody>
            <tr v-for="行 in 签单明细" :key="`${行.大区}-${行.团队}`">
              <td>{{ 行.大区 }}</td><td>{{ 行.团队 }}</td><td>{{ 行.数量 }}</td><td>{{ 金额短(行.金额) }}</td>
            </tr>
            <tr v-if="!签单明细.length"><td colspan="4" class="空">本年度暂无分销成交订单。</td></tr>
          </tbody>
        </table>
      </section>

      <section class="报表面板">
        <header><h3>{{ 当前年份 }} 年渠道商机情况</h3><span>进行中商机</span></header>
        <table>
          <thead><tr><th>大区</th><th>团队</th><th>商机数量</th><th>商机金额</th></tr></thead>
          <tbody>
            <tr v-for="行 in 商机明细" :key="`${行.大区}-${行.团队}`">
              <td>{{ 行.大区 }}</td><td>{{ 行.团队 }}</td><td>{{ 行.数量 }}</td><td>{{ 金额短(行.金额) }}</td>
            </tr>
            <tr v-if="!商机明细.length"><td colspan="4" class="空">本年度暂无进行中渠道商机。</td></tr>
          </tbody>
        </table>
      </section>
    </div>

    <section class="报表面板">
      <header><h3>LEP / 总代情况</h3><span>本年度 · 仅 LEP 与行业总代</span></header>
      <div class="LEP表滚动">
        <table class="LEP表">
          <thead><tr><th>区域</th><th>渠道商</th><th class="数值">报备客户（数量）</th><th class="数值">报备商机（金额）</th><th class="数值">签约客户（数量）</th><th class="数值">签约金额</th></tr></thead>
          <tbody>
            <template v-for="组 in LEP总代分组" :key="组.区域">
              <tr v-for="(行, 索引) in 组.行列表" :key="`${行.区域}-${行.名称}`">
                <td v-if="索引 === 0" :rowspan="组.行列表.length" class="区域列">{{ 组.区域 }}</td>
                <td>{{ 行.名称 }}</td>
                <td class="数值">{{ 行.报备客户 }}</td>
                <td class="数值">{{ 金额短(行.商机金额) }}</td>
                <td class="数值">{{ 行.签约客户 }}</td>
                <td class="数值">{{ 金额短(行.签约金额) }}</td>
              </tr>
            </template>
            <tr v-if="!LEP总代分组.length"><td colspan="6" class="空">本年度暂无 LEP 或行业总代渠道。</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="报表面板">
      <header><h3>一级名下二级分销商商机</h3><span>总代/一级渠道 → 二级分销商</span></header>
      <div class="表格滚动">
        <table>
          <thead><tr><th>一级渠道</th><th>二级分销商</th><th>进行中商机数</th><th>商机金额</th></tr></thead>
          <tbody>
            <tr v-for="行 in 二级商机" :key="`${行.一级}-${行.二级}`">
              <td>{{ 行.一级 }}</td><td>{{ 行.二级 }}</td><td>{{ 行.数量 }}</td><td>{{ 金额短(行.金额) }}</td>
            </tr>
            <tr v-if="!二级商机.length"><td colspan="4" class="空">暂无一级名下二级分销商商机。</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>

<style scoped>
.渠道报表 { display: grid; gap: 14px; margin-bottom: 18px; }
.报表双列 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
.报表面板 { min-width: 0; overflow: hidden; border: 1px solid #e1ebf5; border-radius: 10px; background: #fff; }
.报表面板 header { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 12px 14px; background: #f8fbff; }
.报表面板 h3 { margin: 0; color: #22384f; font-size: 14px; }
.报表面板 header span { color: #71869b; font-size: 11px; }
.报表面板 table { width: 100%; border-collapse: collapse; font-size: 11px; }
.报表面板 th, .报表面板 td { padding: 8px 10px; border-bottom: 1px solid #edf2f8; text-align: left; white-space: nowrap; }
.报表面板 th { color: #5b7086; background: #fbfdff; font-weight: 700; }
.报表面板 td:last-child, .报表面板 th:last-child { text-align: right; }
.报表面板 th.数值, .报表面板 td.数值 { text-align: right; font-variant-numeric: tabular-nums; }
.区域列 { background: #edf4fb; color: #22384f; font-weight: 700; text-align: center !important; vertical-align: middle; }
.汇总行 td { background: #edf4fb; color: #22384f; font-weight: 700; }
.表格滚动 { max-height: 310px; overflow: auto; }
.LEP表滚动 { overflow-x: auto; }
.环节大区 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 12px; }
.环节卡 { padding: 10px; border: 1px solid #e4edf6; border-radius: 8px; background: #fbfdff; }
.环节卡头 { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 8px; color: #22384f; font-size: 12px; }
.环节卡头 span { color: #7d8fa3; font-size: 10px; }
.环节行 { display: grid; grid-template-columns: 64px minmax(0, 1fr) 48px 36px; gap: 6px; align-items: center; margin: 6px 0; color: #60758a; font-size: 10px; }
.环节轨道 { height: 6px; overflow: hidden; border-radius: 4px; background: #e8f0f8; }
.环节轨道 i { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, #68b7ff, #2f69ed); }
.环节行 b { color: #31506e; font-weight: 600; text-align: right; }
.环节行 em { color: #2f8a57; font-style: normal; text-align: right; }
.环节行 em.瓶颈 { color: #c2410c; font-weight: 700; }
.空 { color: #8ba0b3; text-align: center !important; }
@media (max-width: 1300px) {
  .报表指标 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .报表双列 { grid-template-columns: 1fr; }
  .环节大区 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  .报表指标 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .环节大区 { grid-template-columns: 1fr; }
  .报表头 { align-items: flex-start; flex-direction: column; }
}
</style>
