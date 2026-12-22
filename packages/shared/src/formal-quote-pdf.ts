import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { openSync, type 字体子集, type 字体对象 } from "fontkit";

export type 正式报价单明细类型 = "软件产品" | "硬件设备" | "服务项";

export interface 正式报价单明细 {
  名称: string;
  数量: string;
  单价: string;
  金额: string;
  类型?: 正式报价单明细类型;
  数量标签?: string;
}

export interface 正式报价单数据 {
  订单编号?: string;
  报价编号: string;
  合同对方: string;
  最终用户: string;
  所属区域: string;
  明细: 正式报价单明细[];
  合计金额: string;
  生成时间: string;
  工作量说明?: string;
  标准人天?: string;
  项目名称?: string;
  有效期?: string;
  端点数量?: string;
  报价状态?: string;
  /** 标准产品报价在区管补价前不得在 PDF 中出现任何价格。 */
  隐藏价格?: boolean;
  /** 渠道报价隐藏明细单价和小计，只保留点数或数量与最终报价总额。 */
  隐藏明细价格?: boolean;
}

/** 兼容订单预审 Worker 的既有类型名。 */
export type 订单预审报价单 = 正式报价单数据;

export interface 收益核算表PDF数据 {
  订单编号?: string;
  报价编号: string;
  合同对方: string;
  最终用户: string;
  所属区域: string;
  收益状态: string;
  公式版本: string;
  质保年限: number;
  采购维保年限: number;
  生成时间: string;
  产品合同额: string | null;
  服务合同额: string | null;
  硬件内部成本: string | null;
  硬件年度质保成本: string | null;
  硬件年度维保成本: string | null;
  产品税费: string | null;
  服务税费: string | null;
  质保成本: string | null;
  采购维保成本: string | null;
  合同有效收入: string | null;
  项目收益: string | null;
  硬件明细: Array<{
    型号: string;
    数量: string;
    内部成本合计: string | null;
    年度成本合计: string | null;
  }>;
  缺失说明: string[];
}

const 页面宽度 = 595;
const 页面高度 = 842;
const 左边距 = 42;
const 右边距 = 42;
const 内容宽度 = 页面宽度 - 左边距 - 右边距;
const 蓝色 = "0.04 0.12 0.24";
const 强调蓝色 = "0.08 0.35 0.76";
const 浅蓝色 = "0.93 0.96 1";
const 边框色 = "0.84 0.88 0.94";
const 正文色 = "0.12 0.16 0.23";
const 次要色 = "0.38 0.43 0.51";

/** 内置中文正楷字体路径（霞鹜文楷 GB，SIL OFL 1.1），随包发布，运行期直接按路径读取。 */
const 中文字体路径 = fileURLToPath(new URL("../assets/LXGWWenKaiGB-Regular.ttf", import.meta.url));
const 中文字体基础名 = "LXGWWenKaiGB-Regular";
let 中文字体缓存: 字体对象 | null = null;

function 取中文字体(): 字体对象 {
  if (!中文字体缓存) 中文字体缓存 = openSync(中文字体路径);
  return 中文字体缓存;
}

/** 单份 PDF 的中文字体子集上下文：按实际用字累积字形、宽度和 Unicode 映射。 */
interface 嵌入中文字体 {
  源字体: 字体对象;
  子集: 字体子集;
  宽度表: Map<number, number>;
  字符表: Map<number, number>;
}

function 创建嵌入中文字体(): 嵌入中文字体 {
  const 源字体 = 取中文字体();
  return { 源字体, 子集: 源字体.createSubset(), 宽度表: new Map(), 字符表: new Map() };
}

function 编码中文字符(字体: 嵌入中文字体, 字符: string): { 编号: number; 宽度: number } {
  const 码点 = 字符.codePointAt(0) ?? 0;
  const 字形 = 字体.源字体.glyphForCodePoint(码点);
  const 编号 = 字体.子集.includeGlyph(字形);
  const 宽度 = (字形.advanceWidth / 字体.源字体.unitsPerEm) * 1000;
  if (!字体.宽度表.has(编号)) 字体.宽度表.set(编号, Math.round(宽度));
  if (!字体.字符表.has(编号)) 字体.字符表.set(编号, 码点);
  return { 编号, 宽度 };
}

/**
 * 生成页面下载和 OA 附件共用的正式报价单 PDF。
 *
 * 中文使用随包内置的霞鹜文楷 GB（正楷，SIL OFL 1.1），生成时按实际用字做子集并嵌入 PDF；
 * 英文和数字使用 PDF 标准字体 Times-Roman / Times-Bold（西文 Times New Roman 等价字体）。
 * 历史实现只引用未嵌入的 STSong-Light，阅读器缺少 Adobe 中文字体时会显示乱码，因此改为内嵌字体。
 */
export function 生成正式报价单PDF(报价单: 正式报价单数据): Buffer {
  const 明细 = 补齐默认明细(报价单.明细);
  const 分组 = [
    { 标题: "软件产品", 数量列名: "授权端点数", 数据: 明细.filter((项) => 项.类型 === "软件产品") },
    { 标题: "硬件设备", 数量列名: "数量", 数据: 明细.filter((项) => 项.类型 === "硬件设备") },
    { 标题: "服务项", 数量列名: "数量", 数据: 明细.filter((项) => 项.类型 === "服务项") },
  ].filter((项) => 项.数据.length > 0);
  const 字体 = 创建嵌入中文字体();
  const 页面列表 = 创建页面内容(报价单, 分组, 字体);
  return 生成PDF(页面列表, `${报价单.报价编号}:${报价单.生成时间}`, 字体);
}

/** 生成订单预审 OA 使用的收益核算表 PDF。 */
export function 生成收益核算表PDF(数据: 收益核算表PDF数据): Buffer {
  const 字体 = 创建嵌入中文字体();
  const 页面列表: 页面内容[] = [];
  let 当前页 = 创建收益空页面(字体);
  let y = 202;
  添加收益页眉(当前页, 数据);

  const 换页 = () => {
    页面列表.push(当前页);
    当前页 = 创建收益空页面(字体);
    y = 66;
    添加收益续页标题(当前页, 数据);
  };

  y = 添加收益键值区(
    当前页,
    "收入口径",
    [
      ["产品合同额", 数据.产品合同额],
      ["服务合同额", 数据.服务合同额],
      ["合同有效收入", 数据.合同有效收入],
      ["项目收益", 数据.项目收益],
    ],
    y,
  );
  y += 16;
  y = 添加收益键值区(
    当前页,
    "成本与税费",
    [
      ["硬件内部成本", 数据.硬件内部成本],
      ["硬件年度质保成本", 数据.硬件年度质保成本],
      ["硬件年度维保成本", 数据.硬件年度维保成本],
      ["产品税费", 数据.产品税费],
      ["服务税费", 数据.服务税费],
      ["质保成本", 数据.质保成本],
      ["采购维保成本", 数据.采购维保成本],
    ],
    y,
  );

  if (数据.硬件明细.length) {
    y += 18;
    if (y + 58 > 790) {
      换页();
    }
    y = 添加收益硬件表(当前页, 数据.硬件明细, y);
  }

  if (数据.缺失说明.length) {
    y += 18;
    if (y + 50 + Math.min(数据.缺失说明.length, 4) * 16 > 790) 换页();
    填充矩形(
      当前页,
      左边距,
      y,
      内容宽度,
      34 + Math.min(数据.缺失说明.length, 4) * 16,
      "1 0.97 0.90",
    );
    添加文本(当前页, "核算说明", 左边距 + 12, y + 16, 10, "bold", "0.65 0.30 0.02");
    数据.缺失说明.slice(0, 4).forEach((说明, 下标) => {
      添加文本(
        当前页,
        截断文本(`• ${说明}`, 66),
        左边距 + 12,
        y + 34 + 下标 * 16,
        8.5,
        "regular",
        "0.60 0.28 0.02",
      );
    });
  }

  添加收益页脚(当前页, y + (数据.缺失说明.length ? 60 : 34), 数据);
  页面列表.push(当前页);
  return 生成PDF(页面列表, `${数据.报价编号}:profit:${数据.生成时间}`, 字体);
}

function 创建收益空页面(字体: 嵌入中文字体): 页面内容 {
  return 创建空页面(字体);
}

function 添加收益页眉(页面: 页面内容, 数据: 收益核算表PDF数据): void {
  填充矩形(页面, 0, 0, 页面宽度, 178, 蓝色);
  添加文本(页面, "联软科技（深圳）有限公司", 左边距, 36, 14, "bold", "1 1 1");
  添加文本(
    页面,
    "UniSoft Technology (Shenzhen) Co., Ltd.",
    左边距,
    57,
    8.5,
    "regular",
    "0.76 0.86 1",
  );
  添加文本(页面, "微盾产品收益核算表", 左边距, 95, 23, "bold", "1 1 1");
  添加文本(页面, "Weidun Product Profit Calculation", 左边距, 118, 10, "regular", "0.76 0.86 1");
  const 元数据: Array<[string, string]> = [
    ["订单编号", 数据.订单编号 || "—"],
    ["报价编号", 数据.报价编号 || "—"],
    ["客户名称", 数据.最终用户 || "—"],
    ["渠道商", 数据.合同对方 || "—"],
    ["所属区域", 数据.所属区域 || "—"],
    ["收益状态", 数据.收益状态 || "—"],
  ];
  元数据.forEach(([标签, 值], 下标) => {
    const 列 = 下标 % 3;
    const 行 = Math.floor(下标 / 3);
    const x = 左边距 + 列 * 171;
    const y = 137 + 行 * 25;
    填充矩形(页面, x, y, 160, 20, "0.12 0.25 0.43");
    添加文本(页面, 标签, x + 8, y + 8, 7, "regular", "0.67 0.78 0.92");
    添加文本(页面, 截断文本(值, 18), x + 8, y + 17, 8.2, "bold", "1 1 1");
  });
}

function 添加收益续页标题(页面: 页面内容, 数据: 收益核算表PDF数据): void {
  填充矩形(页面, 0, 0, 页面宽度, 48, 蓝色);
  添加文本(页面, "微盾产品收益核算表（续）", 左边距, 28, 14, "bold", "1 1 1");
  添加文本(页面, 数据.报价编号 || "—", 页面宽度 - 160, 28, 9, "regular", "0.78 0.86 1");
}

function 添加收益键值区(
  页面: 页面内容,
  标题: string,
  items: Array<[string, string | null]>,
  起始Y: number,
): number {
  let y = 起始Y;
  填充矩形(页面, 左边距, y, 内容宽度, 26, 浅蓝色);
  添加文本(页面, 标题, 左边距 + 10, y + 17, 10, "bold", 强调蓝色);
  y += 26;
  const 行高 = 27;
  const 列宽 = 内容宽度 / 2;
  for (let 下标 = 0; 下标 < items.length; 下标 += 2) {
    if (下标 % 2 === 1) 填充矩形(页面, 左边距, y, 内容宽度, 行高, "0.98 0.99 1");
    for (let 列 = 0; 列 < 2; 列 += 1) {
      const 项 = items[下标 + 列];
      if (!项) continue;
      const x = 左边距 + 列 * 列宽;
      添加文本(页面, 项[0], x + 10, y + 18, 8.5, "regular", 次要色);
      添加文本(页面, 格式金额(项[1] || "—"), x + 126, y + 18, 9.2, "bold", 正文色);
    }
    y += 行高;
  }
  画表格线(
    页面,
    起始Y,
    y,
    [内容宽度 / 2, 内容宽度 / 2],
    [
      起始Y + 26,
      ...Array.from(
        { length: Math.ceil(items.length / 2) },
        (_, index) => 起始Y + 26 + (index + 1) * 行高,
      ),
    ],
  );
  return y;
}

function 添加收益硬件表(
  页面: 页面内容,
  明细: 收益核算表PDF数据["硬件明细"],
  起始Y: number,
): number {
  const 列 = [左边距, 218, 292, 398];
  const 表头Y = 起始Y;
  添加文本(页面, "硬件成本明细", 左边距, 表头Y + 12, 10, "bold", 强调蓝色);
  填充矩形(页面, 左边距, 表头Y + 20, 内容宽度, 24, 浅蓝色);
  ["硬件型号", "数量", "内部成本合计", "年度成本合计"].forEach((标题, 下标) => {
    添加文本(页面, 标题, 列[下标]! + 8, 表头Y + 36, 8.2, "bold", 正文色);
  });
  let y = 表头Y + 44;
  明细.forEach((项, 下标) => {
    if (下标 % 2 === 1) 填充矩形(页面, 左边距, y, 内容宽度, 28, "0.98 0.99 1");
    添加文本(页面, 截断文本(项.型号, 28), 列[0]! + 8, y + 18, 8.2, "regular", 正文色);
    添加文本(页面, 项.数量, 列[1]! + 8, y + 18, 8.2, "regular", 正文色);
    添加文本(页面, 格式金额(项.内部成本合计 || "—"), 列[2]! + 8, y + 18, 8.2, "regular", 正文色);
    添加文本(页面, 格式金额(项.年度成本合计 || "—"), 列[3]! + 8, y + 18, 8.2, "regular", 正文色);
    y += 28;
  });
  画表格线(
    页面,
    表头Y + 20,
    y,
    [160, 74, 106, 154],
    [表头Y + 44, ...明细.map((_, index) => 表头Y + 44 + (index + 1) * 28)],
  );
  return y;
}

function 添加收益页脚(页面: 页面内容, y: number, 数据: 收益核算表PDF数据): void {
  const 页脚Y = Math.min(Math.max(y + 26, 720), 802);
  画线(页面, 左边距, 页脚Y, 页面宽度 - 42, 页脚Y, 边框色, 0.7);
  添加文本(页面, `公式版本：${数据.公式版本}`, 左边距, 页脚Y + 20, 8, "regular", 次要色);
  添加文本(页面, "本表由联软渠道管理平台自动生成", 300, 页脚Y + 20, 8, "regular", 次要色);
  添加文本(
    页面,
    "内部收益数据，请按授权范围使用",
    左边距,
    页脚Y + 36,
    7.5,
    "regular",
    "0.55 0.59 0.66",
  );
}

/** 生成泛微 OA 的采购内容字段；硬件只在 PDF 附件中展示。 */
export function 生成订单预审采购内容(明细: 正式报价单明细[], 是否补充标准质保 = true): string {
  const 标准明细 = 补齐默认明细(明细, 是否补充标准质保);
  const 软件 = 标准明细.filter((项) => 项.类型 === "软件产品");
  const 服务 = 标准明细.filter((项) => 项.类型 === "服务项");
  const 行: string[] = [];
  if (软件.length) {
    行.push("软件产品：");
    软件.forEach((项, 下标) => {
      行.push(
        `${下标 + 1}. ${项.名称}，授权端点数：${规范数量标签(项.数量标签 || `${项.数量} 点`)}，小计：${格式金额带符号(项.金额)}`,
      );
    });
  }
  if (服务.length) {
    if (行.length) 行.push("");
    行.push("服务项：");
    服务.forEach((项, 下标) => {
      行.push(
        `${下标 + 1}. ${项.名称}，数量：${规范数量标签(项.数量标签 || 项.数量)}，小计：${格式金额带符号(项.金额)}`,
      );
    });
  }
  return 行.join("\n");
}

function 创建页面内容(
  报价单: 正式报价单数据,
  分组: Array<{ 标题: string; 数量列名: string; 数据: 正式报价单明细[] }>,
  字体: 嵌入中文字体,
): 页面内容[] {
  const 内容: 页面内容[] = [];
  let 当前页 = 创建空页面(字体);
  let y = 238;
  添加页眉(当前页, 报价单);

  const 添加到下一页 = () => {
    内容.push(当前页);
    当前页 = 创建空页面(字体);
    y = 72;
    添加续页标题(当前页, 报价单);
  };

  添加文本(当前页, "产品明细", 左边距, y, 13, "bold", 正文色);
  y += 28;
  const 明细行高 = (项: 正式报价单明细) => Math.max(1, 拆分文本(项.名称, 19).length) * 30;
  for (const 分组项 of 分组) {
    if (!分组项.数据.length) continue;
    // 明细组可能超过一页。按实际行高逐行装箱，避免整组被推到下一页后首页只剩标题。
    let 待排 = 分组项.数据;
    let 首段 = true;
    let 已排行数 = 0;
    while (待排.length) {
      if (y + 36 + 明细行高(待排[0]!) > 680) {
        添加到下一页();
        添加文本(当前页, "产品明细（续）", 左边距, y, 13, "bold", 正文色);
        y += 28;
      }
      const 可用高度 = 680 - y - 36;
      let 占用高度 = 0;
      let 本段行数 = 0;
      for (const 项 of 待排) {
        const 行高 = 明细行高(项);
        if (本段行数 > 0 && 占用高度 + 行高 > 可用高度) break;
        占用高度 += 行高;
        本段行数 += 1;
      }
      if (本段行数 === 0) 本段行数 = 1;
      const 本段数据 = 待排.slice(0, 本段行数);
      y = 添加明细分组(
        当前页,
        {
          ...分组项,
          标题: 首段 ? 分组项.标题 : `${分组项.标题}（续）`,
          数据: 本段数据,
        },
        y,
        报价单.隐藏价格 === true,
        已排行数,
        报价单.隐藏明细价格 === true,
      );
      y += 18;
      已排行数 += 本段行数;
      待排 = 待排.slice(本段行数);
      首段 = false;
      if (待排.length) {
        添加到下一页();
        添加文本(当前页, "产品明细（续）", 左边距, y, 13, "bold", 正文色);
        y += 28;
      }
    }
  }

  if (y + 180 > 790) 添加到下一页();
  添加合计与签章(当前页, 报价单, y);
  内容.push(当前页);
  return 内容;
}

interface 页面内容 {
  指令: string[];
  字体: 嵌入中文字体;
}

function 创建空页面(字体: 嵌入中文字体): 页面内容 {
  return { 指令: [], 字体 };
}

function 添加页眉(页面: 页面内容, 报价单: 正式报价单数据): void {
  填充矩形(页面, 0, 0, 页面宽度, 224, 蓝色);
  添加文本(页面, "联软科技（深圳）有限公司", 左边距, 38, 14, "bold", "1 1 1");
  添加文本(页面, "联软安全产品报价单", 左边距, 99, 23, "bold", "1 1 1");
  添加文本(页面, "企业级安全产品与渠道服务报价", 左边距, 122, 10, "regular", "0.76 0.86 1");

  const 元数据: Array<[string, string]> = [
    ["报价编号", 报价单.报价编号 || "未登记"],
    ["客户名称", 报价单.最终用户 || "未填写"],
    ["渠道名称", 报价单.合同对方 || "未填写"],
    ["项目名称", 报价单.项目名称 || "—"],
    ["报价日期", 格式日期(报价单.生成时间)],
    ["有效期", 报价单.有效期 ? `${报价单.有效期} 天` : "—"],
    ["端点数量", 报价单.端点数量 ? `${报价单.端点数量} 台` : "—"],
    ["报价状态", 报价单.报价状态 || "—"],
  ];
  元数据.forEach(([标签, 值], 下标) => {
    const 列 = 下标 % 3;
    const 行 = Math.floor(下标 / 3);
    const x = 左边距 + 列 * 171;
    const y = 141 + 行 * 27;
    填充矩形(页面, x, y, 160, 22, "0.12 0.25 0.43");
    添加文本(页面, 标签, x + 8, y + 9, 7, "regular", "0.67 0.78 0.92");
    添加文本(页面, 适配文本宽度(值, 144, 8.5), x + 8, y + 19, 8.5, "bold", "1 1 1");
  });
}

function 添加续页标题(页面: 页面内容, 报价单: 正式报价单数据): void {
  填充矩形(页面, 0, 0, 页面宽度, 52, 蓝色);
  添加文本(页面, "联软安全产品报价单", 左边距, 29, 14, "bold", "1 1 1");
  添加文本(页面, 报价单.报价编号 || "未登记", 页面宽度 - 150, 29, 9, "regular", "0.78 0.86 1");
}

function 添加明细分组(
  页面: 页面内容,
  分组: { 标题: string; 数量列名: string; 数据: 正式报价单明细[] },
  起始Y: number,
  隐藏价格 = false,
  起始序号 = 0,
  隐藏明细价格 = false,
): number {
  const 列 = {
    序号: 左边距,
    名称: 72,
    数量: 隐藏明细价格 ? 392 : 256,
    单价: 334,
    小计: 438,
  };
  添加文本(页面, 分组.标题, 左边距, 起始Y, 11, "bold", 强调蓝色);
  const 表头Y = 起始Y + 12;
  填充矩形(页面, 左边距, 表头Y, 内容宽度, 24, 浅蓝色);
  添加文本(页面, "序号", 列.序号 + 8, 表头Y + 16, 8.5, "bold", 正文色);
  添加文本(页面, "产品名称", 列.名称 + 8, 表头Y + 16, 8.5, "bold", 正文色);
  添加文本(页面, 分组.数量列名, 列.数量 + 8, 表头Y + 16, 8.5, "bold", 正文色);
  if (!隐藏明细价格) {
    添加文本(页面, "单价（元）", 列.单价 + 8, 表头Y + 16, 8.5, "bold", 正文色);
    添加文本(页面, "小计（元）", 列.小计 + 8, 表头Y + 16, 8.5, "bold", 正文色);
  }
  let y = 表头Y + 24;
  const 行边界 = [表头Y, y];
  分组.数据.forEach((项, 下标) => {
    const 名称行 = 拆分文本(项.名称, 19);
    const 行高 = Math.max(1, 名称行.length) * 30;
    if (下标 % 2 === 1) 填充矩形(页面, 左边距, y, 内容宽度, 行高, "0.98 0.99 1");
    添加文本(页面, String(起始序号 + 下标 + 1), 列.序号 + 10, y + 19, 9, "regular", 正文色);
    名称行.forEach((行文本, 行下标) =>
      添加文本(页面, 行文本, 列.名称 + 8, y + 18 + 行下标 * 14, 8.8, "regular", 正文色),
    );
    添加文本(
      页面,
      规范数量标签(项.数量标签 || 项.数量),
      列.数量 + 8,
      y + 19,
      8.8,
      "regular",
      正文色,
    );
    if (!隐藏明细价格) {
      添加文本(
        页面,
        隐藏价格 ? "—" : 格式金额(项.单价),
        列.单价 + 8,
        y + 19,
        8.8,
        "regular",
        正文色,
      );
      添加文本(
        页面,
        隐藏价格 ? "待区管定价" : 格式金额(项.金额),
        列.小计 + 8,
        y + 19,
        8.8,
        "bold",
        正文色,
      );
    }
    y += 行高;
    行边界.push(y);
  });
  画表格线(页面, 表头Y, y, 隐藏明细价格 ? [30, 320, 161] : [30, 184, 78, 104, 115], 行边界);
  return y;
}

function 添加合计与签章(页面: 页面内容, 报价单: 正式报价单数据, 起始Y: number): void {
  let y = 起始Y + 2;
  if (报价单.工作量说明) {
    填充矩形(页面, 左边距, y, 内容宽度, 46, "0.95 0.99 0.93");
    添加文本(页面, "标准工作量建议", 左边距 + 12, y + 17, 9.5, "bold", "0.14 0.46 0.10");
    添加文本(页面, 截断文本(报价单.工作量说明, 58), 左边距 + 12, y + 33, 8.5, "regular", 次要色);
    if (报价单.标准人天)
      添加文本(
        页面,
        `${报价单.标准人天} 人天`,
        页面宽度 - 120,
        y + 26,
        12,
        "bold",
        "0.14 0.46 0.10",
      );
    y += 62;
  }
  const 合计宽度 = 220;
  const 合计X = 页面宽度 - 42 - 合计宽度;
  const 隐藏明细价格 = 报价单.隐藏明细价格 === true && 报价单.隐藏价格 !== true;
  填充矩形(页面, 合计X, y, 合计宽度, 隐藏明细价格 ? 58 : 72, "0.96 0.98 1");
  if (!隐藏明细价格) {
    添加文本(页面, "产品合计", 合计X + 14, y + 20, 9, "regular", 次要色);
    添加文本(
      页面,
      报价单.隐藏价格 ? "待区管定价" : 格式金额(报价单.合计金额),
      合计X + 145,
      y + 20,
      9,
      "regular",
      正文色,
    );
    添加文本(页面, "实施服务费", 合计X + 14, y + 39, 9, "regular", 次要色);
    添加文本(页面, "另行报价", 合计X + 145, y + 39, 9, "regular", 次要色);
    画线(页面, 合计X + 12, y + 47, 合计X + 合计宽度 - 12, y + 47, "0.78 0.84 0.94", 0.7);
  }
  添加文本(页面, "报价总额", 合计X + 14, y + (隐藏明细价格 ? 35 : 64), 10.5, "bold", 强调蓝色);
  添加文本(
    页面,
    报价单.隐藏价格 ? "待区管定价" : 格式金额(报价单.合计金额),
    合计X + 145,
    y + (隐藏明细价格 ? 35 : 64),
    10.5,
    "bold",
    强调蓝色,
  );
  y += 隐藏明细价格 ? 90 : 104;
  画线(页面, 左边距, y, 页面宽度 - 42, y, 边框色, 0.7);
  添加文本(页面, "报价方签章：___________________", 左边距, y + 26, 8.5, "regular", 次要色);
  添加文本(页面, "客户方签章：___________________", 300, y + 26, 8.5, "regular", 次要色);
  添加文本(页面, "日期：___________________", 左边距, y + 47, 8.5, "regular", 次要色);
  添加文本(页面, "日期：___________________", 300, y + 47, 8.5, "regular", 次要色);
  添加文本(
    页面,
    "联系电话：400-800-XXXX    官网：www.unisoft.com.cn",
    左边距,
    y + 69,
    8,
    "regular",
    次要色,
  );
  添加文本(
    页面,
    "本报价单由联软渠道管理平台自动生成",
    左边距,
    y + 84,
    7.5,
    "regular",
    "0.55 0.59 0.66",
  );
}

function 画表格线(
  页面: 页面内容,
  起始Y: number,
  结束Y: number,
  列宽: number[],
  行边界: number[],
): void {
  let x = 左边距;
  画线(页面, x, 起始Y, x, 结束Y, 边框色, 0.6);
  for (const 宽度 of 列宽) {
    x += 宽度;
    画线(页面, x, 起始Y, x, 结束Y, 边框色, 0.6);
  }
  for (const y of new Set([起始Y, ...行边界, 结束Y])) {
    画线(页面, 左边距, y, 页面宽度 - 42, y, 边框色, 0.6);
  }
}

function 填充矩形(
  页面: 页面内容,
  x: number,
  y: number,
  宽度: number,
  高度: number,
  颜色: string,
): void {
  页面.指令.push(
    `${颜色} rg ${数字(x)} ${数字(页面高度 - y - 高度)} ${数字(宽度)} ${数字(高度)} re f`,
  );
}

function 画线(
  页面: 页面内容,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  颜色: string,
  宽度: number,
): void {
  页面.指令.push(
    `${颜色} RG ${数字(宽度)} w ${数字(x1)} ${数字(页面高度 - y1)} m ${数字(x2)} ${数字(页面高度 - y2)} l S`,
  );
}

function 添加文本(
  页面: 页面内容,
  文本: string,
  x: number,
  y: number,
  字号: number,
  字重: "regular" | "bold",
  颜色: string,
): void {
  let 当前X = x;
  const 片段 = 文本.replace(/[\r\n]/g, " ").match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) || [];
  for (const 一段 of 片段) {
    const 是否拉丁 = /^[\x20-\x7e]+$/.test(一段);
    let 字体名 = "/F1";
    let 内容 = "";
    let 推进 = 0;
    if (是否拉丁) {
      字体名 = 字重 === "bold" ? "/F3" : "/F2";
      内容 = `(${转义PDF文本(一段)}) Tj`;
      推进 = 拉丁文本宽度(一段, 字号);
    } else {
      let 十六进制 = "";
      for (const 字符 of Array.from(一段)) {
        const { 编号, 宽度 } = 编码中文字符(页面.字体, 字符);
        十六进制 += 编号.toString(16).padStart(4, "0").toUpperCase();
        推进 += (宽度 / 1000) * 字号;
      }
      内容 = `<${十六进制}> Tj`;
    }
    页面.指令.push(
      `BT ${颜色} rg ${字体名} ${数字(字号)} Tf 1 0 0 1 ${数字(当前X)} ${数字(页面高度 - y)} Tm ${内容} ET`,
    );
    当前X += 推进;
  }
}

function 生成PDF(页面列表: 页面内容[], 标识: string, 字体: 嵌入中文字体): Buffer {
  const 对象: Array<string | Buffer> = [];
  const 页面对象起始编号 = 7;
  const 内容对象起始编号 = 页面对象起始编号 + 页面列表.length;
  const 描述符编号 = 内容对象起始编号 + 页面列表.length;
  const 字体文件编号 = 描述符编号 + 1;
  const 字符映射编号 = 描述符编号 + 2;
  const 字体名 = `${生成字体标识(标识)}+${中文字体基础名}`;
  const 缩放 = 1000 / 字体.源字体.unitsPerEm;
  对象.push("<< /Type /Catalog /Pages 2 0 R >>");
  对象.push(
    `<< /Type /Pages /Kids [${页面列表.map((_, i) => `${页面对象起始编号 + i} 0 R`).join(" ")}] /Count ${页面列表.length} >>`,
  );
  对象.push(
    `<< /Type /Font /Subtype /Type0 /BaseFont /${字体名} /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode ${字符映射编号} 0 R >>`,
  );
  对象.push(
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${字体名} /CIDToGIDMap /Identity /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${描述符编号} 0 R /DW 1000 /W [${生成宽度数组(字体)}] >>`,
  );
  对象.push("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>");
  对象.push("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>");
  for (let i = 0; i < 页面列表.length; i += 1) {
    const 内容编号 = 内容对象起始编号 + i;
    对象.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${页面宽度} ${页面高度}] /Resources << /Font << /F1 3 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents ${内容编号} 0 R >>`,
    );
  }
  for (let i = 0; i < 页面列表.length; i += 1) {
    const 页面 = 页面列表[i];
    if (!页面) continue;
    const 内容 = [
      ...页面.指令,
      `BT /F2 8 Tf 0.45 0.5 0.58 rg 1 0 0 1 510 24 Tm (${i + 1}/${页面列表.length}) Tj ET`,
    ].join("\n");
    对象.push(`<< /Length ${Buffer.byteLength(内容, "binary")} >>\nstream\n${内容}\nendstream`);
  }
  对象.push(生成字体描述符(字体名, 字体, 缩放, 字体文件编号));
  对象.push(生成字体文件对象(字体));
  对象.push(生成字符映射对象(字体));
  const 文件头 = "%PDF-1.7\n%\xE2\xE3\xCF\xD3\n";
  const 分段: Buffer[] = [Buffer.from(文件头, "binary")];
  const 偏移 = [0];
  let 已写字节 = Buffer.byteLength(文件头, "binary");
  for (let i = 0; i < 对象.length; i += 1) {
    偏移.push(已写字节);
    const 单项 = 对象[i];
    const 二进制 = Buffer.isBuffer(单项)
      ? Buffer.concat([
          Buffer.from(`${i + 1} 0 obj\n`, "binary"),
          单项,
          Buffer.from("\nendobj\n", "binary"),
        ])
      : Buffer.from(`${i + 1} 0 obj\n${单项}\nendobj\n`, "binary");
    分段.push(二进制);
    已写字节 += 二进制.length;
  }
  const 交叉引用偏移 = 已写字节;
  const 标识摘要 = crypto.createHash("md5").update(标识, "utf8").digest("hex").toUpperCase();
  分段.push(
    Buffer.from(
      [
        `xref\n0 ${对象.length + 1}`,
        "0000000000 65535 f ",
        ...偏移.slice(1).map((值) => `${String(值).padStart(10, "0")} 00000 n `),
        `trailer\n<< /Size ${对象.length + 1} /Root 1 0 R /ID [<${标识摘要}> <${标识摘要}>] >>`,
        `startxref\n${交叉引用偏移}\n%%EOF\n`,
      ].join("\n"),
      "binary",
    ),
  );
  return Buffer.concat(分段);
}

/** PDF 规范要求子集字体带 6 位大写字母前缀，这里由文档标识稳定派生。 */
function 生成字体标识(标识: string): string {
  const 摘要 = crypto.createHash("md5").update(标识, "utf8").digest();
  return Array.from({ length: 6 }, (_, 下标) =>
    String.fromCharCode(65 + ((摘要[下标] ?? 0) % 26)),
  ).join("");
}

function 生成宽度数组(字体: 嵌入中文字体): string {
  return [...字体.宽度表.entries()]
    .sort((左, 右) => 左[0] - 右[0])
    .map(([编号, 宽度]) => `${编号} [${宽度}]`)
    .join(" ");
}

function 生成字体描述符(
  字体名: string,
  字体: 嵌入中文字体,
  缩放: number,
  字体文件编号: number,
): string {
  const { bbox, ascent, descent, capHeight } = 字体.源字体;
  const 上沿 = 数字(ascent * 缩放);
  const 下沿 = 数字(descent * 缩放);
  return [
    "<< /Type /FontDescriptor",
    `/FontName /${字体名}`,
    "/Flags 4",
    `/FontBBox [${数字(bbox.minX * 缩放)} ${数字(bbox.minY * 缩放)} ${数字(bbox.maxX * 缩放)} ${数字(bbox.maxY * 缩放)}]`,
    `/ItalicAngle ${数字(字体.源字体.italicAngle || 0)}`,
    `/Ascent ${上沿}`,
    `/Descent ${下沿}`,
    `/CapHeight ${数字((capHeight || ascent) * 缩放)}`,
    "/StemV 0",
    `/FontFile2 ${字体文件编号} 0 R >>`,
  ].join(" ");
}

function 生成字体文件对象(字体: 嵌入中文字体): Buffer {
  const 子集字节 = Buffer.from(字体.子集.encode());
  const 压缩字节 = zlib.deflateSync(子集字节);
  return Buffer.concat([
    Buffer.from(
      `<< /Length ${压缩字节.length} /Length1 ${子集字节.length} /Filter /FlateDecode >>\nstream\n`,
      "binary",
    ),
    压缩字节,
    Buffer.from("\nendstream", "binary"),
  ]);
}

/** 生成 CID 到 Unicode 的 ToUnicode CMap，保证复制和检索报价单文字不乱码。 */
function 生成字符映射对象(字体: 嵌入中文字体): string {
  const 条目 = [...字体.字符表.entries()].sort((左, 右) => 左[0] - 右[0]);
  const 映射段: string[] = [];
  for (let 下标 = 0; 下标 < 条目.length; 下标 += 100) {
    const 分片 = 条目.slice(下标, 下标 + 100);
    映射段.push(`${分片.length} beginbfrange`);
    for (const [编号, 码点] of 分片) {
      const 编号十六进制 = 编号.toString(16).padStart(4, "0").toUpperCase();
      映射段.push(`<${编号十六进制}> <${编号十六进制}> <${转UTF16十六进制(码点)}>`);
    }
    映射段.push("endbfrange");
  }
  const 内容 = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <ffff>",
    "endcodespacerange",
    ...映射段,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
  return `<< /Length ${Buffer.byteLength(内容, "binary")} >>\nstream\n${内容}\nendstream`;
}

function 转UTF16十六进制(码点: number): string {
  if (码点 > 0xffff) {
    const 余值 = 码点 - 0x10000;
    const 高位 = 0xd800 | (余值 >>> 10);
    const 低位 = 0xdc00 | (余值 & 0x3ff);
    return `${高位.toString(16).padStart(4, "0")}${低位.toString(16).padStart(4, "0")}`.toUpperCase();
  }
  return 码点.toString(16).padStart(4, "0").toUpperCase();
}

function 补齐默认明细(明细: 正式报价单明细[], 是否补充标准质保 = true): 正式报价单明细[] {
  const 结果 = 明细.map((项) => ({
    ...项,
    类型: 项.类型 || 推断明细类型(项),
    数量标签: 项.数量标签 || 推断数量标签(项),
  }));
  if (是否补充标准质保 && !结果.some((项) => 项.名称.trim() === "标准质保服务（赠送1年）")) {
    结果.push({
      名称: "标准质保服务（赠送1年）",
      数量: "1",
      数量标签: "1 年",
      单价: "0",
      金额: "0",
      类型: "服务项",
    });
  }
  return 结果;
}

function 推断明细类型(项: 正式报价单明细): 正式报价单明细类型 {
  if (/质保|维护|服务|实施|培训|部署|安装|售后/.test(项.名称)) return "服务项";
  if (/硬件|设备|服务器|网关|探针/.test(项.名称)) return "硬件设备";
  return "软件产品";
}

function 推断数量标签(项: 正式报价单明细): string {
  if (项.类型 === "软件产品") return `${格式数量(项.数量)} 点`;
  if (项.名称.includes("质保") || 项.名称.includes("年")) return `${格式数量(项.数量)} 年`;
  return 格式数量(项.数量);
}

function 格式金额带符号(值: string): string {
  return `¥${格式金额(值)}`;
}

function 格式金额(值: string): string {
  const 数字值 = Number(值);
  if (!Number.isFinite(数字值)) return "0";
  return 数字值.toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function 格式数量(值: string): string {
  const 数字值 = Number(值);
  if (!Number.isFinite(数字值)) return 值;
  return 数字值.toLocaleString("zh-CN", { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}

function 规范数量标签(值: string): string {
  const 匹配 = 值.trim().match(/^(-?[\d.]+)(.*)$/);
  return 匹配 ? `${格式数量(匹配[1] || "0")}${匹配[2] || ""}` : 值;
}

function 格式日期(值: string): string {
  const 日期 = new Date(值);
  return Number.isNaN(日期.getTime()) ? 值 : 日期.toISOString().slice(0, 10);
}

function 拆分文本(值: string, 每行字符数: number): string[] {
  const 字符 = Array.from(值 || "");
  if (!字符.length) return ["—"];
  const 结果: string[] = [];
  for (let i = 0; i < 字符.length; i += 每行字符数)
    结果.push(字符.slice(i, i + 每行字符数).join(""));
  return 结果;
}

function 截断文本(值: string, 最大字符数: number): string {
  const 字符 = Array.from(值 || "");
  return 字符.length > 最大字符数 ? `${字符.slice(0, 最大字符数 - 1).join("")}…` : 值 || "—";
}

/** 按可用宽度裁剪文本，保证报价编号等关键信息尽量完整显示。 */
function 适配文本宽度(值: string, 最大宽度: number, 字号: number): string {
  const 字符 = Array.from(值 || "");
  if (!字符.length) return "—";
  let 已用宽度 = 0;
  let 结果 = "";
  for (const 字符项 of 字符) {
    已用宽度 += /[\x20-\x7e]/.test(字符项) ? 拉丁字符宽度(字符项, 字号) : 字号;
    if (已用宽度 > 最大宽度 - 字号) return `${结果}…`;
    结果 += 字符项;
  }
  return 结果;
}

/** Times-Roman 逐字符宽度近似值，保证中西文混排时后续字符不发生重叠。 */
function 拉丁字符宽度(字符: string, 字号: number): number {
  const 码点 = 字符.codePointAt(0) ?? 0;
  if (码点 === 32) return 字号 * 0.25;
  if (码点 >= 48 && 码点 <= 57) return 字号 * 0.5;
  if (码点 >= 65 && 码点 <= 90) return 字号 * 0.68;
  if (码点 >= 97 && 码点 <= 122) return 字号 * 0.52;
  if (".,:;!|'`".includes(字符)) return 字号 * 0.28;
  return 字号 * 0.5;
}

function 拉丁文本宽度(文本: string, 字号: number): number {
  return Array.from(文本).reduce((总数, 字符) => 总数 + 拉丁字符宽度(字符, 字号), 0);
}

function 数字(值: number): string {
  return Number.isInteger(值) ? String(值) : 值.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function 转义PDF文本(文本: string): string {
  return 文本.replace(/[\\()]/g, (字符) => `\\${字符}`);
}
