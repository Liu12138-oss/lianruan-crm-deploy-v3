<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

import type {
  区域经营阶段代码,
  区域经营总览,
  省份经营总览,
} from "../../../../../apps/web/src/api/business-client.js";
import MetalProvinceMap from "../../../../../apps/web/src/features/platform/MetalProvinceMap.vue";
import 全国模拟数据 from "./data/national.json";
import 广州模拟数据 from "./data/guangzhou.json";

type 视角类型 = "national" | "region";
type 指标键 =
  | "channels"
  | "cooperating"
  | "firstOrder"
  | "opportunity"
  | "orders"
  | 区域经营阶段代码;

interface 指标定义 {
  键: 指标键;
  名称: string;
  短名称: string;
  读取省份: (省份: 省份经营总览) => number;
  读取总量: (总览: 区域经营总览) => number;
  格式化: (值: number) => string;
}

const 全国总览 = 全国模拟数据 as unknown as 区域经营总览;
const 广州总览 = 广州模拟数据 as unknown as 区域经营总览;
const 当前视角 = ref<视角类型>("national");
const 当前指标键 = ref<指标键>("channels");
const 弹窗省份名称 = ref("");

const 阶段代码列表: Array<{ 代码: 区域经营阶段代码; 名称: string }> = [
  { 代码: "firstVisit", 名称: "初次拜访" },
  { 代码: "training", 名称: "统一培训" },
  { 代码: "customerOpen", 名称: "客户开放" },
  { 代码: "certification", 名称: "技术认证" },
  { 代码: "registration", 名称: "商机报备" },
  { 代码: "firstOrder", 名称: "首单合作" },
];

const 当前总览 = computed(() => (当前视角.value === "national" ? 全国总览 : 广州总览));
const 是超管视角 = computed(() => 当前总览.value.范围.类型 === "national");
const 省份数据 = computed(() => 当前总览.value.省份);
const 当前省份 = computed(
  () => 省份数据.value.find((省份) => 省份.名称 === 弹窗省份名称.value) || null,
);

function 格式化数量(值: number): string {
  return `${Math.round(值)}`;
}

function 格式化金额(值: number): string {
  if (Math.abs(值) >= 100000000) return `${(值 / 100000000).toFixed(2)} 亿`;
  if (Math.abs(值) >= 10000) return `${(值 / 10000).toFixed(1)} 万`;
  return `${Math.round(值)}`;
}

const 主指标: 指标定义[] = [
  {
    键: "channels",
    名称: "渠道总量",
    短名称: "渠道",
    读取省份: (省份) => 省份.渠道总数,
    读取总量: (总览) => 总览.汇总.渠道总数,
    格式化: 格式化数量,
  },
  {
    键: "cooperating",
    名称: "合作中渠道",
    短名称: "合作中",
    读取省份: (省份) => 省份.合作中渠道,
    读取总量: (总览) => 总览.汇总.合作中渠道,
    格式化: 格式化数量,
  },
  {
    键: "firstOrder",
    名称: "首单渠道",
    短名称: "首单渠道",
    读取省份: (省份) => 省份.首单渠道,
    读取总量: (总览) => 总览.汇总.首单渠道,
    格式化: 格式化数量,
  },
  {
    键: "opportunity",
    名称: "有效商机金额",
    短名称: "商机金额",
    读取省份: (省份) => 省份.有效商机金额,
    读取总量: (总览) => 总览.汇总.有效商机金额,
    格式化: 格式化金额,
  },
  {
    键: "orders",
    名称: "确认订单金额",
    短名称: "订单金额",
    读取省份: (省份) => 省份.确认订单金额,
    读取总量: (总览) => 总览.汇总.确认订单金额,
    格式化: 格式化金额,
  },
];

const 阶段指标: 指标定义[] = 阶段代码列表.map((阶段) => ({
  键: 阶段.代码,
  名称: 阶段.名称,
  短名称: 阶段.名称,
  读取省份: (省份) => 省份.阶段[阶段.代码],
  读取总量: (总览) => 总览.阶段.find((项) => 项.代码 === 阶段.代码)?.数量 || 0,
  格式化: 格式化数量,
}));

const 全部指标 = [...主指标, ...阶段指标];
const 当前指标 = computed(
  () => 全部指标.find((指标) => 指标.键 === 当前指标键.value) || 主指标[0]!,
);
const 地图指标值 = computed(() =>
  Object.fromEntries(省份数据.value.map((省份) => [省份.名称, 当前指标.value.读取省份(省份)])),
);
const 当前指标总量 = computed(() => 当前指标.value.读取总量(当前总览.value));
const 省份排行 = computed(() =>
  [...省份数据.value]
    .sort((左, 右) => 当前指标.value.读取省份(右) - 当前指标.value.读取省份(左))
    .slice(0, 6),
);
const 排行最大值 = computed(() =>
  Math.max(1, ...省份排行.value.map((省份) => 当前指标.value.读取省份(省份))),
);

const 六阶段明细 = computed(() => {
  const 首阶段数量 = Math.max(1, 当前总览.value.阶段[0]?.数量 || 1);
  return 当前总览.value.阶段.map((阶段, 序号) => ({
    ...阶段,
    序号: String(序号 + 1).padStart(2, "0"),
    比例: Math.min(100, (阶段.数量 / 首阶段数量) * 100),
    较上阶段:
      序号 === 0 ? null : Math.max(0, (当前总览.value.阶段[序号 - 1]?.数量 || 0) - 阶段.数量),
  }));
});

const 最大阶段缺口 = computed(() => {
  let 缺口 = { 名称: "当前阶段", 数量: 0 };
  for (let 序号 = 1; 序号 < 当前总览.value.阶段.length; 序号 += 1) {
    const 当前 = 当前总览.value.阶段[序号]!;
    const 上一阶段 = 当前总览.value.阶段[序号 - 1]!;
    const 流失 = Math.max(0, 上一阶段.数量 - 当前.数量);
    if (流失 > 缺口.数量) 缺口 = { 名称: 当前.名称, 数量: 流失 };
  }
  return 缺口;
});

const 状态段 = computed(() => {
  const 状态 = 当前省份.value?.渠道状态;
  if (!状态) return [];
  const 合计 = Math.max(
    1,
    状态.合作中 + 状态.待审核 + 状态.未通过 + 状态.已停用,
  );
  return [
    { 名称: "合作中", 数量: 状态.合作中, 颜色: "#007aff" },
    { 名称: "待审核", 数量: 状态.待审核, 颜色: "#42b7ea" },
    { 名称: "未通过", 数量: 状态.未通过, 颜色: "#ffb547" },
    { 名称: "已停用", 数量: 状态.已停用, 颜色: "#7d8fa2" },
  ].map((项) => ({ ...项, 比例: (项.数量 / 合计) * 100 }));
});

const 弹窗省份阶段 = computed(() => {
  if (!当前省份.value) return [];
  const 首阶段数量 = Math.max(1, 当前省份.value.阶段.firstVisit);
  return 阶段代码列表.map((阶段, 序号) => ({
    ...阶段,
    序号: String(序号 + 1).padStart(2, "0"),
    数量: 当前省份.value?.阶段[阶段.代码] || 0,
    比例: Math.min(100, ((当前省份.value?.阶段[阶段.代码] || 0) / 首阶段数量) * 100),
  }));
});

const 当前省份订单排名 = computed(() => {
  if (!当前省份.value) return 0;
  const 排名 = [...省份数据.value]
    .sort((左, 右) => 右.确认订单金额 - 左.确认订单金额)
    .findIndex((省份) => 省份.名称 === 当前省份.value?.名称);
  return 排名 >= 0 ? 排名 + 1 : 0;
});

function 切换视角(视角: 视角类型): void {
  当前视角.value = 视角;
  关闭省份();
}

function 打开省份(省份名称: string): void {
  弹窗省份名称.value = 省份名称;
}

function 关闭省份(): void {
  弹窗省份名称.value = "";
}

function 处理键盘(event: KeyboardEvent): void {
  if (event.key === "Escape" && 当前省份.value) 关闭省份();
}

onMounted(() => window.addEventListener("keydown", 处理键盘));
onBeforeUnmount(() => window.removeEventListener("keydown", 处理键盘));
</script>

<template>
  <main class="原型页">
    <header class="顶栏">
      <div class="品牌">
        <span class="品牌标">联</span>
        <div>
          <strong>联软CRM系统</strong>
          <small>渠道经营数字化</small>
        </div>
      </div>
      <nav class="顶部导航" aria-label="页面预览导航">
        <span class="当前">经营总览</span>
        <span>客户管理</span>
        <span>商机作战</span>
        <span>订单中心</span>
        <span>渠道管理</span>
      </nav>
      <div class="预览标记"><i></i>交互式效果预览</div>
    </header>

    <section class="页面抬头">
      <div>
        <p class="面包屑">经营分析 / 经营总览</p>
        <h1>渠道区域经营总览</h1>
        <p class="说明">
          <span></span>
          {{ 是超管视角 ? "全国 34 个省级行政区" : "广州区 · 1 个省级区域" }}
          · 点击地图省份或右侧排行查看经营档案
        </p>
      </div>
      <div class="视角工具">
        <div class="视角切换" role="group" aria-label="切换数据范围">
          <button
            type="button"
            :class="{ active: 当前视角 === 'national' }"
            @click="切换视角('national')"
          >
            超管 · 全国
          </button>
          <button
            type="button"
            :class="{ active: 当前视角 === 'region' }"
            @click="切换视角('region')"
          >
            区管 · 广州区
          </button>
        </div>
        <span class="演示数据">演示数据</span>
      </div>
    </section>

    <section class="核心指标">
      <article>
        <span>渠道总量</span>
        <strong>{{ 当前总览.汇总.渠道总数 }}</strong>
        <small>家</small>
        <em
          >已覆盖
          {{ 省份数据.filter((省份) => 省份.渠道总数 > 0).length }} /
          {{ 省份数据.length }} 个省级区域</em
        >
      </article>
      <article>
        <span>合作中</span>
        <strong>{{ 当前总览.汇总.合作中渠道 }}</strong>
        <small>家</small>
        <em>合作率 {{ ((当前总览.汇总.合作中渠道 / 当前总览.汇总.渠道总数) * 100).toFixed(1) }}%</em>
      </article>
      <article>
        <span>首单渠道</span>
        <strong>{{ 当前总览.汇总.首单渠道 }}</strong>
        <small>家</small>
        <em>首单率 {{ 当前总览.汇总.首单率.toFixed(1) }}%</em>
      </article>
      <article>
        <span>有效商机</span>
        <strong>{{ 格式化金额(当前总览.汇总.有效商机金额) }}</strong>
        <small>元</small>
        <em>当前范围有效商机金额</em>
      </article>
      <article>
        <span>确认订单</span>
        <strong>{{ 格式化金额(当前总览.汇总.确认订单金额) }}</strong>
        <small>元</small>
        <em>2026 年 12 月口径</em>
      </article>
      <article>
        <span>待审批</span>
        <strong>{{ 当前总览.汇总.待审批 }}</strong>
        <small>项</small>
        <em>渠道准入与成员账号</em>
      </article>
    </section>

    <section class="驾驶舱">
      <header class="驾驶舱头">
        <div class="驾驶舱标题">
          <span class="驾驶舱图标">◎</span>
          <div>
            <strong>渠道覆盖空间态势</strong>
            <p>3D 金属浮雕 · 指标分级着色 · 点击省份打开经营档案</p>
          </div>
        </div>
        <div class="主指标切换" role="group" aria-label="地图经营指标">
          <button
            v-for="指标 in 主指标"
            :key="指标.键"
            type="button"
            :class="{ active: 当前指标键 === 指标.键 }"
            @click="当前指标键 = 指标.键"
          >
            {{ 指标.短名称 }}
          </button>
        </div>
      </header>

      <div class="阶段条">
        <span class="阶段标题">按成长阶段着色</span>
        <button
          v-for="(指标, 序号) in 阶段指标"
          :key="指标.键"
          type="button"
          :class="{ active: 当前指标键 === 指标.键 }"
          @click="当前指标键 = 指标.键"
        >
          <b>{{ String(序号 + 1).padStart(2, "0") }}</b>
          {{ 指标.名称 }}
        </button>
        <span class="指标提示">当前：{{ 当前指标.名称 }} {{ 当前指标.格式化(当前指标总量) }}</span>
      </div>

      <div class="驾驶舱主体">
        <aside class="数据侧栏 范围侧栏">
          <div class="侧栏眉题">
            <span>当前数据范围</span>
            <em>{{ 是超管视角 ? "全国视角" : "辖区视角" }}</em>
          </div>
          <h2>{{ 是超管视角 ? "全国经营总揽" : 当前总览.范围.名称 }}</h2>
          <p class="侧栏说明">
            {{ 是超管视角 ? "超级管理员 · 全国经营视角" : "区域管理员 · 仅查看本人辖区" }}
          </p>

          <div class="范围指标">
            <div><span>渠道</span><b>{{ 当前总览.汇总.渠道总数 }}</b><small>家</small></div>
            <div><span>合作中</span><b>{{ 当前总览.汇总.合作中渠道 }}</b><small>家</small></div>
            <div><span>首单</span><b>{{ 当前总览.汇总.首单渠道 }}</b><small>家</small></div>
            <div><span>待核对</span><b>{{ 当前总览.范围.待核对渠道数 }}</b><small>家</small></div>
          </div>

          <div class="判断框">
            <span>经营判断</span>
            <p v-if="最大阶段缺口.数量">
              当前最大转化缺口为「{{ 最大阶段缺口.名称 }}」上一阶段之后，流失
              {{ 最大阶段缺口.数量 }} 家渠道。
            </p>
            <p v-else>当前六段成长链路运转稳定，可继续关注商机质量与首单转化。</p>
          </div>

          <div class="六段列表">
            <div class="六段标题"><span>六阶段达成</span><em>渠道数</em></div>
            <div v-for="阶段 in 六阶段明细" :key="阶段.代码" class="六段行">
              <span>{{ 阶段.名称 }}</span>
              <b>{{ 阶段.数量 }}</b>
              <i><em :style="{ width: `${阶段.比例}%` }"></em></i>
            </div>
          </div>
        </aside>

        <section class="地图区">
          <MetalProvinceMap
            :省份数据="省份数据"
            :指标值="地图指标值"
            :指标名称="当前指标.名称"
            :选中省份="当前省份?.名称"
            @选择="打开省份"
          />
          <div class="地图提示">
            <span>交互提示</span>
            悬停查看指标，点击省份打开经营档案
          </div>
        </section>

        <aside class="数据侧栏 排行侧栏">
          <div class="侧栏眉题">
            <span>省份经营排行</span>
            <em>{{ 当前指标.短名称 }} · 前 {{ 省份排行.length }}</em>
          </div>
          <button
            v-for="(省份, 序号) in 省份排行"
            :key="省份.名称"
            type="button"
            class="排行行"
            :class="{ active: 当前省份?.名称 === 省份.名称 }"
            @click="打开省份(省份.名称)"
          >
            <b>{{ String(序号 + 1).padStart(2, "0") }}</b>
            <span>
              <span class="排行名称"
                ><strong>{{ 省份.简称 }}</strong
                ><em>{{ 当前指标.格式化(当前指标.读取省份(省份)) }}</em></span
              >
              <span class="排行条"
                ><i
                  :style="{ width: `${(当前指标.读取省份(省份) / 排行最大值) * 100}%` }"
                ></i
              ></span>
            </span>
          </button>

          <div class="排行提示">
            <span>快速查看</span>
            <p>点击省份排行，与地图标签共享同一份省份经营档案。</p>
          </div>

          <div v-if="省份排行[0]" class="重点省份">
            <span>当前指标领先</span>
            <strong>{{ 省份排行[0]?.简称 }}</strong>
            <b>{{ 当前指标.格式化(当前指标.读取省份(省份排行[0]!)) }}</b>
            <p>覆盖 {{ 省份排行[0]?.区域名称列表.join("、") }}</p>
          </div>
        </aside>
      </div>
    </section>

    <footer class="页脚">
      <span>交互式效果图 · 业务数字为演示数据</span>
      <span>正式页面按登录账号权限读取真实经营数据</span>
    </footer>

    <Transition name="淡入">
      <div v-if="当前省份" class="弹窗遮罩" @click.self="关闭省份">
        <section class="省份弹窗" role="dialog" aria-modal="true" aria-label="省份经营档案">
          <header class="弹窗头">
            <div>
              <span>省份经营档案 · {{ 是超管视角 ? "全国权限" : "辖区权限" }}</span>
              <h2>{{ 当前省份.名称 }}</h2>
              <p>
                覆盖 {{ 当前省份.区域名称列表.join("、") }} · 订单贡献排名第
                {{ 当前省份订单排名 }} / {{ 省份数据.length }}
              </p>
            </div>
            <button type="button" aria-label="关闭省份经营档案" @click="关闭省份">×</button>
          </header>

          <div class="弹窗指标">
            <article><span>渠道总量</span><b>{{ 当前省份.渠道总数 }}</b><small>家</small></article>
            <article><span>合作中</span><b>{{ 当前省份.合作中渠道 }}</b><small>家</small></article>
            <article><span>首单渠道</span><b>{{ 当前省份.首单渠道 }}</b><small>家</small></article>
            <article>
              <span>有效商机</span><b>{{ 格式化金额(当前省份.有效商机金额) }}</b><small>元</small>
            </article>
            <article>
              <span>确认订单</span><b>{{ 格式化金额(当前省份.确认订单金额) }}</b><small>元</small>
            </article>
            <article><span>待审批</span><b>{{ 当前省份.待审批 }}</b><small>项</small></article>
          </div>

          <div class="弹窗主体">
            <section class="弹窗阶段">
              <div class="弹窗节标题"><span>六阶段合作成长</span><em>按首阶段达成量对比</em></div>
              <div v-for="阶段 in 弹窗省份阶段" :key="阶段.代码" class="弹窗阶段行">
                <em>{{ 阶段.序号 }}</em>
                <span>{{ 阶段.名称 }}</span>
                <div><i :style="{ width: `${阶段.比例}%` }"></i></div>
                <b>{{ 阶段.数量 }} 家</b>
              </div>
            </section>

            <section class="弹窗状态">
              <div class="弹窗节标题"><span>渠道结构状态</span><em>共 {{ 当前省份.渠道总数 }} 家</em></div>
              <div class="状态条">
                <i
                  v-for="状态 in 状态段"
                  :key="状态.名称"
                  :style="{ width: `${状态.比例}%`, background: 状态.颜色 }"
                ></i>
              </div>
              <div class="状态图例">
                <span v-for="状态 in 状态段" :key="状态.名称">
                  <i :style="{ background: 状态.颜色 }"></i>{{ 状态.名称 }}
                  <b>{{ 状态.数量 }}</b>
                </span>
              </div>

              <div class="经营建议">
                <span>经营动作建议</span>
                <p v-if="当前省份.阶段.customerOpen > 当前省份.阶段.certification">
                  客户开放到技术认证存在 {{ 当前省份.阶段.customerOpen - 当前省份.阶段.certification }}
                  家渠道缺口，建议优先安排认证支持与联合拜访。
                </p>
                <p v-else>阶段转化保持稳定，可继续关注有效商机向确认订单的推进。</p>
              </div>
            </section>
          </div>

          <footer class="弹窗页脚">
            <span>按 Esc、点击遮罩或右上角关闭</span>
            <b>数据仅展示当前权限范围内省份</b>
          </footer>
        </section>
      </div>
    </Transition>
  </main>
</template>

<style scoped>
.原型页 {
  width: min(100%, 1920px);
  min-height: 100vh;
  margin: 0 auto;
  padding: 0 24px 12px;
}

.顶栏 {
  display: grid;
  height: 62px;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 28px;
  border-bottom: 1px solid rgba(31, 67, 96, 0.08);
}

.品牌 {
  display: flex;
  align-items: center;
  gap: 10px;
}

.品牌标 {
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: 10px;
  background: linear-gradient(145deg, #118fff, #0066da);
  box-shadow: 0 7px 18px rgba(0, 118, 255, 0.24);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
}

.品牌 div {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.品牌 strong {
  color: #163c60;
  font-size: 14px;
  font-weight: 700;
}

.品牌 small {
  color: #96a8b7;
  font-size: 8px;
  letter-spacing: 0.08em;
}

.顶部导航 {
  display: flex;
  height: 100%;
  align-items: center;
  gap: 3px;
}

.顶部导航 span {
  position: relative;
  display: inline-flex;
  height: 32px;
  align-items: center;
  padding: 0 15px;
  border-radius: 8px;
  color: #63788a;
  font-size: 11px;
}

.顶部导航 span.当前 {
  background: #fff;
  box-shadow: 0 5px 15px rgba(31, 77, 112, 0.08);
  color: #1478d4;
  font-weight: 600;
}

.顶部导航 span.当前::after {
  position: absolute;
  left: 50%;
  bottom: -15px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #007aff;
  box-shadow: 0 0 0 4px rgba(0, 122, 255, 0.08);
  content: "";
  transform: translateX(-50%);
}

.预览标记 {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 11px;
  border: 1px solid rgba(0, 122, 255, 0.2);
  border-radius: 999px;
  background: rgba(0, 122, 255, 0.05);
  color: #2677b9;
  font-size: 10px;
}

.预览标记 i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #0d8dff;
  box-shadow: 0 0 0 4px rgba(13, 141, 255, 0.1);
}

.页面抬头 {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 18px 2px 14px;
}

.面包屑 {
  margin: 0 0 8px;
  color: #9aabba;
  font-size: 10px;
}

.页面抬头 h1 {
  margin: 0;
  color: #132a40;
  font-size: 29px;
  font-weight: 650;
  letter-spacing: -0.04em;
}

.说明 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 0 0;
  color: #7c8f9f;
  font-size: 11px;
}

.说明 > span {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #18a56a;
  box-shadow: 0 0 0 3px rgba(24, 165, 106, 0.12);
}

.视角工具 {
  display: flex;
  align-items: center;
  gap: 10px;
}

.视角切换 {
  display: flex;
  padding: 3px;
  border: 1px solid rgba(32, 79, 113, 0.12);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.74);
  box-shadow: 0 6px 16px rgba(44, 85, 120, 0.05);
}

.视角切换 button {
  height: 31px;
  padding: 0 14px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #728799;
  font-size: 10px;
  transition: 0.2s ease;
}

.视角切换 button.active {
  background: linear-gradient(135deg, #0c87ff, #0869db);
  box-shadow: 0 6px 15px rgba(0, 113, 236, 0.22);
  color: #fff;
}

.演示数据 {
  padding: 7px 10px;
  border: 1px solid rgba(217, 148, 34, 0.22);
  border-radius: 7px;
  background: #fff9ec;
  color: #ac7417;
  font-size: 9px;
}

.核心指标 {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

.核心指标 article {
  position: relative;
  min-height: 94px;
  overflow: hidden;
  padding: 14px 16px 11px;
  border: 1px solid rgba(33, 77, 111, 0.09);
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: 0 8px 24px rgba(42, 81, 113, 0.04);
}

.核心指标 article::after {
  position: absolute;
  right: -20px;
  bottom: -33px;
  width: 112px;
  height: 75px;
  border: 1px solid rgba(0, 122, 255, 0.05);
  border-radius: 50%;
  content: "";
}

.核心指标 span {
  display: block;
  color: #8da0b1;
  font-size: 10px;
}

.核心指标 strong {
  display: inline-block;
  margin-top: 10px;
  color: #172f47;
  font-size: 26px;
  font-weight: 620;
  letter-spacing: -0.04em;
}

.核心指标 small {
  margin-left: 4px;
  color: #8fa4b6;
  font-size: 9px;
}

.核心指标 em {
  display: block;
  margin-top: 8px;
  color: #a0afbc;
  font-size: 8px;
  font-style: normal;
}

.驾驶舱 {
  overflow: hidden;
  border: 1px solid rgba(25, 59, 85, 0.24);
  border-radius: 18px;
  background: #051a2c;
  box-shadow: 0 18px 45px rgba(15, 46, 70, 0.16);
}

.驾驶舱头 {
  display: flex;
  height: 55px;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  border-bottom: 1px solid rgba(54, 132, 181, 0.22);
}

.驾驶舱标题 {
  display: flex;
  align-items: center;
  gap: 9px;
}

.驾驶舱图标 {
  display: grid;
  width: 27px;
  height: 27px;
  place-items: center;
  border: 1px solid rgba(65, 177, 239, 0.4);
  border-radius: 8px;
  background: rgba(0, 122, 255, 0.1);
  color: #74dcff;
  font-size: 15px;
}

.驾驶舱标题 strong {
  display: block;
  color: #dff4ff;
  font-size: 13px;
  font-weight: 600;
}

.驾驶舱标题 p {
  margin: 3px 0 0;
  color: #6b91ab;
  font-size: 9px;
}

.主指标切换 {
  display: flex;
  gap: 4px;
  padding: 3px;
  border-radius: 8px;
  background: rgba(1, 19, 34, 0.58);
}

.主指标切换 button {
  height: 25px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: #7398b2;
  font-size: 9px;
  transition: 0.18s ease;
}

.主指标切换 button:hover {
  color: #c8eaff;
}

.主指标切换 button.active {
  border-color: rgba(81, 195, 255, 0.48);
  background: linear-gradient(135deg, #097fff, #0669d8);
  color: #fff;
  box-shadow: 0 5px 12px rgba(0, 116, 248, 0.24);
}

.阶段条 {
  display: flex;
  height: 35px;
  align-items: center;
  gap: 2px;
  padding: 0 16px;
  border-bottom: 1px solid rgba(44, 109, 154, 0.15);
  background: rgba(3, 20, 35, 0.5);
}

.阶段标题 {
  margin-right: 8px;
  color: #6e8da4;
  font-size: 8px;
}

.阶段条 button {
  display: inline-flex;
  height: 24px;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: #688ca5;
  font-size: 8px;
}

.阶段条 button b {
  color: #347eae;
  font-size: 7px;
  font-weight: 500;
}

.阶段条 button:hover {
  color: #bcebff;
}

.阶段条 button.active {
  border-color: rgba(48, 155, 214, 0.42);
  background: rgba(0, 122, 255, 0.13);
  color: #9de6ff;
}

.阶段条 button.active b {
  color: #66d9ff;
}

.指标提示 {
  margin-left: auto;
  color: #52748c;
  font-size: 8px;
}

.驾驶舱主体 {
  display: grid;
  height: clamp(520px, calc(100vh - 343px), 648px);
  min-height: 520px;
  grid-template-columns: 220px minmax(0, 1fr) 252px;
  gap: 10px;
  padding: 10px;
}

.数据侧栏 {
  display: flex;
  overflow: hidden auto;
  min-width: 0;
  flex-direction: column;
  padding: 14px;
  border: 1px solid rgba(37, 121, 173, 0.34);
  border-radius: 11px;
  background: linear-gradient(180deg, rgba(9, 39, 65, 0.94), rgba(3, 22, 39, 0.96));
  scrollbar-color: rgba(56, 135, 185, 0.35) transparent;
  scrollbar-width: thin;
}

.侧栏眉题 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: #668aa2;
  font-size: 8px;
}

.侧栏眉题 em {
  padding: 2px 6px;
  border: 1px solid rgba(45, 145, 202, 0.3);
  border-radius: 999px;
  color: #68c9ea;
  font-size: 7px;
  font-style: normal;
}

.数据侧栏 h2 {
  margin: 13px 0 4px;
  color: #ddf5ff;
  font-size: 19px;
  font-weight: 600;
}

.侧栏说明 {
  margin: 0;
  color: #557990;
  font-size: 8px;
}

.范围指标 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-top: 16px;
}

.范围指标 div {
  padding: 10px;
  border: 1px solid rgba(38, 115, 163, 0.26);
  border-radius: 7px;
  background: rgba(1, 16, 29, 0.34);
}

.范围指标 span {
  display: block;
  color: #668ca4;
  font-size: 7px;
}

.范围指标 b {
  display: inline-block;
  margin-top: 5px;
  color: #e9faff;
  font-size: 17px;
  font-weight: 550;
}

.范围指标 small {
  margin-left: 2px;
  color: #5e8198;
  font-size: 7px;
}

.判断框 {
  margin-top: 15px;
  padding: 12px;
  border-left: 2px solid #1aafff;
  background: linear-gradient(90deg, rgba(0, 122, 255, 0.12), transparent);
}

.判断框 span {
  color: #68c9ea;
  font-size: 8px;
}

.判断框 p {
  margin: 7px 0 0;
  color: #789bb2;
  font-size: 9px;
  line-height: 1.75;
}

.六段列表 {
  margin-top: auto;
  padding-top: 20px;
}

.六段标题 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  color: #688da4;
  font-size: 8px;
}

.六段标题 em {
  color: #507188;
  font-style: normal;
}

.六段行 {
  display: grid;
  height: 24px;
  grid-template-columns: 62px 27px minmax(0, 1fr);
  align-items: center;
  gap: 5px;
  color: #6e91a8;
  font-size: 8px;
}

.六段行 b {
  color: #c8e9fb;
  font-size: 9px;
  font-weight: 500;
  text-align: right;
}

.六段行 i {
  height: 3px;
  overflow: hidden;
  border-radius: 999px;
  background: rgba(31, 84, 119, 0.6);
}

.六段行 i em {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #006cff, #30c1ff);
  box-shadow: 0 0 8px rgba(48, 193, 255, 0.45);
}

.地图区 {
  position: relative;
  min-width: 0;
  overflow: hidden;
  border: 1px solid rgba(32, 105, 154, 0.42);
  border-radius: 12px;
  background: #041426;
}

.地图区 :deep(.金属地图容器) {
  height: 100%;
  min-height: 0;
}

.地图提示 {
  position: absolute;
  top: 13px;
  left: 14px;
  z-index: 11;
  padding: 7px 10px;
  border: 1px solid rgba(48, 140, 195, 0.34);
  border-radius: 6px;
  background: rgba(3, 23, 40, 0.78);
  color: #7097af;
  font-size: 8px;
  pointer-events: none;
  backdrop-filter: blur(8px);
}

.地图提示 span {
  margin-right: 6px;
  color: #64d8ff;
}

.排行侧栏 {
  gap: 3px;
}

.排行行 {
  display: grid;
  min-height: 42px;
  grid-template-columns: 24px minmax(0, 1fr);
  align-items: center;
  gap: 7px;
  padding: 5px 7px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  text-align: left;
  transition: 0.18s ease;
}

.排行行:hover,
.排行行.active {
  border-color: rgba(49, 157, 219, 0.32);
  background: rgba(0, 122, 255, 0.08);
}

.排行行 > b {
  color: #5088aa;
  font-size: 8px;
  font-weight: 500;
  text-align: center;
}

.排行行 > span {
  min-width: 0;
}

.排行名称 {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.排行名称 strong {
  color: #aacde2;
  font-size: 9px;
  font-weight: 500;
}

.排行名称 em {
  color: #65d7ff;
  font-size: 8px;
  font-style: normal;
}

.排行条 {
  display: block;
  height: 2px;
  margin-top: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: rgba(24, 75, 107, 0.8);
}

.排行条 i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #006cff, #2ac9ff);
}

.排行提示 {
  margin-top: 7px;
  padding: 10px;
  border: 1px solid rgba(38, 115, 163, 0.22);
  border-radius: 7px;
  background: rgba(1, 17, 30, 0.28);
}

.排行提示 span,
.重点省份 > span {
  color: #6990a8;
  font-size: 8px;
}

.排行提示 p {
  margin: 5px 0 0;
  color: #577b92;
  font-size: 8px;
  line-height: 1.7;
}

.重点省份 {
  margin-top: auto;
  padding-top: 15px;
}

.重点省份 strong {
  display: block;
  margin: 8px 0 2px;
  color: #e9f9ff;
  font-size: 23px;
  font-weight: 550;
}

.重点省份 b {
  color: #67d8ff;
  font-size: 12px;
  font-weight: 500;
}

.重点省份 p {
  margin: 7px 0 0;
  color: #5c8097;
  font-size: 8px;
  line-height: 1.6;
}

.页脚 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 3px 0;
  color: #9aaab8;
  font-size: 9px;
}

.弹窗遮罩 {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  padding: 32px;
  background: rgba(11, 24, 37, 0.36);
  backdrop-filter: blur(7px);
}

.省份弹窗 {
  width: min(1080px, 92vw);
  overflow: hidden;
  border: 1px solid rgba(21, 79, 120, 0.16);
  border-radius: 17px;
  background: #f8fbfe;
  box-shadow: 0 36px 90px rgba(15, 37, 57, 0.28);
}

.弹窗头 {
  display: flex;
  min-height: 116px;
  align-items: flex-start;
  justify-content: space-between;
  padding: 24px 26px 21px;
  background:
    radial-gradient(circle at 88% 20%, rgba(65, 196, 255, 0.2), transparent 30%),
    linear-gradient(135deg, #062e4c, #031b31);
  color: #fff;
}

.弹窗头 span {
  color: #7cc8e7;
  font-size: 9px;
}

.弹窗头 h2 {
  margin: 10px 0 7px;
  font-size: 27px;
  font-weight: 550;
  letter-spacing: -0.02em;
}

.弹窗头 p {
  margin: 0;
  color: #789eb5;
  font-size: 9px;
}

.弹窗头 button {
  width: 32px;
  height: 32px;
  border: 1px solid rgba(126, 211, 249, 0.3);
  border-radius: 50%;
  background: rgba(72, 158, 201, 0.12);
  color: #bdeeff;
  font-size: 18px;
  line-height: 1;
}

.弹窗头 button:hover {
  background: rgba(72, 158, 201, 0.26);
}

.弹窗指标 {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 8px;
  padding: 14px 26px;
  border-bottom: 1px solid #e7eef4;
}

.弹窗指标 article {
  min-height: 67px;
  padding: 11px 12px;
  border: 1px solid #e4edf4;
  border-radius: 8px;
  background: #fff;
}

.弹窗指标 span {
  display: block;
  color: #8da1b1;
  font-size: 8px;
}

.弹窗指标 b {
  display: inline-block;
  margin-top: 7px;
  color: #1d354b;
  font-size: 18px;
  font-weight: 600;
}

.弹窗指标 small {
  margin-left: 3px;
  color: #95a6b4;
  font-size: 8px;
}

.弹窗主体 {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 14px;
  padding: 16px 26px 20px;
}

.弹窗主体 section {
  padding: 15px;
  border: 1px solid #e4edf4;
  border-radius: 11px;
  background: #fff;
}

.弹窗节标题 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 13px;
}

.弹窗节标题 span {
  color: #486277;
  font-size: 10px;
  font-weight: 600;
}

.弹窗节标题 em {
  color: #9aaab8;
  font-size: 8px;
  font-style: normal;
}

.弹窗阶段行 {
  display: grid;
  min-height: 29px;
  grid-template-columns: 25px 54px minmax(0, 1fr) 40px;
  align-items: center;
  gap: 8px;
}

.弹窗阶段行 > em {
  color: #2296cd;
  font-size: 8px;
  font-style: normal;
}

.弹窗阶段行 > span {
  color: #6e8394;
  font-size: 9px;
}

.弹窗阶段行 > div {
  height: 4px;
  overflow: hidden;
  border-radius: 99px;
  background: #edf2f6;
}

.弹窗阶段行 > div i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #007aff, #27bfff);
}

.弹窗阶段行 > b {
  color: #486477;
  font-size: 8px;
  font-weight: 500;
  text-align: right;
}

.状态条 {
  display: flex;
  height: 9px;
  overflow: hidden;
  border-radius: 99px;
  background: #eef3f7;
}

.状态条 i {
  display: block;
  height: 100%;
}

.状态图例 {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin-top: 13px;
}

.状态图例 span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #8a9daa;
  font-size: 8px;
}

.状态图例 i {
  width: 6px;
  height: 6px;
  border-radius: 2px;
}

.状态图例 b {
  color: #4b677a;
  font-weight: 500;
}

.经营建议 {
  margin-top: 16px;
  padding: 12px;
  border-left: 2px solid #1aafff;
  background: #f5faff;
}

.经营建议 span {
  color: #2a83b8;
  font-size: 8px;
}

.经营建议 p {
  margin: 7px 0 0;
  color: #718696;
  font-size: 9px;
  line-height: 1.75;
}

.弹窗页脚 {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 26px 13px;
  color: #9caeba;
  font-size: 8px;
}

.弹窗页脚 b {
  color: #7d93a4;
  font-weight: 400;
}

.淡入-enter-active,
.淡入-leave-active {
  transition: opacity 0.18s ease;
}

.淡入-enter-from,
.淡入-leave-to {
  opacity: 0;
}

@media (max-width: 1480px) {
  .原型页 {
    padding-inline: 18px;
  }

  .顶部导航 span {
    padding-inline: 10px;
  }

  .驾驶舱主体 {
    grid-template-columns: 205px minmax(0, 1fr) 232px;
  }

  .核心指标 article {
    min-height: 88px;
    padding-inline: 13px;
  }

  .核心指标 strong {
    font-size: 23px;
  }
}

@media (max-height: 950px) {
  .顶栏 {
    height: 52px;
  }

  .页面抬头 {
    padding: 10px 2px 8px;
  }

  .面包屑 {
    margin-bottom: 5px;
  }

  .页面抬头 h1 {
    font-size: 25px;
  }

  .说明 {
    margin-top: 5px;
  }

  .核心指标 {
    margin-bottom: 10px;
  }

  .核心指标 article {
    min-height: 78px;
    padding: 10px 13px 8px;
  }

  .核心指标 strong {
    margin-top: 6px;
    font-size: 22px;
  }

  .核心指标 em {
    margin-top: 4px;
  }

  .驾驶舱主体 {
    height: clamp(460px, calc(100vh - 380px), 600px);
    min-height: 460px;
  }

  .范围指标 {
    margin-top: 12px;
  }

  .判断框 {
    margin-top: 10px;
    padding: 9px 10px;
  }

  .六段列表 {
    padding-top: 12px;
  }

  .六段行 {
    height: 22px;
  }

  .排行行 {
    min-height: 38px;
    padding-block: 3px;
  }

  .页脚 {
    padding-top: 8px;
  }
}
</style>
