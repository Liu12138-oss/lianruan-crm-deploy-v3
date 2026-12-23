<script setup lang="ts">
import type {
  BufferGeometry,
  CubicBezierCurve3,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";

import type { 城市经营总览, 省份经营总览 } from "../../api/business-client.js";
import type { 渠道网络节点, 渠道网络连线 } from "../situation-awareness/channel-network.js";

declare global {
  interface Window {
    __REGIONAL_MAP_READY__?: boolean;
  }
}

interface 地图属性 {
  name?: string;
  centroid?: [number, number];
  center?: [number, number];
}

interface 地图要素 {
  type: "Feature";
  properties: 地图属性;
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
}

interface 地图文件 {
  type: "FeatureCollection";
  features: 地图要素[];
}

interface 城市坐标 {
  省份: string;
  城市: string;
  经度: number;
  纬度: number;
}

interface 城市坐标文件 {
  城市列表: 城市坐标[];
}

interface 省份几何 {
  名称: string;
  多边形: number[][][][];
  中心: [number, number];
}

interface 省份视觉对象 {
  几何: 省份几何;
  厚度: number;
  抬升: number;
  网格: Mesh;
  顶面材质: MeshStandardMaterial;
  侧面材质: MeshStandardMaterial;
  边线材质: MeshBasicMaterial;
  边线: Mesh;
}

type 三维模块 = typeof import("three");

const 属性 = defineProps<{
  省份数据: 省份经营总览[];
  城市数据: 城市经营总览[];
  指标值: Record<string, number>;
  指标文本?: Record<string, string>;
  指标名称: string;
  选中省份?: string;
  无有效覆盖省份?: string[];
  聚焦省份?: string;
  网络节点?: 渠道网络节点[];
  网络连线?: 渠道网络连线[];
}>();

const 发出 = defineEmits<{
  选择: [省份名称: string];
}>();

const 地图容器 = ref<HTMLDivElement | null>(null);
const 标签层 = ref<HTMLDivElement | null>(null);
const 提示层 = ref<HTMLDivElement | null>(null);
const 状态 = ref<"加载中" | "就绪" | "失败">("加载中");
const 错误信息 = ref("");
const 提示标题 = ref("");
const 提示内容 = ref<Array<{ 文本: string; 值: string }>>([]);
const 提示位置 = ref({ left: 0, top: 0 });
const 显示提示 = ref(false);

const 标题按名称 = computed(() => new Map(属性.省份数据.map((项) => [项.名称, 项])));
const 无有效覆盖集合 = computed(() => new Set(属性.无有效覆盖省份 || []));
const 地图签名 = computed(() =>
  属性.省份数据
    .map((项) => 项.名称)
    .sort()
    .join("|"),
);
const 指标签名 = computed(() =>
  属性.省份数据.map((项) => `${项.名称}:${属性.指标值[项.名称] || 0}`).join("|"),
);
const 城市签名 = computed(() =>
  属性.城市数据.map((项) => `${项.省份}:${项.名称}:${项.渠道总数}`).join("|"),
);
const 网络签名 = computed(
  () =>
    (属性.网络节点 || []).map((项) => `${项.id}:${项.level}:${项.province}:${项.city}`).join("|") +
    "::" +
    (属性.网络连线 || []).map((项) => `${项.from}>${项.to}`).join("|"),
);
const 网络有渠道层级 = computed(() =>
  (属性.网络节点 || []).some((项) => 项.level === "primary" || 项.level === "secondary"),
);

let 三维: 三维模块 | null = null;
let 场景: Scene | null = null;
let 相机: PerspectiveCamera | null = null;
let 渲染器: WebGLRenderer | null = null;
let 地图组: Group | null = null;
let 标记组: Group | null = null;
let 网络组: Group | null = null;
let 射线: Raycaster | null = null;
let 指针 = { x: 0, y: 0 };
let 省份视觉 = new Map<string, 省份视觉对象>();
let 与省份相交的网格: Mesh[] = [];
let 与城市相交的网格: Mesh[] = [];
let 城市坐标索引 = new Map<string, [number, number]>();
let 经纬度投影: ((经度: number, 纬度: number) => [number, number]) | null = null;
let 地图宽度 = 1;
let 地图深度 = 1;
let 厚度 = 1.5;
let 已销毁 = false;
let 尺寸观察器: ResizeObserver | null = null;
let 地图缓存: Promise<地图文件> | null = null;
let 城市缓存: Promise<城市坐标文件> | null = null;
let 环境纹理: Texture | null = null;
let 提示计时器 = 0;
let 相机动画帧 = 0;
let 网络动画帧 = 0;
let 网络动画项: Array<{
  curve: CubicBezierCurve3;
  mesh: Mesh;
  offset: number;
  speed: number;
}> = [];
let 相机目标 = { x: 0, y: 0.55, z: 3.2 };

const 数据色阶 = ["#123a58", "#10547b", "#0c74a4", "#0791c8", "#28b8e7"];
const 无数据色 = "#19384e";
const 分级图例 = computed(() => [
  ...(无有效覆盖集合.value.size ? [{ 标签: "无有效覆盖", 颜色: "#b75e2a" }] : []),
  { 标签: "无数据", 颜色: 无数据色 },
  ...数据色阶.map((颜色, 索引) => ({
    标签: ["低", "较低", "中", "较高", "高"][索引] || "高",
    颜色,
  })),
]);

function 读取地图文件(): Promise<地图文件> {
  if (!地图缓存) {
    地图缓存 = fetch("/maps/china-provinces.json", { credentials: "same-origin" }).then(
      async (响应) => {
        if (!响应.ok) throw new Error("省级地图资源加载失败。");
        return (await 响应.json()) as 地图文件;
      },
    );
  }
  return 地图缓存;
}

function 读取城市坐标文件(): Promise<城市坐标文件> {
  if (!城市缓存) {
    城市缓存 = fetch("/maps/china-city-centers.json", { credentials: "same-origin" })
      .then(async (响应) => {
        if (!响应.ok) return { 城市列表: [] };
        return (await 响应.json()) as 城市坐标文件;
      })
      .catch(() => ({ 城市列表: [] }));
  }
  return 城市缓存;
}

function 提取多边形(要素: 地图要素): number[][][][] {
  if (要素.geometry.type === "Polygon") {
    return [要素.geometry.coordinates as number[][][]];
  }
  return 要素.geometry.coordinates as number[][][][];
}

function 遍历坐标(多边形: number[][][][], 回调: (经度: number, 纬度: number) => void): void {
  for (const 面 of 多边形) {
    for (const 环 of 面) {
      for (const 点 of 环) {
        if (Number.isFinite(点[0]) && Number.isFinite(点[1])) 回调(点[0]!, 点[1]!);
      }
    }
  }
}

function 计算多边形面积(多边形: number[][][]): number {
  const 外环 = 多边形[0];
  if (!外环 || 外环.length < 3) return 0;
  let 面积 = 0;
  for (let 索引 = 0; 索引 < 外环.length - 1; 索引 += 1) {
    const 当前 = 外环[索引]!;
    const 下一个 = 外环[索引 + 1]!;
    面积 += 当前[0]! * 下一个[1]! - 下一个[0]! * 当前[1]!;
  }
  return Math.abs(面积) / 2;
}

/** 保留每省主轮廓和有实际面积的附属岛，避免南海远岛把全国地图的取景范围拉长。 */
function 精选省份多边形(多边形: number[][][][]): number[][][][] {
  if (!多边形.length) return [];
  const 按面积排序 = 多边形
    .map((面) => ({ 面, 面积: 计算多边形面积(面) }))
    .sort((左, 右) => 右.面积 - 左.面积);
  const 主轮廓 = 按面积排序[0];
  if (!主轮廓) return [];
  return [
    主轮廓.面,
    ...按面积排序
      .slice(1)
      .filter((项) => 项.面积 >= 0.2)
      .map((项) => 项.面),
  ];
}

function 创建几何数据(要素列表: 地图要素[]): 省份几何[] {
  const 要素与多边形 = 要素列表.map((要素) => ({
    要素,
    多边形: 精选省份多边形(提取多边形(要素)),
  }));
  const 经度列表: number[] = [];
  const 纬度列表: number[] = [];
  for (const { 多边形 } of 要素与多边形) {
    遍历坐标(多边形, (经度, 纬度) => {
      经度列表.push(经度);
      纬度列表.push(纬度);
    });
  }
  if (!经度列表.length || !纬度列表.length) return [];
  const 最小经度 = Math.min(...经度列表);
  const 最大经度 = Math.max(...经度列表);
  const 最小纬度 = Math.min(...纬度列表);
  const 最大纬度 = Math.max(...纬度列表);
  const 中心经度 = (最小经度 + 最大经度) / 2;
  const 中心纬度 = (最小纬度 + 最大纬度) / 2;
  const 纬度弧度 = (中心纬度 * Math.PI) / 180;
  const 横向跨度 = Math.max(0.01, (最大经度 - 最小经度) * Math.cos(纬度弧度));
  const 纵向跨度 = Math.max(0.01, 最大纬度 - 最小纬度);
  const 世界尺寸 = 46;
  const 缩放 = 世界尺寸 / Math.max(横向跨度, 纵向跨度);
  地图宽度 = 横向跨度 * 缩放;
  地图深度 = 纵向跨度 * 缩放;
  const 投影 = (经度: number, 纬度: number): [number, number] => [
    (经度 - 中心经度) * Math.cos(纬度弧度) * 缩放,
    -(纬度 - 中心纬度) * 缩放,
  ];
  经纬度投影 = 投影;
  return 要素与多边形
    .map<省份几何 | null>(({ 要素, 多边形: 原始多边形 }) => {
      const 名称 = 要素.properties.name || "";
      const 投影多边形 = 原始多边形.map((面) =>
        面.map((环) => 环.map((点) => 投影(点[0]!, 点[1]!))),
      );
      const 多边形 = 投影多边形.length ? 投影多边形 : [];
      if (!多边形.length) return null;
      const 中心经纬 = 要素.properties.centroid || 要素.properties.center;
      const 中心 = 中心经纬 ? 投影(中心经纬[0], 中心经纬[1]) : 计算最大环中心(多边形);
      return { 名称, 多边形, 中心 };
    })
    .filter((项): 项 is 省份几何 => Boolean(项?.名称 && 项.多边形.length));
}

function 计算省份厚度(多边形: number[][][][]): number {
  const 横坐标: number[] = [];
  const 纵坐标: number[] = [];
  for (const 面 of 多边形) {
    for (const 点 of 面[0] || []) {
      横坐标.push(点[0]!);
      纵坐标.push(点[1]!);
    }
  }
  if (!横坐标.length) return Math.min(厚度, 0.18);
  const 横向跨度 = Math.max(...横坐标) - Math.min(...横坐标);
  const 纵向跨度 = Math.max(...纵坐标) - Math.min(...纵坐标);
  const 包围面积 = Math.max(0.01, 横向跨度 * 纵向跨度);
  return Math.max(0.1, Math.min(厚度, Math.sqrt(包围面积) * 0.24));
}

function 计算最大环中心(多边形: number[][][][]): [number, number] {
  let 最大环: number[][] = [];
  for (const 面 of 多边形) {
    for (const 环 of 面) {
      if (环.length > 最大环.length) 最大环 = 环;
    }
  }
  if (!最大环.length) return [0, 0];
  const 横坐标 = 最大环.reduce((合计, 点) => 合计 + 点[0]!, 0) / 最大环.length;
  const 纵坐标 = 最大环.reduce((合计, 点) => 合计 + 点[1]!, 0) / 最大环.length;
  return [横坐标, 纵坐标];
}

/** 用有实际宽度的三角面描边，避免 WebGL 细线在高分屏上被压缩到不可见。 */
function 创建边线几何(多边形: number[][][][], 高度: number, 半宽: number): BufferGeometry | null {
  if (!三维) return null;
  const 顶点列表: number[] = [];
  const 索引列表: number[] = [];
  const 追加线段 = (起点: number[], 终点: number[]): void => {
    const 横向 = 终点[0]! - 起点[0]!;
    const 纵向 = 终点[1]! - 起点[1]!;
    const 长度 = Math.hypot(横向, 纵向);
    if (长度 < 0.0001) return;
    const 单位横向 = 横向 / 长度;
    const 单位纵向 = 纵向 / 长度;
    const 法向横向 = -单位纵向 * 半宽;
    const 法向纵向 = 单位横向 * 半宽;
    const 延伸 = 半宽 * 1.15;
    const 起点横向 = 起点[0]! - 单位横向 * 延伸;
    const 起点纵向 = 起点[1]! - 单位纵向 * 延伸;
    const 终点横向 = 终点[0]! + 单位横向 * 延伸;
    const 终点纵向 = 终点[1]! + 单位纵向 * 延伸;
    const 起点索引 = 顶点列表.length / 3;
    顶点列表.push(
      起点横向 + 法向横向,
      高度,
      起点纵向 + 法向纵向,
      终点横向 + 法向横向,
      高度,
      终点纵向 + 法向纵向,
      终点横向 - 法向横向,
      高度,
      终点纵向 - 法向纵向,
      起点横向 - 法向横向,
      高度,
      起点纵向 - 法向纵向,
    );
    索引列表.push(起点索引, 起点索引 + 1, 起点索引 + 2, 起点索引, 起点索引 + 2, 起点索引 + 3);
  };

  for (const 面 of 多边形) {
    for (const 环 of 面) {
      if (环.length < 2) continue;
      for (let 索引 = 0; 索引 < 环.length; 索引 += 1) {
        追加线段(环[索引]!, 环[(索引 + 1) % 环.length]!);
      }
    }
  }
  if (!顶点列表.length) return null;
  const 几何 = new 三维.BufferGeometry();
  几何.setAttribute("position", new 三维.Float32BufferAttribute(顶点列表, 3));
  几何.setIndex(索引列表);
  几何.computeBoundingSphere();
  return 几何;
}

/** 按有效省份的位次分成五档，避免单个高值把其余省份都压到同一浅色。 */
function 计算数值档位(值: number, 正数列表: number[]): number {
  if (值 <= 0 || !正数列表.length) return -1;
  if (正数列表.length === 1) return 2;
  const 首个序号 = 正数列表.findIndex((项) => 项 >= 值);
  const 有效序号 = 首个序号 < 0 ? 正数列表.length - 1 : 首个序号;
  const 比例 = 有效序号 / (正数列表.length - 1);
  return Math.min(数据色阶.length - 1, Math.floor(比例 * 数据色阶.length));
}

function 创建省份网格(项: 省份几何): 省份视觉对象 | null {
  if (!三维) return null;
  const 省份厚度 = 计算省份厚度(项.多边形);
  const 形状列表 = 项.多边形
    .map((面) => {
      const 外环 = 面[0];
      if (!外环?.length) return null;
      const 形状 = new 三维!.Shape();
      形状.moveTo(外环[0]![0]!, -外环[0]![1]!);
      for (const 点 of 外环.slice(1)) 形状.lineTo(点[0]!, -点[1]!);
      形状.closePath();
      for (const 洞 of 面.slice(1)) {
        const 路径 = new 三维!.Path();
        路径.moveTo(洞[0]![0]!, -洞[0]![1]!);
        for (const 点 of 洞.slice(1)) 路径.lineTo(点[0]!, -点[1]!);
        路径.closePath();
        形状.holes.push(路径);
      }
      return 形状;
    })
    .filter((项): 项 is import("three").Shape => Boolean(项));
  if (!形状列表.length) return null;
  const 几何 = new 三维.ExtrudeGeometry(形状列表, {
    depth: 省份厚度,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.045,
    bevelSegments: 2,
    steps: 1,
    curveSegments: 1,
  });
  几何.rotateX(-Math.PI / 2);
  几何.computeVertexNormals();
  const 顶面材质 = new 三维.MeshStandardMaterial({
    color: "#0b73a8",
    metalness: 0.64,
    roughness: 0.34,
    envMapIntensity: 0.72,
  });
  const 侧面材质 = new 三维.MeshStandardMaterial({
    color: "#082a45",
    metalness: 0.82,
    roughness: 0.22,
    envMapIntensity: 0.72,
  });
  const 网格 = new 三维.Mesh(几何, [顶面材质, 侧面材质]);
  网格.userData.省份 = 项.名称;
  网格.renderOrder = 3;
  地图组?.add(网格);

  const 边线材质 = new 三维.MeshBasicMaterial({
    color: "#5bd5ff",
    transparent: true,
    opacity: 0.94,
    side: 三维.DoubleSide,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const 边线几何 = 创建边线几何(项.多边形, 省份厚度 + 0.055, 0.075);
  const 边线 = new 三维.Mesh(边线几何 ?? new 三维.BufferGeometry(), 边线材质);
  边线.renderOrder = 5;
  地图组?.add(边线);
  return { 几何: 项, 厚度: 省份厚度, 抬升: 0, 网格, 顶面材质, 侧面材质, 边线材质, 边线 };
}

function 创建背景底板(): void {
  if (!三维 || !场景) return;
  const 画布 = document.createElement("canvas");
  画布.width = 768;
  画布.height = 768;
  const 上下文 = 画布.getContext("2d");
  if (!上下文) return;
  const 渐变 = 上下文.createRadialGradient(384, 384, 20, 384, 384, 384);
  渐变.addColorStop(0, "rgba(11, 67, 112, 0.86)");
  渐变.addColorStop(0.52, "rgba(5, 34, 61, 0.62)");
  渐变.addColorStop(1, "rgba(2, 14, 27, 0)");
  上下文.fillStyle = 渐变;
  上下文.fillRect(0, 0, 768, 768);
  上下文.strokeStyle = "rgba(41, 139, 207, 0.14)";
  上下文.lineWidth = 1;
  for (let 位置 = 48; 位置 < 768; 位置 += 48) {
    上下文.beginPath();
    上下文.moveTo(位置, 0);
    上下文.lineTo(位置, 768);
    上下文.stroke();
    上下文.beginPath();
    上下文.moveTo(0, 位置);
    上下文.lineTo(768, 位置);
    上下文.stroke();
  }
  const 纹理 = new 三维.CanvasTexture(画布);
  纹理.colorSpace = 三维.SRGBColorSpace;
  const 底板 = new 三维.Mesh(
    new 三维.PlaneGeometry(108, 84),
    new 三维.MeshBasicMaterial({
      map: 纹理,
      transparent: true,
      depthWrite: false,
      side: 三维.DoubleSide,
      toneMapped: false,
    }),
  );
  底板.rotation.x = -Math.PI / 2;
  底板.position.y = -0.3;
  底板.renderOrder = 0;
  场景.add(底板);

  for (const [半径, 透明度] of [
    [21, 0.18],
    [29, 0.13],
    [38, 0.09],
    [48, 0.05],
  ] as const) {
    const 光环 = new 三维.Mesh(
      new 三维.RingGeometry(半径 - 0.035, 半径 + 0.035, 160),
      new 三维.MeshBasicMaterial({
        color: "#168fd0",
        transparent: true,
        opacity: 透明度,
        side: 三维.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    光环.rotation.x = -Math.PI / 2;
    光环.position.y = -0.22;
    光环.renderOrder = 1;
    场景.add(光环);
  }
}

function 重置提示(): void {
  显示提示.value = false;
  提示标题.value = "";
  提示内容.value = [];
}

function 更新材质(): void {
  if (!三维) return;
  const 数值列表 = 属性.省份数据.map((项) => 属性.指标值[项.名称] || 0);
  const 正数列表 = 数值列表.filter((值) => 值 > 0).sort((左, 右) => 左 - 右);
  const 最大值 = Math.max(1, ...正数列表);
  const 抬升上限 = 属性.省份数据.length <= 3 ? 0.38 : 0.34;
  for (const [名称, 视觉] of 省份视觉) {
    const 值 = 属性.指标值[名称] || 0;
    const 档位 = 计算数值档位(值, 正数列表);
    const 无有效覆盖 = 值 <= 0 && 无有效覆盖集合.value.has(名称);
    const 颜色 = new 三维.Color(无有效覆盖 ? "#b75e2a" : 档位 < 0 ? 无数据色 : 数据色阶[档位]);
    const 选中 = 名称 === 属性.选中省份;
    const 抬升 = (值 > 0 ? Math.sqrt(值 / 最大值) * 抬升上限 : 0) + (选中 ? 0.28 : 0);
    视觉.抬升 = 抬升;
    视觉.网格.position.y = 抬升;
    视觉.边线.position.y = 抬升;
    视觉.顶面材质.color.copy(颜色);
    视觉.顶面材质.metalness = 选中 ? 0.52 : 0.64;
    视觉.顶面材质.roughness = 选中 ? 0.23 : 0.34;
    视觉.顶面材质.emissive.copy(颜色).multiplyScalar(选中 ? 0.34 : 0.09);
    视觉.顶面材质.emissiveIntensity = 选中 ? 1.04 : 0.52;
    视觉.侧面材质.color.copy(颜色).multiplyScalar(选中 ? 0.5 : 0.32);
    视觉.侧面材质.metalness = 选中 ? 0.66 : 0.82;
    视觉.边线材质.color.set(
      选中 ? "#e8fbff" : 无有效覆盖 ? "#f2a15f" : 值 > 0 ? "#5bd5ff" : "#34627d",
    );
    视觉.边线材质.opacity = 选中 ? 1 : 值 > 0 ? 0.94 : 0.66;
  }
}

function 创建标记(): void {
  if (!三维 || !场景 || !地图组) return;
  if (标记组) {
    地图组.remove(标记组);
    释放对象(标记组);
  }
  标记组 = new 三维.Group();
  与城市相交的网格 = [];
  const 排序 = [...属性.省份数据]
    .filter((项) => (属性.指标值[项.名称] || 0) > 0)
    .sort((左, 右) => (属性.指标值[右.名称] || 0) - (属性.指标值[左.名称] || 0));
  const 显示集合 = new Set(排序.slice(0, 8).map((项) => 项.名称));
  if (属性.选中省份) 显示集合.add(属性.选中省份);
  const 最大值 = Math.max(1, ...排序.map((项) => 属性.指标值[项.名称] || 0));
  for (const 名称 of 显示集合) {
    const 视觉 = 省份视觉.get(名称);
    if (!视觉) continue;
    const 值 = 属性.指标值[名称] || 0;
    const 高度 = 0.7 + Math.sqrt(Math.max(0, 值) / 最大值) * 2.1;
    const 颜色 = 名称 === 属性.选中省份 ? "#bff5ff" : "#54d8ff";
    const 柱体 = new 三维.Mesh(
      new 三维.CylinderGeometry(0.055, 0.16, 高度, 12, 1, true),
      new 三维.MeshBasicMaterial({
        color: 颜色,
        transparent: true,
        opacity: 0.86,
        blending: 三维.AdditiveBlending,
        depthWrite: false,
        side: 三维.DoubleSide,
        toneMapped: false,
      }),
    );
    柱体.position.set(视觉.几何.中心[0], 视觉.厚度 + 视觉.抬升 + 高度 / 2, 视觉.几何.中心[1]);
    标记组.add(柱体);
    const 光点 = new 三维.Mesh(
      new 三维.SphereGeometry(名称 === 属性.选中省份 ? 0.22 : 0.15, 12, 8),
      new 三维.MeshBasicMaterial({ color: "#e9fbff", toneMapped: false }),
    );
    光点.position.set(视觉.几何.中心[0], 视觉.厚度 + 视觉.抬升 + 高度 + 0.05, 视觉.几何.中心[1]);
    标记组.add(光点);
  }

  if (经纬度投影) {
    for (const 城市 of 属性.城市数据) {
      const 视觉 = 省份视觉.get(城市.省份);
      const 经纬度 = 城市坐标索引.get(`${城市.省份}|${城市.名称}`);
      if (!视觉 || !经纬度) continue;
      const [横坐标, 纵坐标] = 经纬度投影(经纬度[0], 经纬度[1]);
      const 底部高度 = 视觉.厚度 + 视觉.抬升 + 0.02;
      const 强度 = Math.min(1, Math.log2(1 + 城市.渠道总数) / 4);
      const 柱高 = 0.22 + 强度 * 0.62;
      const 柱体 = new 三维.Mesh(
        new 三维.CylinderGeometry(0.018, 0.05, 柱高, 8, 1, true),
        new 三维.MeshBasicMaterial({
          color: "#bff7ff",
          transparent: true,
          opacity: 0.72 + 强度 * 0.22,
          blending: 三维.AdditiveBlending,
          depthWrite: false,
          side: 三维.DoubleSide,
          toneMapped: false,
        }),
      );
      柱体.position.set(横坐标, 底部高度 + 柱高 / 2, 纵坐标);
      柱体.renderOrder = 7;
      标记组.add(柱体);

      const 光环 = new 三维.Mesh(
        new 三维.RingGeometry(0.09 + 强度 * 0.035, 0.13 + 强度 * 0.04, 20),
        new 三维.MeshBasicMaterial({
          color: "#4cd8ff",
          transparent: true,
          opacity: 0.7,
          side: 三维.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      光环.rotation.x = -Math.PI / 2;
      光环.position.set(横坐标, 底部高度 + 0.015, 纵坐标);
      光环.renderOrder = 6;
      标记组.add(光环);

      const 光点 = new 三维.Mesh(
        new 三维.SphereGeometry(0.07 + 强度 * 0.035, 10, 8),
        new 三维.MeshBasicMaterial({ color: "#f2feff", toneMapped: false }),
      );
      光点.position.set(横坐标, 底部高度 + 柱高 + 0.03, 纵坐标);
      光点.userData.城市 = 城市;
      光点.renderOrder = 8;
      标记组.add(光点);
      与城市相交的网格.push(光点);

      const 命中体 = new 三维.Mesh(
        new 三维.SphereGeometry(0.3, 8, 6),
        new 三维.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      命中体.position.copy(光点.position);
      命中体.userData.城市 = 城市;
      标记组.add(命中体);
      与城市相交的网格.push(命中体);
    }
  }
  地图组.add(标记组);
}

function 城市经纬度(省份: string, 城市: string): [number, number] | null {
  if (!省份 || !城市) return null;
  return (
    城市坐标索引.get(`${省份}|${城市}`) ||
    城市坐标索引.get(`${省份}|${城市.replace(/(?:市|地区|盟|自治州|特别行政区)$/u, "")}`) ||
    null
  );
}

function 网络节点位置(节点: 渠道网络节点): [number, number, number] | null {
  if (!经纬度投影) return null;
  if (节点.level === "province") {
    const 视觉 = 省份视觉.get(节点.province || 节点.name);
    return 视觉 ? [视觉.几何.中心[0], 视觉.厚度 + 视觉.抬升 + 0.55, 视觉.几何.中心[1]] : null;
  }
  const 省份 = 节点.province;
  const 视觉 = 省份视觉.get(省份);
  const 经纬度 = 城市经纬度(省份, 节点.city);
  if (经纬度) {
    const [横坐标, 纵坐标] = 经纬度投影(经纬度[0], 经纬度[1]);
    return [横坐标, (视觉?.厚度 || 0) + (视觉?.抬升 || 0) + 0.46, 纵坐标];
  }
  return 视觉 ? [视觉.几何.中心[0], 视觉.厚度 + 视觉.抬升 + 0.42, 视觉.几何.中心[1]] : null;
}

function 创建渠道网络(): void {
  if (!三维 || !地图组) return;
  停止网络动画();
  if (网络组) {
    地图组.remove(网络组);
    释放对象(网络组);
    网络组 = null;
  }
  网络动画项 = [];
  const 节点列表 = 属性.网络节点 || [];
  const 连线列表 = 属性.网络连线 || [];
  if (!节点列表.length || !连线列表.length) return;
  const 坐标索引 = new Map<string, [number, number, number]>();
  for (const 节点 of 节点列表) {
    const 坐标 = 网络节点位置(节点);
    if (坐标) 坐标索引.set(节点.id, 坐标);
  }
  网络组 = new 三维.Group();
  for (const 连线 of 连线列表) {
    const 起点 = 坐标索引.get(连线.from);
    const 终点 = 坐标索引.get(连线.to);
    if (!起点 || !终点) continue;
    const 开始 = new 三维.Vector3(...起点);
    const 结束 = new 三维.Vector3(...终点);
    const 距离 = 开始.distanceTo(结束);
    if (距离 < 0.05) continue;
    const 中点 = 开始.clone().add(结束).multiplyScalar(0.5);
    中点.y += Math.min(7, Math.max(1.05, 距离 * 0.26));
    const 控制点A = 开始.clone().lerp(中点, 0.58);
    const 控制点B = 结束.clone().lerp(中点, 0.58);
    控制点A.y += Math.min(2.4, 距离 * 0.06);
    控制点B.y += Math.min(2.4, 距离 * 0.06);
    const 曲线 = new 三维.CubicBezierCurve3(开始, 控制点A, 控制点B, 结束);
    const 颜色 =
      连线.type === "headquarters-province"
        ? "#2f9dff"
        : 连线.type === "headquarters-primary"
          ? "#59dcff"
          : "#f2b45f";
    const 管道半径 =
      连线.type === "headquarters-province"
        ? 0.018
        : 连线.type === "headquarters-primary"
          ? 0.014
          : 0.012;
    const 透明度 =
      连线.type === "headquarters-province"
        ? 0.5
        : 连线.type === "headquarters-primary"
          ? 0.72
          : 0.8;
    const 管道段数 = Math.max(18, Math.min(56, Math.round(距离 * 4)));
    const 管道 = new 三维.Mesh(
      new 三维.TubeGeometry(曲线, 管道段数, 管道半径, 4, false),
      new 三维.MeshBasicMaterial({
        color: 颜色,
        transparent: true,
        opacity: 透明度,
        blending: 三维.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    管道.renderOrder = 6;
    网络组.add(管道);
    const 光晕 = new 三维.Mesh(
      new 三维.TubeGeometry(曲线, 管道段数, 管道半径 * 2.8, 4, false),
      new 三维.MeshBasicMaterial({
        color: 颜色,
        transparent: true,
        opacity: 0.1,
        blending: 三维.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    光晕.renderOrder = 5;
    网络组.add(光晕);
    for (const 偏移 of [0, 0.5]) {
      const 粒子 = new 三维.Mesh(
        new 三维.SphereGeometry(
          连线.type === "primary-secondary"
            ? 0.06
            : 连线.type === "headquarters-primary"
              ? 0.075
              : 0.085,
          8,
          6,
        ),
        new 三维.MeshBasicMaterial({
          color: "#f3ffff",
          transparent: true,
          opacity: 0.98,
          blending: 三维.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      粒子.renderOrder = 9;
      粒子.position.copy(曲线.getPoint(偏移));
      网络组.add(粒子);
      网络动画项.push({
        curve: 曲线,
        mesh: 粒子,
        offset: (Math.random() + 偏移) % 1,
        speed: 1 / (6500 + Math.random() * 4200),
      });
    }
  }
  for (const 节点 of 节点列表) {
    if (!["headquarters", "province", "primary", "secondary"].includes(节点.level)) continue;
    const 坐标 = 坐标索引.get(节点.id);
    if (!坐标) continue;
    const 半径 =
      节点.level === "headquarters"
        ? 0.19
        : 节点.level === "province"
          ? 0.065
          : 节点.level === "primary"
            ? 0.1
            : 0.065;
    const 颜色 =
      节点.level === "headquarters"
        ? "#fff0b8"
        : 节点.level === "province"
          ? "#59dcff"
          : 节点.level === "primary"
            ? "#74e7ff"
            : "#f7c46d";
    const 光点 = new 三维.Mesh(
      new 三维.SphereGeometry(半径, 12, 8),
      new 三维.MeshBasicMaterial({
        color: 颜色,
        transparent: true,
        opacity: 0.95,
        blending: 三维.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    光点.position.set(...坐标);
    光点.renderOrder = 8;
    网络组.add(光点);
  }
  if (!网络动画项.length && !网络组.children.length) {
    地图组.remove(网络组);
    释放对象(网络组);
    网络组 = null;
    return;
  }
  地图组.add(网络组);
  启动网络动画();
}

function 启动网络动画(): void {
  cancelAnimationFrame(网络动画帧);
  if (
    !渲染器 ||
    !场景 ||
    !相机 ||
    !网络动画项.length ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }
  const 步进 = (时间: number) => {
    if (!渲染器 || !场景 || !相机) return;
    for (const 项 of 网络动画项) {
      项.mesh.position.copy(项.curve.getPoint((时间 * 项.speed + 项.offset) % 1));
    }
    渲染器.render(场景, 相机);
    网络动画帧 = requestAnimationFrame(步进);
  };
  网络动画帧 = requestAnimationFrame(步进);
}

function 停止网络动画(): void {
  cancelAnimationFrame(网络动画帧);
  网络动画帧 = 0;
}

function 更新标签(): void {
  if (!标签层.value || !相机 || !三维) return;
  const 宽度 = 地图容器.value?.clientWidth || 1;
  const 高度 = 地图容器.value?.clientHeight || 1;
  const 排序 = [...属性.省份数据]
    .filter((项) => (属性.指标值[项.名称] || 0) > 0)
    .sort((左, 右) => (属性.指标值[右.名称] || 0) - (属性.指标值[左.名称] || 0));
  const 显示集合 = new Set(排序.slice(0, 8).map((项) => 项.名称));
  if (属性.选中省份) 显示集合.add(属性.选中省份);
  标签层.value.replaceChildren();
  const 已占区域: Array<{ 左: number; 上: number; 右: number; 下: number }> = [];
  for (const 名称 of 显示集合) {
    const 视觉 = 省份视觉.get(名称);
    const 省份 = 标题按名称.value.get(名称);
    if (!视觉 || !省份) continue;
    const 点 = new 三维.Vector3(视觉.几何.中心[0], 视觉.厚度 + 视觉.抬升 + 0.35, 视觉.几何.中心[1]);
    点.project(相机);
    if (点.z < -1 || 点.z > 1) continue;
    const 标签文本 = 属性.指标文本?.[名称] || 格式化指标(属性.指标值[名称] || 0);
    const 标签宽度 = Math.max(48, 省份.简称.length * 11 + 标签文本.length * 7 + 20);
    const 锚点横坐标 = Math.max(
      标签宽度 / 2 + 5,
      Math.min(宽度 - 标签宽度 / 2 - 5, ((点.x + 1) / 2) * 宽度),
    );
    const 锚点纵坐标 = ((-点.y + 1) / 2) * 高度;
    const 候选偏移 = [
      [0, 0],
      [0, -30],
      [0, 30],
      [-45, -12],
      [45, -12],
      [0, -58],
      [-42, 30],
      [42, 30],
    ];
    let 可放置位置: { 左: number; 上: number } | null = null;
    for (const [横向偏移, 纵向偏移] of 候选偏移) {
      const 左 = Math.max(4, Math.min(宽度 - 标签宽度 - 4, 锚点横坐标 - 标签宽度 / 2 + 横向偏移!));
      const 上 = Math.max(4, Math.min(高度 - 28, 锚点纵坐标 - 8 + 纵向偏移!));
      const 右 = 左 + 标签宽度;
      const 下 = 上 + 25;
      const 冲突 = 已占区域.some(
        (区域) => 左 < 区域.右 + 3 && 右 > 区域.左 - 3 && 上 < 区域.下 + 3 && 下 > 区域.上 - 3,
      );
      if (!冲突) {
        可放置位置 = { 左, 上 };
        已占区域.push({ 左, 上, 右, 下 });
        break;
      }
    }
    if (!可放置位置) continue;
    const 标签 = document.createElement("button");
    标签.type = "button";
    标签.className = `金属地图标签${名称 === 属性.选中省份 ? " is-selected" : ""}`;
    const 省份名称 = document.createElement("span");
    省份名称.textContent = 省份.简称;
    const 指标文本 = document.createElement("b");
    指标文本.textContent = 标签文本;
    标签.append(省份名称, 指标文本);
    标签.style.left = `${可放置位置.左 + 标签宽度 / 2}px`;
    标签.style.top = `${可放置位置.上 + 25}px`;
    标签.addEventListener("click", () => 发出("选择", 名称));
    标签层.value.appendChild(标签);
  }
  const 总部 = (属性.网络节点 || []).find((项) => 项.level === "headquarters");
  if (总部 && 经纬度投影) {
    const 经纬度 = 城市经纬度(总部.province, 总部.city);
    if (经纬度) {
      const [横坐标, 纵坐标] = 经纬度投影(经纬度[0], 经纬度[1]);
      const 点 = new 三维.Vector3(横坐标, 1.15, 纵坐标);
      点.project(相机);
      if (点.z >= -1 && 点.z <= 1) {
        const 标签 = document.createElement("span");
        标签.className = "金属地图总部标签";
        标签.textContent = 总部.name;
        标签.style.left = `${((点.x + 1) / 2) * 宽度}px`;
        标签.style.top = `${((-点.y + 1) / 2) * 高度}px`;
        标签层.value.appendChild(标签);
      }
    }
  }
}

function 格式化指标(值: number): string {
  if (["有效商机金额", "商机金额", "年度订单金额", "确认订单金额"].includes(属性.指标名称)) {
    if (Math.abs(值) >= 100000000) return `${(值 / 100000000).toFixed(1)}亿`;
    if (Math.abs(值) >= 10000) return `${(值 / 10000).toFixed(1)}万`;
    return `${Math.round(值)}`;
  }
  return `${Math.round(值)}`;
}

function 更新相机(动画 = false): void {
  if (!渲染器 || !相机 || !地图容器.value) return;
  const 宽度 = Math.max(1, 地图容器.value.clientWidth);
  const 高度 = Math.max(1, 地图容器.value.clientHeight);
  const 宽高比 = 宽度 / 高度;
  const 垂直视角 = (34 * Math.PI) / 180;
  const 水平视角 = 2 * Math.atan(Math.tan(垂直视角 / 2) * 宽高比);
  const 仰角 = (42 * Math.PI) / 180;
  const 方位角 = 0;
  const 目标高度 = 0.55;
  const 全景目标前后偏移 = 3.2;
  const 横向距离 = (地图宽度 * 1.08) / (2 * Math.tan(水平视角 / 2));
  const 纵向投影 = 地图深度 * Math.sin(仰角) + 2.4;
  const 纵向距离 = (纵向投影 * 1.14) / (2 * Math.tan(垂直视角 / 2));
  const 全景距离 = Math.max(横向距离, 纵向距离);
  const 焦点 = 属性.聚焦省份 ? 省份视觉.get(属性.聚焦省份)?.几何 : undefined;
  let 距离 = 全景距离;
  let 目标X = 0;
  let 目标Z = 全景目标前后偏移;
  if (焦点 && 三维) {
    const 焦点范围 = 计算几何范围(焦点.多边形);
    const 焦点宽度 = Math.max(0.01, 焦点范围.最大X - 焦点范围.最小X);
    const 焦点深度 = Math.max(0.01, 焦点范围.最大Y - 焦点范围.最小Y);
    const 焦点横向距离 = (焦点宽度 * 1.55) / (2 * Math.tan(水平视角 / 2));
    const 焦点纵向距离 = (焦点深度 * Math.sin(仰角) + 2.4) / (2 * Math.tan(垂直视角 / 2));
    距离 = Math.min(
      全景距离 * 0.88,
      Math.max(全景距离 * 0.34, Math.max(焦点横向距离, 焦点纵向距离)),
    );
    目标X = 焦点.中心[0];
    目标Z = 焦点.中心[1] + 1.1;
  }
  相机.aspect = 宽高比;
  const 目标位置 = new 三维!.Vector3(
    Math.sin(方位角) * Math.cos(仰角) * 距离 + 目标X,
    目标高度 + Math.sin(仰角) * 距离,
    Math.cos(方位角) * Math.cos(仰角) * 距离 + 目标Z - 全景目标前后偏移,
  );
  const 目标观察点 = new 三维!.Vector3(目标X, 目标高度, 目标Z);
  const 降低动态 =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!动画 || 降低动态) {
    相机.position.copy(目标位置);
    相机.lookAt(目标观察点);
    相机目标 = { x: 目标X, y: 目标高度, z: 目标Z };
  } else {
    开始相机动画(目标位置, 目标观察点);
  }
  相机.updateProjectionMatrix();
  渲染器.setSize(宽度, 高度, false);
}

function 开始相机动画(目标位置: Vector3, 目标观察点: Vector3): void {
  if (!渲染器 || !相机 || !三维) return;
  cancelAnimationFrame(相机动画帧);
  const 起始位置 = 相机.position.clone();
  const 起始观察点 = new 三维.Vector3(相机目标.x, 相机目标.y, 相机目标.z);
  const 开始时间 = performance.now();
  const 时长 = 720;
  const 步进 = (当前时间: number) => {
    if (!渲染器 || !相机) return;
    const 进度 = Math.min(1, (当前时间 - 开始时间) / 时长);
    const 缓动 = 进度 * 进度 * (3 - 2 * 进度);
    相机.position.lerpVectors(起始位置, 目标位置, 缓动);
    const 观察点 = 起始观察点.clone().lerp(目标观察点, 缓动);
    相机.lookAt(观察点);
    相机目标 = { x: 观察点.x, y: 观察点.y, z: 观察点.z };
    渲染器.render(场景!, 相机);
    更新标签();
    if (进度 < 1) 相机动画帧 = requestAnimationFrame(步进);
  };
  相机动画帧 = requestAnimationFrame(步进);
}

function 计算几何范围(多边形: number[][][][]): {
  最小X: number;
  最大X: number;
  最小Y: number;
  最大Y: number;
} {
  let 最小X = Number.POSITIVE_INFINITY;
  let 最大X = Number.NEGATIVE_INFINITY;
  let 最小Y = Number.POSITIVE_INFINITY;
  let 最大Y = Number.NEGATIVE_INFINITY;
  遍历坐标(多边形, (x, y) => {
    最小X = Math.min(最小X, x);
    最大X = Math.max(最大X, x);
    最小Y = Math.min(最小Y, y);
    最大Y = Math.max(最大Y, y);
  });
  return { 最小X, 最大X, 最小Y, 最大Y };
}

function 绘制(): void {
  if (!渲染器 || !场景 || !相机) return;
  渲染器.render(场景, 相机);
  更新标签();
}

function 释放对象(对象: Group | Mesh): void {
  对象.traverse((子项) => {
    const 网格 = 子项 as Mesh;
    网格.geometry?.dispose?.();
    const 材质 = 网格.material as Material | Material[] | undefined;
    if (Array.isArray(材质)) 材质.forEach((项) => 项.dispose());
    else 材质?.dispose?.();
  });
  对象.removeFromParent();
}

function 确保地图渲染器(): void {
  if (渲染器 || !三维 || !地图容器.value) return;
  渲染器 = new 三维.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  渲染器.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  渲染器.outputColorSpace = 三维.SRGBColorSpace;
  渲染器.toneMapping = 三维.ACESFilmicToneMapping;
  渲染器.toneMappingExposure = 1.08;
  渲染器.setClearColor(0x000000, 0);
  渲染器.domElement.className = "金属地图画布";
  地图容器.value.appendChild(渲染器.domElement);
  射线 = new 三维.Raycaster();
  绑定指针事件();
}

async function 重建场景(): Promise<void> {
  if (!地图容器.value) return;
  状态.value = "加载中";
  错误信息.value = "";
  try {
    const [模块, { RoomEnvironment }, 地图, 城市文件] = await Promise.all([
      import("three"),
      import("three/examples/jsm/environments/RoomEnvironment.js"),
      读取地图文件(),
      读取城市坐标文件(),
    ]);
    if (已销毁) return;
    三维 = 模块;
    const 允许省份 = new Set(属性.省份数据.map((项) => 项.名称));
    const 要素 = 地图.features.filter((项) => 允许省份.has(项.properties.name || ""));
    if (!要素.length) throw new Error("当前权限范围没有可展示的省级地图。");
    确保地图渲染器();
    停止网络动画();
    网络组 = null;
    网络动画项 = [];
    if (地图组) 释放对象(地图组);
    if (场景) {
      场景.traverse((对象) => {
        const 网格 = 对象 as Mesh;
        网格.geometry?.dispose?.();
        const 材质 = 网格.material as Material | Material[] | undefined;
        if (Array.isArray(材质)) 材质.forEach((项) => 项.dispose());
        else 材质?.dispose?.();
      });
    }
    省份视觉 = new Map();
    与省份相交的网格 = [];
    与城市相交的网格 = [];
    城市坐标索引 = new Map();
    for (const 城市 of 城市文件.城市列表) {
      城市坐标索引.set(`${城市.省份}|${城市.城市}`, [城市.经度, 城市.纬度]);
      城市坐标索引.set(
        `${城市.省份}|${城市.城市.replace(/(?:市|地区|盟|自治州|特别行政区)$/u, "")}`,
        [城市.经度, 城市.纬度],
      );
    }
    场景 = new 三维.Scene();
    场景.fog = new 三维.Fog(0x06182b, 64, 160);
    if (!环境纹理) {
      const 环境生成器 = new 三维.PMREMGenerator(渲染器!);
      const 房间环境 = new RoomEnvironment();
      环境纹理 = 环境生成器.fromScene(房间环境, 0.04).texture;
      环境生成器.dispose();
      房间环境.dispose();
    }
    场景.environment = 环境纹理;
    场景.environmentIntensity = 0.62;
    场景.add(new 三维.HemisphereLight(0x9adfff, 0x04101c, 0.46));
    场景.add(new 三维.AmbientLight(0x75b7e8, 0.14));
    const 主光 = new 三维.DirectionalLight(0xeefbff, 1.62);
    主光.position.set(-20, 42, 28);
    场景.add(主光);
    const 轮廓光 = new 三维.DirectionalLight(0x007aff, 1.2);
    轮廓光.position.set(28, 16, -24);
    场景.add(轮廓光);
    const 补光 = new 三维.DirectionalLight(0x65dcff, 0.42);
    补光.position.set(16, 22, 30);
    场景.add(补光);
    相机 = new 三维.PerspectiveCamera(34, 1, 0.1, 220);
    厚度 = 允许省份.size <= 3 ? 1.78 : 1.24;
    const 几何数据 = 创建几何数据(要素);
    地图组 = new 三维.Group();
    地图组.position.y = -0.36;
    场景.add(地图组);
    创建背景底板();
    for (const 项 of 几何数据) {
      const 视觉 = 创建省份网格(项);
      if (!视觉) continue;
      省份视觉.set(项.名称, 视觉);
      与省份相交的网格.push(视觉.网格);
    }
    更新材质();
    创建标记();
    创建渠道网络();
    更新相机();
    绘制();
    状态.value = "就绪";
    window.__REGIONAL_MAP_READY__ = true;
  } catch (错误) {
    状态.value = "失败";
    错误信息.value = 错误 instanceof Error ? 错误.message : "三维地图加载失败。";
    window.__REGIONAL_MAP_READY__ = false;
  }
}

function 绑定指针事件(): void {
  if (!渲染器 || !射线) return;
  const 画布 = 渲染器.domElement;
  画布.addEventListener("pointermove", 处理悬停);
  画布.addEventListener("pointerleave", 重置提示);
  画布.addEventListener("click", 处理点击);
}

function 更新射线(事件: PointerEvent): void {
  if (!渲染器 || !射线 || !相机) return;
  const 容器 = 渲染器.domElement.getBoundingClientRect();
  指针 = {
    x: ((事件.clientX - 容器.left) / 容器.width) * 2 - 1,
    y: -((事件.clientY - 容器.top) / 容器.height) * 2 + 1,
  };
  射线.setFromCamera(指针 as never, 相机);
}

function 处理悬停(事件: PointerEvent): void {
  if (!射线 || !渲染器) return;
  更新射线(事件);
  const 命中 = 射线.intersectObjects([...与城市相交的网格, ...与省份相交的网格], false)[0];
  const 城市 = 命中?.object.userData.城市 as 城市经营总览 | undefined;
  if (城市) {
    const 省份 = 标题按名称.value.get(城市.省份);
    if (!省份) return;
    渲染器.domElement.style.cursor = "pointer";
    提示标题.value = `${城市.省份} · ${城市.名称}`;
    提示内容.value = [
      { 文本: "渠道总量", 值: `${城市.渠道总数} 家` },
      { 文本: "合作中", 值: `${城市.合作中渠道} 家` },
      { 文本: "首单渠道", 值: `${城市.首单渠道} 家` },
      { 文本: "所在省份汇总", 值: `${省份.渠道总数} 家` },
    ];
    const 容器 = 渲染器.domElement.getBoundingClientRect();
    提示位置.value = {
      left: Math.max(10, Math.min(容器.width - 226, 事件.clientX - 容器.left + 14)),
      top: Math.max(10, Math.min(容器.height - 158, 事件.clientY - 容器.top + 14)),
    };
    显示提示.value = true;
    return;
  }
  const 名称 = 命中?.object.userData.省份 as string | undefined;
  const 省份 = 名称 ? 标题按名称.value.get(名称) : undefined;
  if (!名称 || !省份) {
    重置提示();
    渲染器.domElement.style.cursor = "default";
    return;
  }
  渲染器.domElement.style.cursor = "pointer";
  const 指标文本 = 属性.指标文本?.[名称] || 格式化指标(属性.指标值[名称] || 0);
  const 指标单位 = ["合作中渠道", "渠道总量", "有效覆盖", "注册覆盖"].includes(属性.指标名称)
    ? " 家"
    : 属性.指标名称 === "商机数"
      ? " 条"
      : "";
  const 已展示渠道总量 = ["渠道总量", "注册覆盖"].includes(属性.指标名称);
  const 已展示合作中 = ["合作中渠道", "有效覆盖"].includes(属性.指标名称);
  提示标题.value = 省份.名称;
  提示内容.value = [
    { 文本: 属性.指标名称, 值: `${指标文本}${指标单位}` },
    ...(!已展示渠道总量 ? [{ 文本: "渠道总量", 值: `${省份.渠道总数} 家` }] : []),
    ...(!已展示合作中 ? [{ 文本: "合作中", 值: `${省份.合作中渠道} 家` }] : []),
  ];
  const 容器 = 渲染器.domElement.getBoundingClientRect();
  提示位置.value = {
    left: Math.max(10, Math.min(容器.width - 226, 事件.clientX - 容器.left + 14)),
    top: Math.max(10, Math.min(容器.height - 158, 事件.clientY - 容器.top + 14)),
  };
  显示提示.value = true;
}

function 处理点击(event: PointerEvent): void {
  if (!射线) return;
  更新射线(event);
  const 命中 = 射线.intersectObjects([...与城市相交的网格, ...与省份相交的网格], false)[0];
  const 城市 = 命中?.object.userData.城市 as 城市经营总览 | undefined;
  if (城市) {
    重置提示();
    发出("选择", 城市.省份);
    return;
  }
  const 名称 = 命中?.object.userData.省份 as string | undefined;
  if (!名称) return;
  重置提示();
  发出("选择", 名称);
}

function 更新尺寸(): void {
  if (!地图容器.value || !渲染器) return;
  window.clearTimeout(提示计时器);
  提示计时器 = window.setTimeout(() => {
    更新相机();
    绘制();
  }, 40);
}

onMounted(async () => {
  await nextTick();
  await 重建场景();
  if (地图容器.value) {
    尺寸观察器 = new ResizeObserver(更新尺寸);
    尺寸观察器.observe(地图容器.value);
  }
  window.addEventListener("resize", 更新尺寸, { passive: true });
});

watch(地图签名, async () => {
  await 重建场景();
});

watch([指标签名, 城市签名, () => 属性.选中省份], () => {
  if (状态.value !== "就绪") return;
  更新材质();
  创建标记();
  绘制();
});

watch(网络签名, () => {
  if (状态.value !== "就绪") return;
  创建渠道网络();
  绘制();
});

watch(
  () => 属性.聚焦省份,
  () => 更新相机(true),
);

onBeforeUnmount(() => {
  已销毁 = true;
  停止网络动画();
  尺寸观察器?.disconnect();
  window.removeEventListener("resize", 更新尺寸);
  window.clearTimeout(提示计时器);
  if (渲染器) {
    渲染器.domElement.removeEventListener("pointermove", 处理悬停);
    渲染器.domElement.removeEventListener("pointerleave", 重置提示);
    渲染器.domElement.removeEventListener("click", 处理点击);
    渲染器.dispose();
  }
  if (场景) {
    场景.traverse((对象) => {
      const 网格 = 对象 as Mesh;
      网格.geometry?.dispose?.();
      const 材质 = 网格.material as Material | Material[] | undefined;
      if (Array.isArray(材质)) 材质.forEach((项) => 项.dispose());
      else 材质?.dispose?.();
    });
  }
  环境纹理?.dispose();
  环境纹理 = null;
});
</script>

<template>
  <div ref="地图容器" class="金属地图容器" :data-map-ready="状态 === '就绪' ? '1' : '0'">
    <div class="金属地图网格" aria-hidden="true"></div>
    <div class="金属地图辉光" aria-hidden="true"></div>
    <div class="金属地图光环 外环" aria-hidden="true"></div>
    <div class="金属地图光环 内环" aria-hidden="true"></div>
    <i class="金属地图边角 左上" aria-hidden="true"></i>
    <i class="金属地图边角 右上" aria-hidden="true"></i>
    <i class="金属地图边角 左下" aria-hidden="true"></i>
    <i class="金属地图边角 右下" aria-hidden="true"></i>
    <div ref="标签层" class="金属地图标签层" aria-label="省份经营标签"></div>
    <div
      v-if="显示提示"
      ref="提示层"
      class="金属地图提示"
      :style="{ left: `${提示位置.left}px`, top: `${提示位置.top}px` }"
    >
      <strong>{{ 提示标题 }}</strong>
      <b v-if="提示内容[0]">{{ 提示内容[0].文本 }} {{ 提示内容[0].值 }}</b>
      <span v-for="项 in 提示内容.slice(1)" :key="项.文本">{{ 项.文本 }} {{ 项.值 }}</span>
    </div>
    <div v-if="状态 === '加载中'" class="金属地图状态">
      <i></i><span>正在构建辖区三维沙盘…</span>
    </div>
    <div v-else-if="状态 === '失败'" class="金属地图状态 失败">
      <strong>三维地图暂不可用</strong>
      <span>{{ 错误信息 }}</span>
      <button type="button" @click="重建场景">重新加载</button>
    </div>
    <div v-if="状态 === '就绪'" class="金属地图图例">
      <div class="图例标题">
        <span>省份相对分档</span>
        <b>{{ 指标名称 }}</b>
      </div>
      <div class="图例色阶">
        <span v-for="项 in 分级图例" :key="项.标签">
          <i :style="{ background: 项.颜色 }"></i>
          <em>{{ 项.标签 }}</em>
        </span>
      </div>
      <div class="图例地市">
        <i></i><span>光点 = 地市实际落点</span><b>{{ 城市数据.length }} 个</b>
      </div>
    </div>
    <div v-if="状态 === '就绪' && (网络连线?.length || 0) > 0" class="金属网络图例">
      <span><i class="总部"></i>总部</span>
      <span v-if="网络有渠道层级"><i class="一级"></i>一级渠道</span>
      <span v-if="网络有渠道层级"><i class="二级"></i>二级渠道</span>
      <span v-else><i class="一级"></i>省份</span>
    </div>
    <div class="金属地图固定角标">
      <span>固定机位</span><b>省份填色汇总指标，光点按地市经纬度落点</b>
    </div>
  </div>
</template>

<style scoped>
.金属地图容器 {
  position: relative;
  height: 100%;
  min-height: 480px;
  overflow: hidden;
  border-radius: 12px;
  background:
    radial-gradient(circle at 50% 42%, rgba(0, 122, 255, 0.18), transparent 35%),
    radial-gradient(ellipse at 50% 55%, #0a2b49 0%, #06192c 48%, #030e1b 100%);
  isolation: isolate;
}
.金属地图容器::after {
  position: absolute;
  inset: 0;
  z-index: 3;
  background:
    linear-gradient(
      90deg,
      rgba(0, 122, 255, 0.16),
      transparent 12%,
      transparent 88%,
      rgba(0, 122, 255, 0.16)
    ),
    radial-gradient(ellipse at 50% 48%, transparent 38%, rgba(1, 10, 20, 0.48) 92%);
  content: "";
  pointer-events: none;
}
:global(.金属地图画布) {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: block;
  width: 100%;
  height: 100%;
  outline: none;
}
.金属地图网格 {
  position: absolute;
  inset: 0;
  z-index: 1;
  background-image:
    linear-gradient(rgba(44, 141, 205, 0.1) 1px, transparent 1px),
    linear-gradient(90deg, rgba(44, 141, 205, 0.1) 1px, transparent 1px);
  background-size: 48px 48px;
  mask-image: radial-gradient(ellipse at 50% 55%, #000 16%, transparent 76%);
}
.金属地图辉光 {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 1;
  width: 78%;
  height: 58%;
  border-radius: 50%;
  background: radial-gradient(ellipse, rgba(0, 122, 255, 0.2), transparent 68%);
  filter: blur(18px);
  pointer-events: none;
  transform: translate(-50%, -50%);
}
.金属地图光环 {
  position: absolute;
  left: 50%;
  top: 53%;
  z-index: 2;
  border: 1px solid rgba(37, 161, 231, 0.2);
  border-radius: 50%;
  box-shadow:
    inset 0 0 48px rgba(0, 122, 255, 0.05),
    0 0 16px rgba(0, 122, 255, 0.06);
  pointer-events: none;
  transform: translate(-50%, -50%);
}
.金属地图光环.外环 {
  width: 86%;
  height: 62%;
}
.金属地图光环.内环 {
  width: 62%;
  height: 41%;
  border-style: dashed;
  opacity: 0.58;
}
.金属地图边角 {
  position: absolute;
  z-index: 4;
  width: 18px;
  height: 18px;
  border-color: rgba(0, 147, 255, 0.62);
  border-style: solid;
  pointer-events: none;
}
.金属地图边角.左上 {
  top: 14px;
  left: 14px;
  border-width: 1px 0 0 1px;
}
.金属地图边角.右上 {
  top: 14px;
  right: 14px;
  border-width: 1px 1px 0 0;
}
.金属地图边角.左下 {
  bottom: 14px;
  left: 14px;
  border-width: 0 0 1px 1px;
}
.金属地图边角.右下 {
  right: 14px;
  bottom: 14px;
  border-width: 0 1px 1px 0;
}
.金属地图标签层 {
  position: absolute;
  inset: 0;
  z-index: 6;
  pointer-events: none;
}
:deep(.金属地图标签) {
  position: absolute;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 23px;
  padding: 0 9px;
  border: 1px solid rgba(64, 171, 230, 0.78);
  border-radius: 4px;
  background: rgba(4, 29, 50, 0.9);
  box-shadow:
    0 8px 20px rgba(0, 6, 15, 0.34),
    inset 0 0 0 1px rgba(95, 195, 248, 0.1);
  color: #a9cce3;
  backdrop-filter: blur(6px);
  cursor: pointer;
  font-family: var(--font-ui, "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 10px;
  line-height: 1;
  pointer-events: auto;
  transform: translate(-50%, -100%);
  white-space: nowrap;
}
:deep(.金属地图标签)::after {
  position: absolute;
  bottom: -7px;
  left: 50%;
  width: 1px;
  height: 7px;
  background: #31b9f6;
  content: "";
}
:deep(.金属地图标签 b) {
  color: #69dfff;
  font-size: 10px;
}
:deep(.金属地图标签.is-selected) {
  border-color: #bdefff;
  background: linear-gradient(135deg, #007aff, #13a3df);
  box-shadow:
    0 8px 24px rgba(0, 122, 255, 0.42),
    0 0 0 1px rgba(154, 231, 255, 0.45);
  color: #fff;
}
:deep(.金属地图标签.is-selected b) {
  color: #fff;
}
:deep(.金属地图总部标签) {
  position: absolute;
  z-index: 2;
  padding: 4px 9px;
  border: 1px solid rgba(255, 224, 145, 0.75);
  border-radius: 4px;
  background: rgba(22, 32, 43, 0.9);
  box-shadow:
    0 0 16px rgba(255, 205, 99, 0.32),
    inset 0 0 0 1px rgba(255, 237, 184, 0.12);
  color: #ffe8a8;
  font-family: var(--font-ui, "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 10px;
  letter-spacing: 0.08em;
  pointer-events: none;
  transform: translate(-50%, -50%);
  white-space: nowrap;
}
.金属地图提示 {
  position: absolute;
  z-index: 9;
  display: grid;
  width: 208px;
  gap: 3px;
  padding: 10px 12px;
  border: 1px solid rgba(57, 168, 229, 0.65);
  border-radius: 8px;
  background: rgba(4, 25, 43, 0.96);
  box-shadow: 0 16px 34px rgba(0, 8, 18, 0.42);
  color: #d9edfa;
  font-family: var(--font-ui, "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 10px;
  pointer-events: none;
}
.金属地图提示 strong {
  color: #9fe8ff;
  font-size: 11px;
}
.金属地图提示 b {
  color: #fff;
  font-size: 13px;
}
.金属地图提示 span {
  color: #a9c5da;
}
.金属地图状态 {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: grid;
  place-content: center;
  gap: 8px;
  color: #7caac9;
  font-family: var(--font-ui, "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 12px;
  text-align: center;
}
.金属地图状态 i {
  width: 30px;
  height: 30px;
  margin: 0 auto;
  border: 2px solid rgba(47, 136, 194, 0.38);
  border-top-color: #22b9ff;
  border-radius: 50%;
  animation: 地图旋转 0.9s linear infinite;
}
.金属地图状态.失败 {
  background: rgba(3, 18, 32, 0.9);
}
.金属地图状态.失败 strong {
  color: #d9f4ff;
  font-size: 14px;
}
.金属地图状态 button {
  justify-self: center;
  height: 30px;
  padding: 0 12px;
  border: 1px solid #1788c5;
  border-radius: 7px;
  background: #083555;
  color: #b8eaff;
  cursor: pointer;
}
.金属地图固定角标 {
  position: absolute;
  right: 18px;
  bottom: 14px;
  z-index: 7;
  display: flex;
  align-items: center;
  gap: 7px;
  color: #668ba4;
  font-family: var(--font-ui, "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 9px;
  pointer-events: none;
}
.金属地图固定角标 span {
  padding: 2px 6px;
  border: 1px solid rgba(47, 145, 199, 0.34);
  border-radius: 4px;
  background: rgba(3, 25, 42, 0.78);
}
.金属地图固定角标 b {
  font-weight: 400;
}
.金属地图图例 {
  position: absolute;
  bottom: 16px;
  left: 18px;
  z-index: 7;
  display: grid;
  gap: 7px;
  padding: 9px 11px;
  border: 1px solid rgba(37, 132, 188, 0.45);
  border-radius: 8px;
  background: rgba(3, 25, 43, 0.84);
  box-shadow: 0 10px 24px rgba(0, 7, 16, 0.3);
  backdrop-filter: blur(8px);
  color: #7194ac;
  font-family: var(--font-ui, "PingFang SC", "Microsoft YaHei", sans-serif);
  pointer-events: none;
}
.图例标题 {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 8px;
}
.图例标题 b {
  color: #bcefff;
  font-size: 10px;
}
.图例色阶 {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 8px;
}
.图例色阶 span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.图例色阶 i {
  width: 14px;
  height: 8px;
  border-radius: 2px;
  box-shadow:
    inset 0 0 0 1px rgba(165, 226, 255, 0.16),
    0 0 8px rgba(0, 122, 255, 0.16);
}
.图例色阶 em {
  color: #7b9cb2;
  font-size: 8px;
  font-style: normal;
  white-space: nowrap;
}
.图例地市 {
  display: flex;
  align-items: center;
  gap: 5px;
  padding-top: 6px;
  border-top: 1px solid rgba(46, 127, 173, 0.28);
  color: #7b9cb2;
  font-size: 8px;
}
.图例地市 i {
  width: 6px;
  height: 6px;
  border: 1px solid #dffcff;
  border-radius: 50%;
  background: #5fe3ff;
  box-shadow: 0 0 8px rgba(95, 227, 255, 0.8);
}
.图例地市 b {
  margin-left: auto;
  color: #bcefff;
  font-size: 9px;
  font-weight: 500;
}
.金属网络图例 {
  position: absolute;
  top: 16px;
  left: 18px;
  z-index: 7;
  display: flex;
  gap: 10px;
  padding: 7px 10px;
  border: 1px solid rgba(37, 132, 188, 0.42);
  border-radius: 7px;
  background: rgba(3, 25, 43, 0.8);
  color: #86a8be;
  font-family: var(--font-ui, "PingFang SC", "Microsoft YaHei", sans-serif);
  font-size: 9px;
  pointer-events: none;
}
.金属网络图例 span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.金属网络图例 i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  box-shadow: 0 0 8px currentColor;
}
.金属网络图例 i.总部 {
  background: #ffe8a8;
  color: #ffe8a8;
}
.金属网络图例 i.一级 {
  background: #59dcff;
  color: #59dcff;
}
.金属网络图例 i.二级 {
  background: #f2b45f;
  color: #f2b45f;
}
@keyframes 地图旋转 {
  to {
    transform: rotate(360deg);
  }
}
@media (max-width: 1500px) {
  .金属地图容器 {
    min-height: 480px;
  }
}
@media (max-width: 1180px) {
  .金属地图容器 {
    min-height: 480px;
  }
  .金属地图固定角标 {
    display: none;
  }
}
</style>
