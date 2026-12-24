// frontend/src/constants/timelineLayout.ts
// 时间轴 SVG 的全部版式常量。与绘图逻辑分离，供网格层 / 泳道层 / 曲线层共用同一套坐标基准，
// 避免各层各自算尺寸导致打印错位。改动此处等于改动 A4 版式，须核对打印预览。

import {
  AXIS_L_X,
  GRID_W_DEFAULT,
  GRID_X_DEFAULT,
  LEFT_COL_W,
  SUB_LABEL_W,
  VB_W,
} from './record';

export { AXIS_L_X, LEFT_COL_W, SUB_LABEL_W, VB_W };

export const GRID_X = GRID_X_DEFAULT; // 108（药名标签列加宽约 1/4 后右移）
export const GRID_W = GRID_W_DEFAULT; // 918（时间格填满至外框 1026）
export const AXIS_R_X = GRID_X + GRID_W; // 1026（仅作绘图右边界，不画竖线；外框由容器 border 提供）

// 全表行高 = 时间格列宽 = 17（GRID_W 918 / 54 列 = 17），保证每个时间格为正方形。
// 用药/输液/输血/出量/监测子行与术中监测图例行统一使用 ROW_H，与每页时间跨度解耦。
// 行高压缩让出的高度全部给监测曲线区增加行数；整页高度固定不变，
// 保证备注区不被挤压、PDF 仍打印一页 A4。
export const ROW_H = 17;
export const ROW_TEXT_DY = ROW_H - 4.3; // 行内文字基线相对行顶的偏移（≈15.7）

export const MED_ROW_H = ROW_H;
export const FLUID_ROW_H = ROW_H;
// 用药区备用行 +2（8→10）：由监测曲线区顶部 4 行中的 2 行高度换入，坐在用药组末尾
export const MED_ROW_COUNT = 10;
export const INFUSION_ROW_COUNT = 4;
export const TRANSFUSION_ROW_COUNT = 2;

export const MED_Y = 0;
export const INFUSION_Y = MED_Y + MED_ROW_COUNT * MED_ROW_H;
export const TRANSFUSION_Y = INFUSION_Y + INFUSION_ROW_COUNT * FLUID_ROW_H;
export const MED_H = TRANSFUSION_Y + TRANSFUSION_ROW_COUNT * FLUID_ROW_H;

export const OUT_Y = MED_Y + MED_H;
export const OUT_ROW_H = ROW_H;
export const OUT_H = OUT_ROW_H * 2; // 出量区两行：出血量、尿量

export const MON_Y = OUT_Y + OUT_H;
export const SUB_ROW_H = ROW_H;
// 体温行置于监测子行最上方，其余子行整体下移一行
export const TEMP_Y = MON_Y;
export const SPO2_Y = TEMP_Y + SUB_ROW_H;
export const ETCO2_Y = SPO2_Y + SUB_ROW_H;
export const BIS_Y = ETCO2_Y + SUB_ROW_H;
export const TIDAL_Y = BIS_Y + SUB_ROW_H;
export const AIRWAY_Y = TIDAL_Y + SUB_ROW_H;
export const PEEP_Y = AIRWAY_Y + SUB_ROW_H;
// PEEP 下方空白监测行：原 3 行，最上面 1 行移到顶部作为「体温」行 → 剩 2 行
export const MON_BLANK_ROW_COUNT = 2;
export const MON_BLANK_TOP_Y = PEEP_Y + SUB_ROW_H;
// 自定义监测行（PEEP 下方两行空白监测行）：行内可输入项目名称与各时间点数值
export const CUSTOM_MONITOR_ROW_COUNT = MON_BLANK_ROW_COUNT;
export const CUSTOM_MONITOR_TOP_Y = MON_BLANK_TOP_Y;
export const CUSTOM_MONITOR_ROW_H = SUB_ROW_H;
// 表头行数 = 体温/SPO2/ETCO2/BIS/潮气量/气道压/PEEP 共 7 行 + PEEP 下方空白行（总高仍 9 行）
export const MON_HEADER_ROWS_H = SUB_ROW_H * (7 + MON_BLANK_ROW_COUNT);

export const LEGEND_ROW_H = ROW_H;
// 图例符号统一左移，与 Y 轴刻度数字留出可读间隙（刻度文字右对齐于 GRID_X - 2）
export const LEGEND_SYMBOL_X = AXIS_L_X - 14;
export const PAD_ROWS_COUNT = 2;
export const PAD_PX = PAD_ROWS_COUNT * ROW_H;
// 量程总高 = 24 行 × ROW_H = 408px，全量程统一每行 10mmHg → 顶边 240。
// 上下各留 PAD_PX（2 行）作内边距，因此曲线净跨度 = 24 - 2*2 = 20 行。
// 原 28 行量程（顶边 380）最上面 4 行改作他用：
// 2 行并入「用药及输液情况」（MED_ROW_COUNT 8→10），2 行并入 PEEP 下方（MON_BLANK_ROW_COUNT 1→3）。
// 用药区 +34px、监测表头 +34px 正好抵消曲线区 -68px，MON_H = 561，OP_Y 与整页高度不变。
export const CURVE_SPAN_H = 20 * ROW_H;
export const MON_CHART_TOP_Y = MON_Y + MON_HEADER_ROWS_H;
export const MON_H = MON_HEADER_ROWS_H + PAD_PX + CURVE_SPAN_H + PAD_PX;

// 操作标记 / 治疗序号两行文字横向排列，行高压缩为一半
export const OP_Y = MON_Y + MON_H;
export const OP_H = 22;
export const TX_Y = OP_Y + OP_H;
export const TX_H = 22;
export const REM_Y = TX_Y + TX_H;
// 备注文字从标签列竖线旁开始（而非时间网格起点），紧靠左侧竖线
export const REM_TEXT_X = LEFT_COL_W + 8;
export const REM_TEXT_W = VB_W - 12 - REM_TEXT_X;

// 血压/脉搏 Y 轴刻度：全表行高 = 列宽 = ROW_H(17px)，共 24 行 = 408px。
// 全量程统一每行 10mmHg（0~240），顶部 240 为边界。刻度线由线性映射 yFromBpHr 算出，
// 描记点与刻度严格同一坐标系。标数字的只有 20 的整数倍且不超过 230（200、220 标数字，
// 再往上的 230 与边界 240 不标）；其余 10 的奇数倍只画虚线不标数字。
export const BP_TICKS = [20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220];
// 次刻度（10 的奇数倍，含 180 以上 190/210/230）：只画虚线不标数字。
export const BP_MINOR_TICKS = [10, 30, 50, 70, 90, 110, 130, 150, 170, 190, 210, 230];
// 边界刻度：底边 0、顶边 240，只画虚线不标数字（数值仍参与坐标映射）。
export const BP_BOUNDARY_TICKS = [0, 240];
// 新口径下无高值区刻度，保留空数组以兼容渲染层。
export const BP_HIGH_TICKS: number[] = [];

// 左侧标签列可用宽度：从文字起点到网格线，留 3px 余量
export const LABEL_TEXT_MAX_W = GRID_X - (LEFT_COL_W + 5) - 3;

// 行标签（用药/输液/输血/出量/监测子行）与监测图例统一排版：同一字体栈、同一字号、全部粗体
export const LABEL_FONT_FAMILY = "system-ui, 'Segoe UI', Roboto, sans-serif";
export const LABEL_FONT_SIZE = 10;
export const LABEL_FONT_WEIGHT = 700;
// 图例文字可用宽度：文字起点到符号左缘（符号半径约 3，留 2px 间隙）
export const LEGEND_LABEL_MAX_W = LEGEND_SYMBOL_X - 3 - 2 - (LEFT_COL_W + 5);

// 画布图例里可作为「画笔」点击的体征标记：点选后在曲线区点击落点。
export const VITAL_MARKER_KINDS = ['sbp', 'dbp', 'map', 'hr'] as const;
export type VitalMarkerKey = (typeof VITAL_MARKER_KINDS)[number];
export const VITAL_MARKER_LABELS: Record<VitalMarkerKey, string> = {
  sbp: '收缩压',
  dbp: '舒张压',
  map: '平均动脉压',
  hr: '脉搏',
};
export const isVitalMarkerKey = (key: string): key is VitalMarkerKey =>
  (VITAL_MARKER_KINDS as readonly string[]).includes(key);

// 画布图例里同样可当画笔的事件标记：点选后在曲线区点击，只按 x 吸附分钟，不反推数值。
// vent 是体征采样点上的机械通气状态；其余键与 StandardEventType 一一对应。
export const EVENT_LEGEND_KEYS = [
  'vent',
  'intubation',
  'extubation',
  'anesthesia_start',
  'surgery_start',
  'surgery_end',
  'spontaneous_breathing',
] as const;
export type EventLegendKey = (typeof EVENT_LEGEND_KEYS)[number];
export const EVENT_LEGEND_LABELS: Record<EventLegendKey, string> = {
  vent: '机械通气',
  intubation: '插管',
  extubation: '拔管',
  anesthesia_start: '麻醉开始',
  surgery_start: '手术开始',
  surgery_end: '手术结束',
  spontaneous_breathing: '自主呼吸',
};
export const isEventLegendKey = (key: string): key is EventLegendKey =>
  (EVENT_LEGEND_KEYS as readonly string[]).includes(key);

// 这些事件绘制在「操作标记」行，选中画笔后直接点该行落点；其余事件仍走曲线区。
// 麻醉开始纳入其中，保证「麻醉开始 → 手术开始 → 手术结束」可在同一行按序落点。
export const OP_ROW_EVENT_KEYS = [
  'anesthesia_start',
  'intubation',
  'extubation',
  'surgery_start',
  'surgery_end',
] as const;
export type OpRowEventKey = (typeof OP_ROW_EVENT_KEYS)[number];
export const isOpRowEventKey = (key: string): key is OpRowEventKey =>
  (OP_ROW_EVENT_KEYS as readonly string[]).includes(key);

// 加速模式下暂存的落点：只画在画布上，释放画笔时一次性提交到 timeline.vitals。
export interface VitalMarkerPlacement {
  kind: VitalMarkerKey;
  min: number;
  value: number;
}

export const LEGEND_ROWS = [
  { key: 'sbp', label: '收缩压', symbolKind: 'sbp', textSym: '' },
  { key: 'dbp', label: '舒张压', symbolKind: 'dbp', textSym: '' },
  { key: 'map', label: '平均动脉压', symbolKind: 'map', textSym: '' },
  { key: 'hr', label: '脉搏', symbolKind: 'hr', textSym: '' },
  { key: 'vent', label: '机械通气', symbolKind: null, textSym: '~~~' },
  { key: 'intubation', label: '插管', symbolKind: 'intubation', textSym: '' },
  { key: 'extubation', label: '拔管', symbolKind: 'extubation', textSym: '' },
  { key: 'anesthesia_start', label: '麻醉开始', symbolKind: 'anesthesia_start', textSym: '' },
  { key: 'surgery_start', label: '手术开始', symbolKind: 'surgery_start', textSym: '' },
  { key: 'surgery_end', label: '手术结束', symbolKind: 'surgery_end', textSym: '' },
  { key: 'spontaneous_breathing', label: '自主呼吸', symbolKind: 'spontaneous_breathing', textSym: '' },
];

// 图例块在曲线区（MON_CHART_TOP_Y ~ MON_Y+MON_H）内纵向居中，上下留白相等。
// 块高 = LEGEND_ROWS 行数 × LEGEND_ROW_H；顶边 = 曲线区顶边 +（曲线区高 − 块高）/ 2。
export const LEGEND_BLOCK_H = LEGEND_ROWS.length * LEGEND_ROW_H;
export const LEGEND_TOP_Y =
  MON_CHART_TOP_Y + (MON_H - MON_HEADER_ROWS_H - LEGEND_BLOCK_H) / 2;

// 固定描记行：预印标签 + 归位关键词（按药名包含匹配，大小写/空格不敏感）
export interface FixedLaneDef {
  label: string;
  keys: string[];
}

export const FIXED_MED_LANES: FixedLaneDef[] = [
  { label: '氧气吸入(L/min)', keys: ['氧气吸入', '氧气', 'oxygen', 'o2'] },
  { label: '七氟烷(%)', keys: ['七氟烷', 'sevo', '七氟烷吸入'] },
  { label: '丙泊酚', keys: ['丙泊酚', 'propofol', '得普利麻'] },
  { label: '瑞芬太尼', keys: ['瑞芬太尼', 'remifentanil', 'remi'] },
];

export const FIXED_FLUID_LANES: FixedLaneDef[] = [
  { label: '复方乳酸林格液(ml)', keys: ['复方乳酸林格', '乳酸林格', '林格', 'ringer'] },
  { label: '羟乙基淀粉(ml)', keys: ['羟乙基淀粉', 'hes', '万汶'] },
  { label: '琥珀酰明胶(ml)', keys: ['琥珀酰明胶', '佳乐施'] },
];

export const FIXED_TRANSFUSION_LANES: FixedLaneDef[] = [
  { label: '输血(ml)', keys: ['输血', '红细胞', '血小板', '冷沉淀', 'rbc', 'plt', 'cryo'] },
  { label: '血浆(ml)', keys: ['血浆', 'ffp', 'fp'] },
];
