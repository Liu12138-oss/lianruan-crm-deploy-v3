export interface 指标项 {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  /** 可选跳转地址；未配置时指标卡保持只读。 */
  path?: string;
}

export interface 记录标签 {
  text: string;
  hot?: boolean;
}

export interface 快捷筛选选项 {
  标签: string;
  值: string;
}

export interface 快捷筛选字段 {
  键: string;
  标签: string;
  选项: 快捷筛选选项[];
  窄?: boolean;
}

export interface 快捷筛选组 {
  键: string;
  标签: string;
  类型: "选项" | "字段";
  选项?: 快捷筛选选项[];
  字段?: 快捷筛选字段[];
  自定义日期?: boolean;
  自定义开始键?: string;
  自定义结束键?: string;
  /** 该筛选组内容较长时独占一行，避免在半列内横向滚动。 */
  整行?: boolean;
  /** 低频筛选组默认收起，放入“更多条件”浮层。 */
  更多条件?: boolean;
}
