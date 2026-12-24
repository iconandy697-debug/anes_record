// frontend/src/utils/timelineGeometry.ts
// 时间轴坐标系：分钟 ↔ SVG 横坐标、生命体征值 ↔ SVG 纵坐标。
// 全部为纯函数，网格层 / 泳道层 / 曲线层 / 事件层共用，保证各层落在同一坐标系上。
// 修改任何比例关系都会改变 A4 打印版式，须核对打印预览。

import { PAGE_MINUTES, STEP_MIN } from '../constants/record';
import {
  AXIS_R_X,
  GRID_W,
  GRID_X,
  LABEL_TEXT_MAX_W,
  MON_CHART_TOP_Y,
  MON_H,
  MON_Y,
  PAD_PX,
  ROW_H,
  type FixedLaneDef,
} from '../constants/timelineLayout';

// 用药/输液/输血条带标注：估算文本像素宽度（fontSize=12，中文按 12px，其余按 6.7px）
export const estimateLabelWidth = (text: string): number => {
  let width = 0;
  for (const ch of text) width += /[\u3400-\u9fff]/.test(ch) ? 12 : 6.7;
  return width;
};

// 过长的预印标签压缩到给定列宽内（仅超宽时生效，短标签原样显示）
export const fitLabelProps = (text: string, fontSize: number, maxWidth = LABEL_TEXT_MAX_W) => {
  const estimate = (estimateLabelWidth(text) / 12) * fontSize;
  return estimate > maxWidth
    ? { textLength: maxWidth, lengthAdjust: 'spacingAndGlyphs' as const }
    : {};
};

// 标注文字相对区间水平居中；靠近网格左右边界时收敛，避免文字溢出格子
export const getCenteredTrackLabelX = (x1: number, x2: number, text: string): number => {
  const half = estimateLabelWidth(text) / 2;
  const minCenter = GRID_X + half + 2;
  const maxCenter = AXIS_R_X - half - 2;
  return Math.max(minCenter, Math.min(maxCenter, (x1 + x2) / 2));
};

export function normalizeLaneName(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_\-（）()·,，]/g, '');
}

export function matchLaneIndex(name: string, lanes: FixedLaneDef[]): number {
  const target = normalizeLaneName(name);
  if (!target) return -1;
  return lanes.findIndex((lane) =>
    lane.keys.some((key) => {
      const normalizedKey = normalizeLaneName(key);
      return normalizedKey.length > 0 && target.includes(normalizedKey);
    })
  );
}

export const hasVal = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== '';

// 分钟偏移 → 本页 SVG 横坐标（按页窗口裁剪，越界吸附到页边）
export function xFromMinute(minVal: number, ws: number): number {
  const m = Math.max(ws, Math.min(ws + PAGE_MINUTES, Number(minVal) || 0));
  return GRID_X + ((m - ws) / PAGE_MINUTES) * GRID_W;
}

// 屏幕横坐标 → 分钟；默认对齐到 5 分钟格点，step=1 时按鼠标点击位置取整到分钟
export function minuteFromSvgX(svgX: number, ws: number, step = STEP_MIN): number {
  const raw = ws + ((svgX - GRID_X) / GRID_W) * PAGE_MINUTES;
  return Math.max(ws, Math.min(ws + PAGE_MINUTES, Math.round(raw / step) * step));
}

// 血压 / 脉搏 Y 轴：行高 = 列宽 = ROW_H(17px)，正方形时间格。
// 量程总行数由曲线区实际高度派生：24 行，全量程统一每行 10mmHg → 顶边 240。
// 底边 MON_Y+MON_H → 0，顶边 MON_CHART_TOP_Y → 240；线性映射，
// 刻度线、描记点与拖拽落点严格共用同一坐标系。
export const BP_VALUE_MIN = 0;
const BP_STEP = 10; // 每行 10mmHg（全量程统一）
const BP_CURVE_TOP = MON_CHART_TOP_Y; // 顶边 → 240
const BP_CURVE_BOTTOM = MON_Y + MON_H; // 底边 → 0
const BP_ROW_PX = ROW_H; // 每行 = 时间格宽度（正方形格）
const BP_TOTAL_ROWS = Math.round((BP_CURVE_BOTTOM - BP_CURVE_TOP) / BP_ROW_PX); // 24 行
export const BP_VALUE_MAX = BP_TOTAL_ROWS * BP_STEP; // 240

/** 血压/脉搏数值 → 曲线区纵坐标（线性，每行 10mmHg，行高=ROW_H）。 */
export function yFromBpHr(val: number | null | undefined): number {
  const num = Number(val);
  const safe = Number.isFinite(num) ? num : BP_VALUE_MIN;
  const v = Math.max(BP_VALUE_MIN, Math.min(BP_VALUE_MAX, safe));
  return BP_CURVE_BOTTOM - (v / BP_STEP) * BP_ROW_PX;
}

/** yFromBpHr 的逆运算：曲线区纵坐标 → 血压/脉搏数值（四舍五入到整数/整刻度）。 */
export function bpValueFromY(y: number): number {
  const row = (BP_CURVE_BOTTOM - y) / BP_ROW_PX;
  const v = Math.round(row * BP_STEP);
  return Math.max(BP_VALUE_MIN, Math.min(BP_VALUE_MAX, v));
}

// 自主呼吸次数：20 次/分及以上逐点复用左侧 Y 轴血压刻度（现为分段映射，20/40/60
// 分别落在左侧 20/40/60 刻度线）。标尺 20 以下的低值区（8~20 次/分）铺满 20 刻度线
// 到操作标记行之间的内边距，整块区域都可自由落点，点哪画哪。
export const RESP_RATE_MIN = 8;
export const RESP_RATE_MAX = 60;
const RESP_SCALE_MIN = 20;

/** 自主呼吸可落点的上边界：与血压/脉搏曲线区一致。 */
export const RESP_PLACE_TOP_Y = MON_CHART_TOP_Y + PAD_PX;
/** 20 刻度线纵坐标（=血压 20 的位置），低值区从这里向下延伸。 */
const RESP_CURVE_BOTTOM_Y = yFromBpHr(RESP_SCALE_MIN);
/** 自主呼吸可落点的下边界：低值区内边距全部开放，留 6px 避免符号压到操作标记行。 */
export const RESP_PLACE_BOTTOM_Y = MON_Y + MON_H - 6;
const RESP_LOW_SPAN = RESP_PLACE_BOTTOM_Y - RESP_CURVE_BOTTOM_Y;

/** 呼吸次数 → 曲线区纵坐标：20+ 逐点对齐左侧刻度，8~20 铺满 20 刻度线以下的低值区。 */
export function yFromRespRate(rate: number | null | undefined): number {
  const v = Math.max(RESP_RATE_MIN, Math.min(RESP_RATE_MAX, Number(rate) || RESP_RATE_MIN));
  if (v >= RESP_SCALE_MIN) {
    return yFromBpHr(v); // 与左侧刻度严格同一位置
  }
  const ratio = (RESP_SCALE_MIN - v) / (RESP_SCALE_MIN - RESP_RATE_MIN);
  return RESP_CURVE_BOTTOM_Y + ratio * RESP_LOW_SPAN;
}

/** yFromRespRate 的逆运算：曲线区/低值区纵坐标 → 呼吸次数（四舍五入、钳制 8~60）。 */
export function respRateFromY(y: number): number {
  if (y <= RESP_CURVE_BOTTOM_Y) {
    return Math.max(RESP_RATE_MIN, Math.min(RESP_RATE_MAX, bpValueFromY(y)));
  }
  const ratio = Math.max(0, Math.min(1, (y - RESP_CURVE_BOTTOM_Y) / RESP_LOW_SPAN));
  const v = RESP_SCALE_MIN - ratio * (RESP_SCALE_MIN - RESP_RATE_MIN);
  return Math.max(RESP_RATE_MIN, Math.min(RESP_RATE_MAX, Math.round(v)));
}
