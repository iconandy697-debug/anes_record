// frontend/src/components/TimelineChart.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PAGE_MINUTES,
  REM_GAP,
  REM_MAX_LINES,
  REM_MIN_H,
  REM_LINE_H,
  STEP_MIN,
  TIME_H,
  clipToWindow,
  elapsedMinuteFromClock,
  getMedSegments,
  withSegments,
  dedupeVitals,
  withIntervalVitalsDisplay,
  inWindow,
  isBreathInsideVentRange,
  isIntervalMed,
  normalizeCustomMonitors,
  pageWindow,
  formatOffsetClock,
  extubationMinute,
  formatFreeNoteRemark,
  freeNoteSequenceMap,
  ORDERED_MILESTONE_TYPES,
  layoutRemarks,
  type BolusMedication,
  type ContinuousMedication,
  type CustomMonitorItem,
  type FluidItem,
  type MedicationItem,
  type MedSegment,
  type Page1Data,
} from '../utils/recordUtils';
import { findInfusionRateRules, findVasoactiveRule } from '../utils/infusionRateCalc';
import { isOxygenInhalation, splitDoseText } from '../utils/doseUnit';
import {
  CUSTOM_MONITOR_ROW_COUNT,
  CUSTOM_MONITOR_ROW_H,
  CUSTOM_MONITOR_TOP_Y,
  FLUID_ROW_H,
  GRID_W,
  GRID_X,
  INFUSION_ROW_COUNT,
  INFUSION_Y,
  LABEL_FONT_FAMILY,
  LABEL_FONT_SIZE,
  LABEL_FONT_WEIGHT,
  LEFT_COL_W,
  MED_ROW_COUNT,
  MED_ROW_H,
  MED_Y,
  MON_CHART_TOP_Y,
  MON_H,
  MON_Y,
  OP_H,
  OP_Y,
  OUT_ROW_H,
  OUT_Y,
  REM_TEXT_W,
  REM_TEXT_X,
  REM_Y,
  ROW_TEXT_DY,
  TRANSFUSION_ROW_COUNT,
  TRANSFUSION_Y,
  TX_H,
  TX_Y,
  VB_W,
  FIXED_FLUID_LANES,
  FIXED_MED_LANES,
  FIXED_TRANSFUSION_LANES,
  EVENT_LEGEND_LABELS,
  isEventLegendKey,
  isVitalMarkerKey,
  type EventLegendKey,
  type FixedLaneDef,
  type VitalMarkerKey,
  type VitalMarkerPlacement,
} from '../constants/timelineLayout';
import {
  bpValueFromY,
  estimateLabelWidth,
  fitLabelProps,
  getCenteredTrackLabelX,
  matchLaneIndex,
  minuteFromSvgX,
  RESP_PLACE_BOTTOM_Y,
  RESP_PLACE_TOP_Y,
  respRateFromY,
  xFromMinute,
  yFromRespRate,
} from '../utils/timelineGeometry';
import {
  useTimelineRangeDrag,
  type CreateLaneTarget,
  type RangeBounds,
  type RangeDragKind,
} from '../hooks/useTimelineRangeDrag';
import { MAX_MINUTES } from '../constants/record';
import { DraggableRangeTrack } from './DraggableRangeTrack';
import TimelineGridLayer from './timeline/TimelineGridLayer';
import TimelineVitalLayer from './timeline/TimelineVitalLayer';
import VitalSymbol from './timeline/VitalSymbol';

// 出量数值展示：单位 ml 已移到行标签「出血量(ml)/尿量(ml)」，数值本体不再重复带单位。
// 只去掉尾部 ml（含空格、忽略大小写）；数据源 valueText 与编辑浮层仍保留原值供汇总使用。
function stripOutputMl(text: string): string {
  return String(text ?? '').replace(/\s*ml\s*$/i, '').trim();
}

// 同一泳道内裁掉与 [startMin, endMin) 重叠的旧段，必要时一分为二，保证线段不重叠
function carveSegments(segs: MedSegment[], startMin: number, endMin: number): MedSegment[] {
  const out: MedSegment[] = [];
  for (const seg of segs) {
    if (seg.endMin <= startMin || seg.startMin >= endMin) {
      out.push(seg);
      continue;
    }
    if (seg.startMin < startMin) out.push({ ...seg, endMin: startMin });
    if (seg.endMin > endMin) out.push({ ...seg, startMin: endMin });
  }
  return out.sort((a, b) => a.startMin - b.startMin);
}

// 血管活性药：泳道标签显示配置卡算出的浓度，线段显示配置卡算出的泵速。
// 判定只依赖药名规则，老记录没有 targetDose 也按同一口径显示；非血管活性药维持原样。
function isVasoactiveMed(med: MedicationItem): boolean {
  return isIntervalMed(med) && !!findVasoactiveRule(med.name);
}

function medLaneLabel(med: ContinuousMedication): string {
  const cleanName = (med.name || '').replace(/\s*\(.*?\)\s*$/, '');
  return `${cleanName}${med.concentration ? ` ${med.concentration}` : ''}`;
}

// 首量倒计时提醒：命中 loading 规则且有输注时长区间的药（如右美托咪定），
// 仅对第一时段描记，紧贴在首量横线右端（更显眼）。倒计时按实际输注时长走，
// mm:ss 每秒递减，归零后保持 00:00；一旦提交了维持段，计时徽标立即消失。不显示任何其他文字。
type LoadingTimerState = { label: string; color: string };
function loadingTimerState(
  elapsed: number,
  range: { min: number; max: number }
): LoadingTimerState {
  const remaining = Math.max(0, range.min - Math.max(0, elapsed));
  const secs = Math.round(remaining * 60);
  const mm = Math.floor(secs / 60);
  const ss = secs % 60;
  const label = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return { label, color: remaining <= 0 ? '#b91c1c' : '#1d4ed8' };
}

// 命中首量方案（如右美托咪定）的药物：只对第一时段显示计时提醒
function loadingRuleForMed(med: MedicationItem) {
  return findInfusionRateRules(med.name).find((r) => r.kind === 'loading' && r.durationRange);
}

// 是否已提交维持段：同一用药记录存在首量之后的后续时段即视为维持已开始。
// 维持确定后首量倒计时应自动消失，这里作为统一判定供渲染与每秒刷新共用。
function hasMaintenanceStarted(med: MedicationItem): boolean {
  return isIntervalMed(med) && getMedSegments(med).length > 1;
}

// 首量倒计时：紧贴首量横线右端的紧凑徽标（屏幕显示，不打印）。
// endX 为首量线段右端，徽标左缘贴住线段右端 + 4px；靠近右边界时收敛在网格内。
function LoadingTimerBadge({
  endX,
  y,
  state,
}: {
  endX: number;
  y: number;
  state: LoadingTimerState;
}) {
  const w = estimateLabelWidth(state.label) + 12;
  const bx = Math.min(Math.max(GRID_X, endX + 4), GRID_X + GRID_W - w);
  return (
    <g className="no-print" style={{ pointerEvents: 'none' }}>
      <rect x={bx} y={y - 7} width={w} height={14} rx={3} fill="#ffffff" stroke={state.color} strokeWidth={1} />
      <text x={bx + w / 2} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={600} fill={state.color}>
        {state.label}
      </text>
    </g>
  );
}

// 线段文字只保留泵速数值，不再显示 ml/h 单位；空值给可点击占位符，方便点线段回填。
function segmentDoseLabel(med: MedicationItem, seg: MedSegment): string {
  const { value } = splitDoseText((seg.doseText || '').trim());
  const baseLabel = value ? value : isVasoactiveMed(med) ? '+泵速' : '+速率';
  // 氧气吸入：线段上同时显示氧流量与氧浓度，如「2(50%)」；末时段未单独填浓度时回退到记录级氧浓度。
  if (isOxygenInhalation(med.name)) {
    const rawConc =
      seg.oxygenConcentration !== undefined
        ? seg.oxygenConcentration
        : (med as { oxygenConcentration?: string }).oxygenConcentration;
    const concValue = splitDoseText((rawConc || '').trim()).value;
    return concValue ? `${baseLabel}(${concValue}%)` : baseLabel;
  }
  return baseLabel;
}

// 备用行按「药品名称」归组：去掉尾部括号（浓度 / 规格）后比较，大小写与空格不敏感。
// 同一药名的所有记录（多次录入 / 拖拽产生）都归到同一行，不再各开一行。
// 空白行拖拽新建的记录此时还没有药名：不能按空名归组，否则所有空白行拖出的线段都会
// 并到第一条无名记录所在行（其他空白行看起来拖不出线），改按记录 id 区分。
function medLaneKey(med: MedicationItem): string {
  const name = (med.name || '')
    .trim()
    .replace(/\s*\(.*?\)\s*$/, '')
    .toLowerCase();
  return name || `__unnamed__:${med.id}`;
}

// 返回「药名 -> 备用行索引」映射。优先沿用该药名下已有记录携带的 laneIndex（拖拽定位结果），
// 否则按首次出现顺序分配空行；laneIndexForMed 与 medLanes 共用此映射，保证裁段与渲染一致。
function spareLaneByDrug(meds: MedicationItem[]): Map<string, number> {
  const groups = new Map<string, number>(); // key -> 首次出现者携带的 preferred laneIndex
  for (const med of meds) {
    if (!isIntervalMed(med)) continue;
    if (matchLaneIndex(med.name, FIXED_MED_LANES) >= 0) continue;
    const key = medLaneKey(med);
    if (groups.has(key)) continue;
    const preferred =
      typeof med.laneIndex === 'number' &&
      med.laneIndex >= FIXED_MED_LANES.length &&
      med.laneIndex < MED_ROW_COUNT
        ? med.laneIndex
        : -1;
    groups.set(key, preferred);
  }
  const map = new Map<string, number>();
  const used = new Set<number>();
  for (const [key, preferred] of groups) {
    if (preferred >= 0 && !used.has(preferred)) {
      map.set(key, preferred);
      used.add(preferred);
    }
  }
  let spare = FIXED_MED_LANES.length;
  for (const [key] of groups) {
    if (map.has(key)) continue;
    while (spare < MED_ROW_COUNT && used.has(spare)) spare += 1;
    if (spare >= MED_ROW_COUNT) break;
    map.set(key, spare);
    used.add(spare);
  }
  return map;
}

// 与下方 medLanes 的归行规则保持一致：固定行按药名匹配，备用行按药名归组（同药名同一行）
function laneIndexForMed(med: MedicationItem, meds: MedicationItem[]): number {
  const fixed = matchLaneIndex(med.name, FIXED_MED_LANES);
  if (fixed >= 0) return fixed;
  return spareLaneByDrug(meds).get(medLaneKey(med)) ?? FIXED_MED_LANES.length;
}

function fluidSource(f: FluidItem): 'infusion' | 'transfusion' {
  return f.category === 'transfusion' || f.category === 'plasma' ? 'transfusion' : 'infusion';
}

function laneIndexForFluid(
  fld: FluidItem,
  fluids: FluidItem[],
  source: 'infusion' | 'transfusion'
): number {
  const defs = source === 'infusion' ? FIXED_FLUID_LANES : FIXED_TRANSFUSION_LANES;
  const fixed = matchLaneIndex(fld.name, defs);
  if (fixed >= 0) return fixed;
  if (typeof fld.laneIndex === 'number') return fld.laneIndex;
  const leftovers = fluids
    .filter((f) => fluidSource(f) === source)
    .filter((f) => matchLaneIndex(f.name, defs) < 0);
  return defs.length + Math.max(0, leftovers.findIndex((f) => f.id === fld.id));
}

// keep 指明正在编辑的段（按段序号，而不是对象引用）：getMedSegments 每次都会复制对象，
// 用引用比对会漏掉正在编辑的段，导致整条线段被裁掉。
function carveMedLane(
  meds: MedicationItem[],
  laneIdx: number,
  startMin: number,
  endMin: number,
  keep?: { medId: string; segIdx: number }
): MedicationItem[] {
  return meds.flatMap((m) => {
    if (!isIntervalMed(m) || laneIndexForMed(m, meds) !== laneIdx) return [m];
    const segs = getMedSegments(m);
    const keepIdx = keep && keep.medId === m.id ? keep.segIdx : -1;
    const keptSeg = keepIdx >= 0 ? segs[keepIdx] : undefined;
    const others = keptSeg ? segs.filter((_, i) => i !== keepIdx) : segs;
    const retained = keptSeg ? [keptSeg] : [];
    const next = [...carveSegments(others, startMin, endMin), ...retained].sort(
      (a, b) => a.startMin - b.startMin
    );
    return next.length > 0 ? [withSegments(m, next)] : [];
  });
}

function carveFluidLane(
  fluids: FluidItem[],
  laneIdx: number,
  startMin: number,
  endMin: number,
  source: 'infusion' | 'transfusion',
  keepId?: string
): FluidItem[] {
  return fluids.flatMap((f) => {
    if (
      fluidSource(f) !== source ||
      laneIndexForFluid(f, fluids, source) !== laneIdx ||
      f.id === keepId
    ) {
      return [f];
    }
    const segs = carveSegments(
      [{ startMin: f.startMin, endMin: f.endMin, doseText: f.doseText }],
      startMin,
      endMin
    );
    return segs.map((sg, i) =>
      i === 0
        ? { ...f, startMin: sg.startMin, endMin: sg.endMin }
        : {
            ...f,
            id: `${f.id}-split-${Date.now()}-${i}`,
            startMin: sg.startMin,
            endMin: sg.endMin,
          }
    );
  });
}

// 拖动已有段时的可占用空隙：左侧最近段的末尾 ~ 右侧最近段的起点。
// 拖动时只约束被拖段本身，相邻段的起止一概不动。
function freeGapForMed(
  meds: MedicationItem[],
  itemId: string,
  segIdx: number,
  originStart: number,
  originEnd: number
): RangeBounds {
  let minStart = 0;
  let maxEnd = MAX_MINUTES;
  const self = meds.find((m) => m.id === itemId);
  const laneIdx = self ? laneIndexForMed(self, meds) : -1;
  for (const m of meds) {
    if (!isIntervalMed(m) || laneIndexForMed(m, meds) !== laneIdx) continue;
    getMedSegments(m).forEach((sg, idx) => {
      if (m.id === itemId && idx === segIdx) return;
      if (sg.endMin <= originStart) minStart = Math.max(minStart, sg.endMin);
      if (sg.startMin >= originEnd) maxEnd = Math.min(maxEnd, sg.startMin);
    });
  }
  return { minStart, maxEnd };
}

function freeGapForFluid(
  fluids: FluidItem[],
  itemId: string,
  source: 'infusion' | 'transfusion'
): RangeBounds {
  const target = fluids.find((f) => f.id === itemId);
  if (!target) return { minStart: 0, maxEnd: MAX_MINUTES };
  const laneIdx = laneIndexForFluid(target, fluids, source);
  let minStart = 0;
  let maxEnd = MAX_MINUTES;
  for (const f of fluids) {
    if (f.id === itemId || fluidSource(f) !== source) continue;
    if (laneIndexForFluid(f, fluids, source) !== laneIdx) continue;
    if (f.endMin <= target.startMin) minStart = Math.max(minStart, f.endMin);
    if (f.startMin >= target.endMin) maxEnd = Math.min(maxEnd, f.startMin);
  }
  return { minStart, maxEnd };
}

export interface TimelineChartProps {
  pageIndex: number;
  startTime: string;
  timeline: Page1Data['timeline'];
  bolusMedications: BolusMedication[];
  isActivePage: boolean;
  onGridClickMinute: (snappedMin: number) => void;
  onUpdateMedications?: (nextMedications: MedicationItem[]) => void;
  onUpdateFluids?: (nextFluids: FluidItem[]) => void;
  /** 更新自定义监测行（PEEP 下方两行空白监测行）：项目名称与各时间点数值 */
  onUpdateCustomMonitors?: (nextCustomMonitors: CustomMonitorItem[]) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
  /** 拖拽画线 / 拖动已有横线过程中实时同步起止分钟到录入面板 */
  onRangePreview?: (payload: {
    source: 'med' | 'infusion' | 'transfusion';
    itemId: string;
    segIndex?: number;
    startMin: number;
    endMin: number;
    isCreate: boolean;
  }) => void;
  /** 拖拽新建线段后通知外层跳转到录入面板补充具体数据 */
  onSegmentDrawn?: (payload: {
    source: 'med' | 'infusion' | 'transfusion';
    drugName: string;
    startMin: number;
    endMin: number;
    itemId: string;
  }) => void;
  /** 点击已有线段：跳转到录入面板的对应记录 */
  onSegmentClick?: (payload: {
    source: 'med' | 'infusion' | 'transfusion';
    itemId: string;
    segIndex?: number;
  }) => void;
  /** 点击「治疗序号」行：在点击分钟新增一个治疗序号并跳到用药面板补录 */
  onTreatmentSeqClick?: (snappedMin: number) => void;
  /** 点击「已存在的治疗序号」圈：跳到用药面板并定位该时刻的推注记录 */
  onExistingSeqClick?: (atMin: number) => void;
  /** 拖拽「治疗序号」圈：把 fromMin 时刻的全部推注记录移到 toMin（序号随 atMin 派生，整体搬迁） */
  onMoveTreatmentSeq?: (fromMin: number, toMin: number) => void;
  /** 点击「操作标记」行空白处：在点击分钟新增事件标记并跳到事件面板补录 */
  onOpMarkClick?: (snappedMin: number) => void;
  /** 点击「已存在的操作标记」：跳到事件面板并定位该条事件（同分钟多事件按 id 精确匹配） */
  onExistingOpClick?: (min: number, id?: string) => void;
  /** 拖拽「操作标记」：按 id 只移动该条事件；自主呼吸另传 respRate 同步改高度，返回是否写入成功 */
  onMoveOp?: (
    fromMin: number,
    toMin: number,
    payload?: { id?: string; respRate?: number }
  ) => boolean;
  /** 点击备注栏治疗序号 / 用药行：不弹就地编辑框，直接跳到录入面板-用药并定位该条记录 */
  onRemarkSeqClick?: (edit: NonNullable<import('../types/record').RemarkLine['edit']>) => void;
  /** 点击出量区数值（出血量/尿量）：不弹就地浮层，直接跳到录入面板-出入量并回填该条记录进入编辑态 */
  onOutputJump?: (payload: {
    label: '出血量' | '尿量';
    id: string;
    atMin: number;
    segmentValue: string;
    partIndex: number | null;
    originalValueText: string;
  }) => void;
  /** 点击出量区行标签或整行空白（出血量/尿量）：按点击横坐标换算分钟，跳到录入面板-出入量-对应录入项 */
  onOutputLabelClick?: (label: '出血量' | '尿量', atMin: number) => void;
  /** 选中图例标记后在曲线区点击落点：按坐标反推时间与数值，同步录入面板 */
  onPlaceVitalMarker?: (payload: { kind: VitalMarkerKey; min: number; value: number }) => void;
  /** 选中事件图例后点击：按 x 吸附分钟，自主呼吸另按 y 反推呼吸次数；返回是否写入成功 */
  onPlaceEventMarker?: (payload: {
    key: EventLegendKey;
    min: number;
    respRate?: number;
    value?: number;
  }) => boolean;
  /** 机械通气画笔：在曲线区横向拖拽画出一条等高 ~~~ 线，只记录起止分钟与通气频率 f */
  onPlaceVentRange?: (payload: {
    startMin: number;
    endMin: number;
    frequency: number;
  }) => boolean;
  /** 拖动已有机械通气线两端调整起止分钟（通气频率 f 不变） */
  onResizeVentRange?: (payload: { id: string; startMin: number; endMin: number }) => boolean;
  /** 上下拖动已有机械通气线调整通气频率 f（区间起止不变） */
  onMoveVentFrequency?: (payload: { id: string; frequency: number }) => boolean;
  /** 删除机械通气区间 */
  onDeleteVentRange?: (payload: { id: string }) => boolean;
  /** 加速模式：连续落点先只画在画布上，释放画笔时一次性批量提交并同步录入面板 */
  onCommitVitalMarkers?: (placements: VitalMarkerPlacement[]) => void;
  /** 点击画布上已描记的体征符号：回填录入面板对应时间点 */
  onVitalSymbolClick?: (payload: { kind: VitalMarkerKey; min: number; value: number }) => void;
  /** 拖动已描记的 v/^/●：锁定原时间点，仅纵向改数值，一次性写回记录 */
  onMoveVitalSymbol?: (payload: {
    kind: VitalMarkerKey;
    fromMin: number;
    toMin: number;
    value: number;
  }) => void;
}

// 版式常量见 constants/timelineLayout，坐标换算见 utils/timelineGeometry。
// 本组件只保留交互状态与图层编排，绘图逻辑与拖拽逻辑分离。
export default function TimelineChart({
  pageIndex,
  startTime,
  timeline,
  bolusMedications,
  isActivePage,
  onGridClickMinute,
  onUpdateMedications,
  onUpdateFluids,
  onUpdateCustomMonitors,
  onNotify,
  onSegmentDrawn,
  onSegmentClick,
  onRangePreview,
  onTreatmentSeqClick,
  onExistingSeqClick,
  onMoveTreatmentSeq,
  onOpMarkClick,
  onExistingOpClick,
  onMoveOp,
  onRemarkSeqClick,
  onOutputJump,
  onOutputLabelClick,
  onPlaceVitalMarker,
  onPlaceEventMarker,
  onPlaceVentRange,
  onResizeVentRange,
  onMoveVentFrequency,
  onDeleteVentRange,
  onCommitVitalMarkers,
  onVitalSymbolClick,
  onMoveVitalSymbol,
}: TimelineChartProps) {
  const { ws, we } = pageWindow(pageIndex);
  const xFromMin = useCallback((minVal: number) => xFromMinute(minVal, ws), [ws]);
  // 出量行点击：按点击横坐标换算成时间轴分钟（与其它画布落点同一口径）。
  const minuteFromClientX = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return ws;
    const svgX = ((clientX - rect.left) / rect.width) * VB_W;
    return minuteFromSvgX(svgX, ws, STEP_MIN);
  };
  // 图例标记「画笔」：选中后可持续在曲线区点击放置该体征符号，
  // 直到再点同一标记 / 切换其他标记 / Esc / 提示条「释放」才结束连续放置。
  const [pendingVitalMarker, setPendingVitalMarker] = useState<VitalMarkerKey | null>(null);
  // 事件图例画笔：与体征画笔互斥，只按 x 吸附分钟，不需要 y 反推数值。
  const [pendingEventMarker, setPendingEventMarker] = useState<EventLegendKey | null>(null);
  // 加速模式：连点期间不触发整页数据写入，只在画布上叠加临时符号；释放时一次提交。
  // 顶部提示条（含加速开关）已移除，ref 保持默认关闭，画笔/落点主逻辑不受影响。
  const fastVitalModeRef = useRef(false);
  const [pendingPlacements, setPendingPlacements] = useState<VitalMarkerPlacement[]>([]);
  const pendingPlacementsRef = useRef<VitalMarkerPlacement[]>([]);
  // 事件落点反馈：短暂停留在点击位置的圆圈 + 标记，解决「数据写进去了但画布看不出变化」。
  const [eventPulse, setEventPulse] = useState<{
    key: EventLegendKey;
    min: number;
    y: number;
    respRate?: number;
    id: number;
  } | null>(null);
  const pulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showEventPulse = useCallback(
    (key: EventLegendKey, min: number, y: number, respRate?: number) => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      setEventPulse({ key, min, y, respRate, id: Date.now() });
      pulseTimerRef.current = setTimeout(() => setEventPulse(null), 2600);
    },
    []
  );
  useEffect(
    () => () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    },
    []
  );
  const commitRef = useRef(onCommitVitalMarkers);
  useEffect(() => {
    commitRef.current = onCommitVitalMarkers;
  }, [onCommitVitalMarkers]);

  const flushPendingPlacements = useCallback(() => {
    const list = pendingPlacementsRef.current;
    if (!list.length) return;
    pendingPlacementsRef.current = [];
    setPendingPlacements([]);
    commitRef.current?.(list);
  }, []);

  const releaseMarker = useCallback(() => {
    flushPendingPlacements();
    setPendingVitalMarker(null);
    setPendingEventMarker(null);
  }, [flushPendingPlacements]);

  useEffect(() => {
    if (!pendingVitalMarker && !pendingEventMarker) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') releaseMarker();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pendingVitalMarker, pendingEventMarker, releaseMarker]);

  // 翻页时把当前页的暂存点提交，避免带进另一个时间窗口。
  useEffect(() => {
    flushPendingPlacements();
  }, [pageIndex, flushPendingPlacements]);
  const [nowMin, setNowMin] = useState(() => elapsedMinuteFromClock(startTime));
  // 当前时间红线随系统时钟持续延伸（「@ 送恢复室」后自动补记仍继续至达标并保持，红线同步前进）
  const redLineNowMin = nowMin;
  // 真实时钟锚点：首量倒计时按 epoch 毫秒推进，记录起点晚于当前时刻时也不会停住
  const [liveClock, setLiveClock] = useState(() => Date.now());
  // 需要每秒刷新的两类段：传统 running 段；首量结束时间已固定、右侧倒计时尚未走完的段。
  const hasRunningSeg = useMemo(
    () =>
      (timeline.medications || []).some((m) => {
        if (!isIntervalMed(m)) return false;
        const segs = getMedSegments(m);
        // 维持段已提交：首量倒计时已消失，无需继续每秒刷新
        if (hasMaintenanceStarted(m)) {
          return segs.some((s) => s.running === true);
        }
        if (segs.some((s) => s.running === true)) return true;
        const rule = loadingRuleForMed(m);
        const first = segs[0];
        if (!rule?.durationRange || !first || typeof first.runningStartedAt !== 'number') return false;
        const span = Math.max(1, first.endMin - first.startMin);
        const duration =
          rule.durationRange.max !== undefined
            ? Math.min(rule.durationRange.max, Math.max(rule.durationRange.min, span))
            : Math.max(rule.durationRange.min, span);
        return liveClock < first.runningStartedAt + duration * 60000;
      }),
    [timeline.medications, liveClock]
  );
  useEffect(() => {
    if (!hasRunningSeg) return;
    const tick = () => {
      const now = Date.now();
      setLiveClock(now);
      setNowMin(elapsedMinuteFromClock(startTime, new Date(now)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [startTime, hasRunningSeg]);
  // 当前时间进度线独立按秒推进：即使没有计时中的用药段，也实时反映此刻对应分钟
  useEffect(() => {
    if (!isActivePage) return;
    const tick = () => setNowMin(elapsedMinuteFromClock(startTime));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [isActivePage, startTime]);
  const svgRef = useRef<SVGSVGElement | null>(null);
  // 拖拽后浏览器会补发一次 click，必须吞掉，否则会被当成格点点击或线段点击。
  // 用时间窗而非布尔值：若指针在 SVG 外松开、根本没有 click 补发，标志也不会残留到下一次点击。
  const suppressClickUntilRef = useRef(0);
  // 治疗序号圈拖拽状态：fromMin 为被拖序号原时刻，previewMin 为当前预览落点。
  // 序号按 atMin 分组派生，拖拽只改落点预览，松手后由外层整体搬迁推注记录。
  const [seqDrag, setSeqDrag] = useState<{
    fromMin: number;
    previewMin: number;
    pointerId: number;
  } | null>(null);
  // 操作标记拖拽状态：按事件 id 精确跟踪，同分钟多事件互不连带。
  // 自主呼吸（isBreath）时间锁定，previewMin 始终等于 fromMin，只随鼠标 y 改 previewRespRate；
  // 其余事件只改 previewMin（横向改时刻）。
  const [opDrag, setOpDrag] = useState<{
    id: string;
    fromMin: number;
    previewMin: number;
    pointerId: number;
    isBreath: boolean;
    fromRespRate: number;
    previewRespRate: number;
    startClientY: number;
  } | null>(null);
  // 机械通气拖拽画线：按下处的通气频率 f（value）在整段区间内不变，横向拖动决定起止分钟。
  const [ventDrag, setVentDrag] = useState<{
    pointerId: number;
    startMin: number;
    previewMin: number;
    value: number;
  } | null>(null);
  // 自定义监测行（PEEP 下方两行空白监测行）：归一为固定两行；画布内点击名称/数值格打开浮层输入框
  const customMonitors = useMemo(
    () => normalizeCustomMonitors(timeline.customMonitors),
    [timeline.customMonitors]
  );
  const [customEdit, setCustomEdit] = useState<
    | { kind: 'name'; slot: number; draft: string }
    | { kind: 'value'; slot: number; min: number; draft: string }
    | null
  >(null);
  const customEditDoneRef = useRef(false);
  const openCustomNameEdit = (slot: number) => {
    if (!isActivePage || !onUpdateCustomMonitors) return;
    customEditDoneRef.current = false;
    setCustomEdit({ kind: 'name', slot, draft: customMonitors[slot]?.name ?? '' });
  };
  const openCustomValueEdit = (slot: number, min: number) => {
    if (!isActivePage || !onUpdateCustomMonitors) return;
    customEditDoneRef.current = false;
    setCustomEdit({
      kind: 'value',
      slot,
      min,
      draft: customMonitors[slot]?.points.find((p) => p.min === min)?.value ?? '',
    });
  };
  const commitCustomEdit = (cancel = false) => {
    if (customEditDoneRef.current) return;
    customEditDoneRef.current = true;
    const edit = customEdit;
    setCustomEdit(null);
    if (!edit || cancel || !onUpdateCustomMonitors) return;
    const next = customMonitors.map((m) => ({ ...m, points: [...m.points] }));
    const text = edit.draft.trim();
    if (edit.kind === 'name') {
      if (text === next[edit.slot].name) return;
      next[edit.slot] = { ...next[edit.slot], name: text.slice(0, 20) };
    } else {
      const points = next[edit.slot].points.filter((p) => p.min !== edit.min);
      if (text) points.push({ min: edit.min, value: text.slice(0, 16) });
      next[edit.slot] = {
        ...next[edit.slot],
        points: points.sort((a, b) => a.min - b.min),
      };
    }
    onUpdateCustomMonitors(next);
  };
  const pageRemarksText = useMemo(() => {
    if (pageIndex === 0) return timeline.remarks || '';
    return (Array.isArray(timeline.remarksByPage) ? timeline.remarksByPage[pageIndex] : '') || '';
  }, [pageIndex, timeline.remarks, timeline.remarksByPage]);

  // 操作标记行 @ 自由备注：序号按全单 @ 标记时刻升序编号（1、2、3…）
  const freeNoteSeqById = useMemo(
    () => freeNoteSequenceMap(timeline.events || []),
    [timeline.events]
  );

  // 操作标记行 @ 自由备注：文字内容按所在页追加到备注区，格式「@序号 内容」
  const freeNoteRemarkText = useMemo(
    () =>
      (timeline.events || [])
        .filter((ev) => ev.type === 'free_note' && inWindow(ev.min, ws, we))
        .slice()
        .sort((a, b) => a.min - b.min)
        .map((ev) => formatFreeNoteRemark(ev, freeNoteSeqById.get(ev.id) ?? 1))
        .filter(Boolean)
        .join('\n'),
    [timeline.events, freeNoteSeqById, ws, we]
  );
  const remarksForLayout = useMemo(
    () => [pageRemarksText.trim(), freeNoteRemarkText].filter(Boolean).join('\n'),
    [pageRemarksText, freeNoteRemarkText]
  );

  const pageBolus = useMemo(
    () => bolusMedications.filter((bm) => inWindow(bm.atMin, ws, we)),
    [bolusMedications, ws, we]
  );

  const remLayout = useMemo(
    () =>
      layoutRemarks({
        bolus: pageBolus,
        remarks: remarksForLayout,
        maxWidth: REM_TEXT_W,
      }),
    [pageBolus, remarksForLayout]
  );

  // 目标 SVG 总高固定，保证打印始终一页 A4；备注区填充剩余高度。
  // 这样列宽/行高调整不会改变整页高度。
  // 行高由 20 改为 17（与时间格列宽相等，方格）：用药/输液/输血/出量/监测子行省出的高度
  // 用于监测曲线区增加行数（20 行 → 28 行）；本次再把曲线区最上面 4 行（300~380）
  // 改为用药备用行 2 行 + PEEP 下方空白行 2 行，曲线区回到 24 行（每行 10mmHg，量程 0~240）。
  // 目标总高保持 1060，备注区仍有 149px，页面表头与 A4 打印高度不变。
  const TARGET_VB_H = 1060;
  const REM_H = Math.max(remLayout.height, TARGET_VB_H - REM_Y);
  const VB_H = REM_Y + REM_H;
  const numCols = PAGE_MINUTES / STEP_MIN;

  // 统一把拖拽的起止分钟同步给录入面板（拖动过程实时 + 松手提交兜底）
  const emitRangePreview = (payload: {
    kind: RangeDragKind;
    itemId: string;
    segIndex?: number;
    startMin: number;
    endMin: number;
    createTarget?: CreateLaneTarget;
  }) => {
    if (!isActivePage || !onRangePreview) return;
    const { kind, itemId, segIndex, startMin, endMin, createTarget } = payload;
    const isCreate = kind === 'create-med' || kind === 'create-fluid';
    const source =
      kind === 'create-med' || kind === 'med-segment' || kind === 'med-move'
        ? 'med'
        : createTarget?.source === 'transfusion'
          ? 'transfusion'
          : (() => {
              const fld = (timeline.fluids || []).find((f) => f.id === itemId);
              return fld ? fluidSource(fld) : 'infusion';
            })();
    onRangePreview({ source, itemId, segIndex, startMin, endMin, isCreate });
  };

  const { dragState, startRangeDrag } = useTimelineRangeDrag({
    svgRef,
    viewBoxW: VB_W,
    gridX: GRID_X,
    gridW: GRID_W,
    windowStartMin: ws,
    // 线段描记按鼠标点击的分钟定位，不吸附到 0/5/10 的 5 分钟格点
    defaultStep: 1,
    onPreviewRange: emitRangePreview,
    onCommitRange: ({ kind, itemId, segIndex, startMin, endMin, createTarget }) => {
      // 拖动线段后浏览器补发的 click 不应被当成新的格点/线段点击
      suppressClickUntilRef.current = Date.now() + 400;
      const timeLabel = `${formatOffsetClock(startTime, startMin)} - ${formatOffsetClock(startTime, endMin)}`;
      const meds = timeline.medications || [];
      const fluids = timeline.fluids || [];
      if (kind === 'fluid' || kind === 'fluid-move') {
        if (!onUpdateFluids) return;
        const target = fluids.find((f) => f.id === itemId);
        if (!target) return;
        // 拖动已有区间只改它自己；边界已在拖拽过程中限制在相邻段空隙内，不再裁剪其他段
        onUpdateFluids(
          fluids.map((f) => (f.id === itemId ? { ...f, startMin, endMin } : f))
        );
        emitRangePreview({ kind, itemId, startMin, endMin });
        onNotify?.(`已更新区间为 ${timeLabel}`);
      } else if (
        (kind === 'med-segment' || kind === 'med-move') &&
        typeof segIndex === 'number' &&
        onUpdateMedications
      ) {
        const target = meds.find((m) => m.id === itemId && isIntervalMed(m));
        if (!target) return;
        // 只更新正在拖的这一段；相邻段保持不动，drv 时已用空隙约束避免重叠
        const updated = meds.map((m) => {
          if (m.id !== itemId || !isIntervalMed(m)) return m;
          return withSegments(
            m,
            getMedSegments(m).map((sg, idx) =>
              idx === segIndex ? { ...sg, startMin, endMin } : sg
            )
          );
        });
        onUpdateMedications(updated);
        emitRangePreview({ kind, itemId, segIndex, startMin, endMin });
        onNotify?.(`已更新时段为 ${timeLabel}`);
      } else if (kind === 'create-med' && onUpdateMedications && createTarget) {
        // 吞掉拖拽后补发的 click：单击场景下面已手动调用 onGridClickMinute，不能重复触发
                // 单击（起止相同）透传为在格子里录入体征
        if (startMin === endMin) {
          onGridClickMinute(startMin);
          return;
        }
        const carved = carveMedLane(meds, createTarget.laneIndex, startMin, endMin);
        const newMed: ContinuousMedication = {
          id: `med-drag-${Date.now()}`,
          name: createTarget.drugName,
          type: 'continuous',
          segments: [{ startMin, endMin, doseText: '' }],
          startMin,
          endMin,
          doseText: '',
          laneIndex: createTarget.laneIndex,
        };
        onUpdateMedications([...carved, newMed]);
        onSegmentDrawn?.({
          source: 'med',
          drugName: createTarget.drugName,
          startMin,
          endMin,
          itemId: newMed.id,
        });
        onNotify?.(
          createTarget.drugName
            ? `已在${createTarget.drugName}行标记 ${timeLabel}，请在右侧录入速率`
            : `已在空白行标记 ${timeLabel}，请在右侧录入药名和速率`
        );
      } else if (kind === 'create-fluid' && onUpdateFluids && createTarget) {
                if (startMin === endMin) {
          onGridClickMinute(startMin);
          return;
        }
        const newFluid: FluidItem = {
          id: `fld-drag-${Date.now()}`,
          name: createTarget.drugName,
          category: createTarget.source === 'transfusion' ? 'transfusion' : 'infusion',
          startMin,
          endMin,
          doseText: '',
          laneIndex: createTarget.laneIndex,
        };
        const source = fluidSource(newFluid);
        const carved = carveFluidLane(fluids, createTarget.laneIndex, startMin, endMin, source);
        onUpdateFluids([...carved, newFluid]);
        onSegmentDrawn?.({
          source: createTarget.source === 'transfusion' ? 'transfusion' : 'infusion',
          drugName: createTarget.drugName,
          startMin,
          endMin,
          itemId: newFluid.id,
        });
        onNotify?.(
          createTarget.drugName
            ? `已在${createTarget.drugName}行标记 ${timeLabel}，请在右侧录入剂量`
            : `已在空白行标记 ${timeLabel}，请在右侧录入液体名称和剂量`
        );
      }
    },
    // 已有线段「轻点」跳转：pointerdown 的 preventDefault 抑制了原生 click，
    // 这里在 pointerup 主动补发一次跳转（med/infusion/transfusion 三类线段）。
    onTapNoMove: ({ kind, itemId, segIndex }) => {
      if (!isActivePage || Date.now() < suppressClickUntilRef.current) return;
      // 抑制紧随其后可能补发的 click，避免同一次轻点跳转两次
      suppressClickUntilRef.current = Date.now() + 400;
      const source =
        kind === 'med-segment' || kind === 'med-move'
          ? 'med'
          : (() => {
              const fld = (timeline.fluids || []).find((f) => f.id === itemId);
              return fld ? fluidSource(fld) : 'infusion';
            })();
      onSegmentClick?.({ source, itemId, segIndex });
    },
  });

  // 屏幕横坐标 → 按鼠标位置取整到分钟（线段描记起点用）
  const minuteFromClient = useCallback(
    (clientX: number) => {
      const svgEl = svgRef.current;
      if (!svgEl) return ws;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width) return ws;
      const svgX = ((clientX - rect.left) / rect.width) * VB_W;
      return minuteFromSvgX(svgX, ws, 1);
    },
    [svgRef, ws]
  );

  // 序号圈拖拽按 1 分钟吸附（序号可落在任意分钟）
  const seqMinuteFromClient = useCallback(
    (clientX: number) => {
      const svgEl = svgRef.current;
      if (!svgEl) return ws;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width) return ws;
      const svgX = ((clientX - rect.left) / rect.width) * VB_W;
      return minuteFromSvgX(svgX, ws, 1);
    },
    [svgRef, ws]
  );

  // 屏幕纵坐标 → 自主呼吸次数（拖拽中实时换算，与左侧刻度同源）
  const respRateFromClient = useCallback(
    (clientY: number) => {
      const svgEl = svgRef.current;
      if (!svgEl) return 16;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.height) return 16;
      const svgY = ((clientY - rect.top) / rect.height) * VB_H;
      return respRateFromY(svgY);
    },
    [svgRef, VB_H]
  );

  // 机械通气横向拖拽：按 5 分钟采样格吸附
  const ventMinuteFromClient = useCallback(
    (clientX: number) => {
      const svgEl = svgRef.current;
      if (!svgEl) return ws;
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width) return ws;
      const svgX = ((clientX - rect.left) / rect.width) * VB_W;
      return minuteFromSvgX(svgX, ws, STEP_MIN);
    },
    [svgRef, ws]
  );

  // 机械通气拖拽期间的全局 move/up 监听：横向预览区间，松手提交整段通气区间。
  useEffect(() => {
    if (!ventDrag) return;
    const handleMove = (e: PointerEvent) => {
      if (e.pointerId !== ventDrag.pointerId) return;
      const next = ventMinuteFromClient(e.clientX);
      setVentDrag((prev) =>
        prev && prev.pointerId === e.pointerId ? { ...prev, previewMin: next } : prev
      );
    };
    const handleUp = (e: PointerEvent) => {
      if (e.pointerId !== ventDrag.pointerId) return;
      if (ventDrag.previewMin !== ventDrag.startMin) {
        // 吞掉拖拽后补发的 click，避免再被当成单点落笔
        suppressClickUntilRef.current = Date.now() + 400;
        const from = Math.min(ventDrag.startMin, ventDrag.previewMin);
        const to = Math.max(ventDrag.startMin, ventDrag.previewMin);
        onPlaceVentRange?.({
          startMin: from,
          endMin: to,
          frequency: ventDrag.value,
        });
      }
      setVentDrag(null);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      document.body.classList.remove('range-dragging');
    };
  }, [ventDrag, ventMinuteFromClient, onPlaceVentRange, onNotify]);

  // 治疗序号圈 pointerdown：开始拖拽，捕获指针避免移出后丢失事件。
  const beginSeqDrag = useCallback(
    (e: React.PointerEvent<SVGGElement>, atMin: number) => {
      if (!isActivePage || (!onMoveTreatmentSeq && !onExistingSeqClick)) return;
      e.stopPropagation();
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      document.body.classList.add('range-dragging');
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 忽略不支持 pointerCapture 的环境
      }
      setSeqDrag({ fromMin: atMin, previewMin: atMin, pointerId: e.pointerId });
    },
    [isActivePage, onMoveTreatmentSeq, onExistingSeqClick]
  );

  // 序号拖拽期间的全局 move/up 监听：预览吸附落点，松手提交整体搬迁。
  useEffect(() => {
    if (!seqDrag) return;
    const handleMove = (e: PointerEvent) => {
      if (e.pointerId !== seqDrag.pointerId) return;
      const next = seqMinuteFromClient(e.clientX);
      setSeqDrag((prev) =>
        prev && prev.pointerId === e.pointerId ? { ...prev, previewMin: next } : prev
      );
    };
    const handleUp = (e: PointerEvent) => {
      if (e.pointerId !== seqDrag.pointerId) return;
      // 吞掉拖拽后补发的 click，避免被当成「点击序号行新增序号」
      suppressClickUntilRef.current = Date.now() + 400;
      if (seqDrag.previewMin !== seqDrag.fromMin) {
        onMoveTreatmentSeq?.(seqDrag.fromMin, seqDrag.previewMin);
        onNotify?.(`已移动治疗序号至 ${seqDrag.previewMin} min`);
      } else {
        // 未发生移动：视为点击已存在的序号，跳到用药面板定位该时刻记录
        onExistingSeqClick?.(seqDrag.fromMin);
      }
      setSeqDrag(null);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      document.body.classList.remove('range-dragging');
    };
  }, [seqDrag, seqMinuteFromClient, onMoveTreatmentSeq, onExistingSeqClick, onNotify]);

  // 操作标记 pointerdown：按事件 id 捕获指针，自主呼吸额外记录起始呼吸次数与起始纵坐标。
  const beginOpDrag = useCallback(
    (
      e: React.PointerEvent<SVGGElement>,
      ev: { id: string; min: number; type: string; respRate?: number }
    ) => {
      if (!isActivePage || (!onMoveOp && !onExistingOpClick)) return;
      e.stopPropagation();
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      document.body.classList.add('range-dragging');
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 忽略不支持 pointerCapture 的环境
      }
      const isBreath = ev.type === 'spontaneous_breathing';
      const rate = ev.respRate ?? 16;
      setOpDrag({
        id: ev.id,
        fromMin: ev.min,
        previewMin: ev.min,
        pointerId: e.pointerId,
        isBreath,
        fromRespRate: rate,
        previewRespRate: rate,
        startClientY: e.clientY,
      });
    },
    [isActivePage, onMoveOp, onExistingOpClick]
  );

  // 操作标记拖拽期间的全局 move/up 监听：按 id 预览单条事件落点，松手写回该条。
  // 自主呼吸锁定原时间点：横向位移一律不参与换算，只按纵向位移改呼吸次数。
  useEffect(() => {
    if (!opDrag) return;
    const handleMove = (e: PointerEvent) => {
      if (e.pointerId !== opDrag.pointerId) return;
      if (opDrag.isBreath) {
        // 3px 内的抖动不算拖动，避免点击时误改数值。
        if (Math.abs(e.clientY - opDrag.startClientY) < 3) return;
        setOpDrag((prev) =>
          prev && prev.pointerId === e.pointerId
            ? { ...prev, previewRespRate: respRateFromClient(e.clientY) }
            : prev
        );
        return;
      }
      // 其他操作标记按鼠标位置吸附到 1 分钟，横向改时刻。
      const nextMin = seqMinuteFromClient(e.clientX);
      setOpDrag((prev) =>
        prev && prev.pointerId === e.pointerId ? { ...prev, previewMin: nextMin } : prev
      );
    };
    const handleUp = (e: PointerEvent) => {
      if (e.pointerId !== opDrag.pointerId) return;
      // 吞掉补发 click，避免被当成「点击操作标记行新增事件」
      suppressClickUntilRef.current = Date.now() + 400;
      const changed = opDrag.isBreath
        ? opDrag.previewRespRate !== opDrag.fromRespRate
        : opDrag.previewMin !== opDrag.fromMin;
      if (changed) {
        // 第二个参数是落点分钟：普通操作标记用松手时的预览分钟；自主呼吸时间锁定，仍传起始分钟。
        const moved = onMoveOp?.(
          opDrag.fromMin,
          opDrag.isBreath ? opDrag.fromMin : opDrag.previewMin,
          {
            id: opDrag.id,
            ...(opDrag.isBreath ? { respRate: opDrag.previewRespRate } : {}),
          }
        );
        if (moved !== false) {
          onNotify?.(
            opDrag.isBreath
              ? `已调整自主呼吸为 ${opDrag.previewRespRate} 次/分`
              : `已移动操作标记至 ${opDrag.previewMin} min`
          );
        }
      } else {
        // 原地松手：视为点击该条已存在的操作标记，按 id 跳事件面板定位
        onExistingOpClick?.(opDrag.fromMin, opDrag.id);
      }
      setOpDrag(null);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      document.body.classList.remove('range-dragging');
    };
  }, [
    opDrag,
    seqMinuteFromClient,
    respRateFromClient,
    onMoveOp,
    onExistingOpClick,
    onNotify,
  ]);

  // 点击线段：跳转到录入面板对应记录；拖拽结束的补发 click 由时间窗吞掉
  const handleSegmentClick = useCallback(
    (payload: { source: 'med' | 'infusion' | 'transfusion'; itemId: string; segIndex?: number }) => {
      if (!isActivePage || Date.now() < suppressClickUntilRef.current) return;
      onSegmentClick?.(payload);
    },
    [isActivePage, onSegmentClick]
  );

  // 点击图例的体征/事件标记：切换待放置画笔；再点同一标记或 Esc 释放，点其他标记则换笔继续连续放置。
  const handleLegendMarkerClick = (key: string) => {
    if (!isActivePage) return;
    const vital = isVitalMarkerKey(key);
    const event = isEventLegendKey(key);
    if (!vital && !event) return;
    const current = vital ? pendingVitalMarker : pendingEventMarker;
    const next = current === key ? null : key;
    if (next === null) {
      releaseMarker();
      return;
    }
    // 换笔前先提交上一支画笔的加速暂存点；体征与事件画笔互斥，避免一次点击写两套数据。
    flushPendingPlacements();
    setPendingVitalMarker(vital ? (key as VitalMarkerKey) : null);
    setPendingEventMarker(event ? (key as EventLegendKey) : null);
  };

  // 机械通气画笔按下：在曲线区按下即开始拖拽画线，只取按下处通气频率 f 并全程固定。
  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isActivePage || pendingEventMarker !== 'vent' || !onPlaceVentRange) return;
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * VB_W;
    const svgY = ((e.clientY - rect.top) / rect.height) * VB_H;
    if (svgX < GRID_X || svgX > GRID_X + GRID_W) return;
    if (svgY < MON_CHART_TOP_Y || svgY > MON_Y + MON_H) return;
    window.getSelection()?.removeAllRanges();
    document.body.classList.add('range-dragging');
    const atMin = minuteFromSvgX(svgX, ws, STEP_MIN);
    setVentDrag({
      pointerId: e.pointerId,
      startMin: atMin,
      previewMin: atMin,
      value: respRateFromY(svgY),
    });
  };

  const handleGridClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    if (dragState) return;

    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const clickSvgX = ((e.clientX - rect.left) / rect.width) * VB_W;
    const clickSvgY = ((e.clientY - rect.top) / rect.height) * VB_H;
    // 体征画笔（收缩压/舒张压/平均压/脉搏等）与自主呼吸普通段吸附到 5 分钟格；
    // 其余符号（操作标记行、治疗序号、用药/输液条带）仍按鼠标位置取整到 1 分钟。
    const stepMin =
      pendingVitalMarker ||
      pendingEventMarker === 'spontaneous_breathing' ||
      pendingEventMarker === 'vent'
        ? STEP_MIN
        : 1;
    const snappedMin = minuteFromSvgX(clickSvgX, ws, stepMin);

    // 待放置画笔：只有落在曲线区（时间网格内、Y 轴曲线跨度内）才按 x/y 反推时间与数值。
    // 落点后不清空画笔，保持连续放置，直到图例切换/再点同一标记/Esc/提示条释放。
    if (pendingVitalMarker && onPlaceVitalMarker) {
      // 落点覆盖完整 0~240 量程：顶边 240、底边 0，不再因内边距牺牲最上面两行。
      const curveTop = MON_CHART_TOP_Y;
      const curveBottom = MON_Y + MON_H;
      const inCurve =
        clickSvgX >= GRID_X &&
        clickSvgX <= GRID_X + GRID_W &&
        clickSvgY >= curveTop &&
        clickSvgY <= curveBottom;
      if (inCurve) {
        const value = bpValueFromY(clickSvgY);
        if (fastVitalModeRef.current && commitRef.current) {
          // 加速路径：只更新本组件内的临时符号，不触碰 App 数据 / 抽屉 / toast。
          const placement: VitalMarkerPlacement = { kind: pendingVitalMarker, min: snappedMin, value };
          const next = [
            ...pendingPlacementsRef.current.filter(
              (p) => !(p.kind === placement.kind && p.min === placement.min)
            ),
            placement,
          ];
          pendingPlacementsRef.current = next;
          setPendingPlacements(next);
        } else {
          onPlaceVitalMarker({ kind: pendingVitalMarker, min: snappedMin, value });
        }
        return;
      }
      return;
    }
    // 事件图例画笔：按 x 吸附分钟；自主呼吸另按 y 反推呼吸次数（点哪画哪）。
    // 机械通气写采样点状态，自主呼吸等写 timeline.events。
    if (pendingEventMarker && onPlaceEventMarker) {
      const isResp = pendingEventMarker === 'spontaneous_breathing';
      const inGridX = clickSvgX >= GRID_X && clickSvgX <= GRID_X + GRID_W;
      // 自主呼吸：左侧标尺 20 刻度线以下的低值区也全部开放（8~20 次/分），
      // 与曲线区一起构成完整可落点区，鼠标点哪里就画在哪里。
      const inResp =
        isResp &&
        inGridX &&
        clickSvgY >= RESP_PLACE_TOP_Y &&
        clickSvgY <= RESP_PLACE_BOTTOM_Y;
      const inCurve =
        inGridX &&
        clickSvgY >= MON_CHART_TOP_Y &&
        clickSvgY <= MON_Y + MON_H;
      const inOpRow = clickSvgY >= OP_Y && clickSvgY <= OP_Y + OP_H;
      if (inResp || (!isResp && (inCurve || inOpRow))) {
        const respRate = isResp ? respRateFromY(clickSvgY) : undefined;
        // 机械通气按点击纵向位置记通气频率 f（次/分，8~60），落在点哪画哪。
        const ventValue =
          pendingEventMarker === 'vent' && inCurve ? respRateFromY(clickSvgY) : undefined;
        const placed = onPlaceEventMarker({
          key: pendingEventMarker,
          min: snappedMin,
          respRate,
          value: ventValue,
        });
        // 写入成功即在标记实际位置显示高亮：自主呼吸按呼吸次数换算的高度，机械通气与其余符号按点击位置。
        if (placed) {
          const pulseY = isResp ? yFromRespRate(respRate) : clickSvgY;
          showEventPulse(pendingEventMarker, snappedMin, pulseY, respRate);
        }
        // 三条里程碑全记录唯一，落点成功后立即释放画笔，避免连点误触第二个同类型标记。
        if (placed && (ORDERED_MILESTONE_TYPES as readonly string[]).includes(pendingEventMarker)) {
          releaseMarker();
        }
        return;
      }
      return;
    }
    // 「操作标记」行整行可点（除标记符号外）：点击后在点击分钟新增事件标记，
    // 交给外层跳到事件面板补录。标记符号落在该行，但由自身 pointer 事件接管（点符号=定位、拖拽=改时刻）。
    if (clickSvgY >= OP_Y && clickSvgY <= OP_Y + OP_H && onOpMarkClick) {
      onOpMarkClick(snappedMin);
      return;
    }
    // 「治疗序号」行整行可点（含左侧标签）：点击后在点击分钟新增一个空白推注记录
    // （自动派生新序号），交给外层跳到用药面板补录。序号圈也落在该行，点圈等同新增。
    if (clickSvgY >= TX_Y && clickSvgY <= TX_Y + TX_H && onTreatmentSeqClick) {
      onTreatmentSeqClick(snappedMin);
      return;
    }
    // 备注栏不做时间轴定位：点击备注区（含表头、普通备注、用药行与空白）不触发体征格点录入，
    // 避免出现「已定位到 N min」提示；用药行的就地编辑由自身 onClick + stopPropagation 处理。
    if (clickSvgY >= REM_Y) return;
    if (clickSvgX < GRID_X || clickSvgX > GRID_X + GRID_W) return;
    onGridClickMinute(snappedMin);
  };

  const continuousMeds = useMemo(
    () => (timeline.medications || []).filter(isIntervalMed),
    [timeline.medications]
  );

  const infusionList = useMemo(
    () =>
      (timeline.fluids || []).filter(
        (f) => f.category !== 'transfusion' && f.category !== 'plasma'
      ),
    [timeline.fluids]
  );

  const transfusionList = useMemo(
    () =>
      (timeline.fluids || []).filter(
        (f) => f.category === 'transfusion' || f.category === 'plasma'
      ),
    [timeline.fluids]
  );

  type MedLane = { label: string; meds: MedicationItem[] };

  const medLanes = useMemo(() => {
    // 所有行都渲染（含空白备用行），这样未预印药名的行也能拖拽描记
    const lanes: MedLane[] = Array.from({ length: MED_ROW_COUNT }, (_, idx) => ({
      label: FIXED_MED_LANES[idx]?.label ?? '',
      meds: [],
    }));
    const spareByDrug = spareLaneByDrug(continuousMeds);
    for (const med of continuousMeds) {
      const fixed = matchLaneIndex(med.name, FIXED_MED_LANES);
      if (fixed >= 0) {
        lanes[fixed].meds.push(med);
        continue;
      }
      // 同一药名共用一行：多次录入 / 拖拽产生的记录都归到该药名分配到的备用行
      const laneIdx = spareByDrug.get(medLaneKey(med));
      if (laneIdx === undefined) continue;
      if (lanes[laneIdx].meds.length === 0) lanes[laneIdx].label = medLaneLabel(med);
      lanes[laneIdx].meds.push(med);
    }
    // 固定行归入药物后，把浓度补充到预印药名后，与备用行"依托咪酯 2mg/ml"的显示方式一致。
    // 预印标签已自带单位括号的（如"七氟烷(%)"、"氧气吸入(L/min)"）本身已表达浓度维度，不再追加。
    lanes.slice(0, FIXED_MED_LANES.length).forEach((lane, idx) => {
      if (lane.meds.length === 0) return;
      const baseLabel = FIXED_MED_LANES[idx].label;
      if (/[（(][^）)]*[）)]/.test(baseLabel)) return;
      const concs = Array.from(
        new Set(
          lane.meds
            .map((m) => (m.concentration || '').trim())
            .filter((c) => c.length > 0)
        )
      );
      const extra = concs.filter((c) => !baseLabel.includes(c));
      if (extra.length > 0) {
        lane.label = `${baseLabel} ${extra.join(' / ')}`;
      }
    });
    return lanes;
  }, [continuousMeds]);

  // 同一分钟只画一个采样点：即使历史数据残留重复行，也按分钟合并后再渲染。
  // 15min 组（SPO2/ETCO2/BIS/潮气量/气道压/PEEP/体温）按首次记录后每 15min 展示沿用值，
  // 中间 5/10min 列留空，到 15min 有效记录点再显示前一次记录的数值。
  const vitalsAll = useMemo(() => {
    // 非 5min 倍数的记录（如 23min）只保存在数据里、不在画布描记。
    const onGrid = (timeline.vitals || []).filter((v) => v.min % STEP_MIN === 0);
    // 拔管后 ETCO2 不再显示，传入拔管时刻供 15min 组沿用逻辑屏蔽。
    return withIntervalVitalsDisplay(
      dedupeVitals(onGrid),
      extubationMinute(timeline.events)
    );
  }, [timeline.vitals, timeline.events]);
  const pageVitals = useMemo(
    () => vitalsAll.filter((v) => inWindow(v.min, ws, we)),
    [vitalsAll, ws, we]
  );

  // 呼吸连线节点：把「自主呼吸点」与「机械通气区间两端」统一成按时间排序的节点，
  // 相邻节点之间连线段——自主呼吸彼此相连，自主呼吸与机械通气之间也相连。
  // 纵向高度与各自符号一致：自主呼吸用 respRate，机械通气用 frequency。
  // 同一个机械通气区间内部（start↔end）不连线：区间本身已有 ~~~ 波浪线，再连会盖成一条直线。
  // 落在通气区间内（闭区间，含起止分钟）的自主呼吸点不进连线节点：同分钟时它会排在通气 start
  // 之后，相邻连线会把自主呼吸误接到区间 end，出现斜穿整段通气曲线的长线。
  const breathLinkNodes = useMemo(() => {
    type Node = {
      min: number;
      y: number;
      eventId?: string;
      ventKey?: string;
      ventSide?: 'start' | 'end';
    };
    const nodes: Node[] = [];
    (timeline.events || []).forEach((ev) => {
      if (ev.type !== 'spontaneous_breathing' || !inWindow(ev.min, ws, we)) return;
      if (isBreathInsideVentRange(ev.min, timeline.ventilations)) return;
      const rate = ev.respRate;
      nodes.push({
        min: ev.min,
        y: rate == null ? MON_Y + MON_H - 12 : yFromRespRate(rate),
        eventId: ev.id,
      });
    });
    (timeline.ventilations || []).forEach((v, vi) => {
      const s = Math.max(v.startMin, ws);
      const e = Math.min(v.endMin, we);
      if (s > e) return;
      const y = yFromRespRate(v.frequency);
      const ventKey = `vent-${vi}`;
      nodes.push({ min: s, y, ventKey, ventSide: 'start' });
      nodes.push({ min: e, y, ventKey, ventSide: 'end' });
    });
    return nodes.sort((a, b) => a.min - b.min || a.y - b.y);
  }, [timeline.events, timeline.ventilations, ws, we]);

  // 固定行 + 备用行的归位结果：每个槽位含预印标签与归入的条目
  type FluidLane = { label: string; items: FluidItem[] };

  const buildFluidLanes = (
    items: FluidItem[],
    fixedLanes: FixedLaneDef[],
    rowCount: number
  ): FluidLane[] => {
    // 固定行 + 全部空白备用行都渲染，空白行也能拖拽创建液体/输血记录
    const lanes: FluidLane[] = Array.from({ length: rowCount }, (_, idx) => ({
      label: fixedLanes[idx]?.label ?? '',
      items: [],
    }));
    const occupied = new Set<number>();
    const leftovers: FluidItem[] = [];
    for (const item of items) {
      const fixed = matchLaneIndex(item.name, fixedLanes);
      if (fixed >= 0) {
        lanes[fixed].items.push(item);
        continue;
      }
      if (
        typeof item.laneIndex === 'number' &&
        item.laneIndex >= fixedLanes.length &&
        item.laneIndex < rowCount &&
        !occupied.has(item.laneIndex)
      ) {
        lanes[item.laneIndex].label = `${item.name}(ml)`;
        lanes[item.laneIndex].items.push(item);
        occupied.add(item.laneIndex);
        continue;
      }
      leftovers.push(item);
    }
    // 备用行：未命中固定药品名的条目按录入顺序逐行展示，最多占满剩余行
    let spare = fixedLanes.length;
    for (const item of leftovers) {
      while (spare < rowCount && occupied.has(spare)) spare += 1;
      if (spare >= rowCount) break;
      lanes[spare].label = `${item.name}(ml)`;
      lanes[spare].items.push(item);
      occupied.add(spare);
      spare += 1;
    }
    return lanes;
  };

  const infusionLanes = useMemo(
    () => buildFluidLanes(infusionList, FIXED_FLUID_LANES, INFUSION_ROW_COUNT),
    [infusionList]
  );
  const transfusionLanes = useMemo(
    () => buildFluidLanes(transfusionList, FIXED_TRANSFUSION_LANES, TRANSFUSION_ROW_COUNT),
    [transfusionList]
  );

  const renderFluidTracks = (
    lanes: FluidLane[],
    baseY: number,
    color: string,
    source: 'infusion' | 'transfusion'
  ) =>
    lanes.flatMap((lane, idx) => {
      const yPos = baseY + FLUID_ROW_H / 2 + 2 + idx * FLUID_ROW_H;
      const fixedDefs = source === 'infusion' ? FIXED_FLUID_LANES : FIXED_TRANSFUSION_LANES;
      const drugName = fixedDefs[idx]?.keys[0] ?? lane.label.replace(/[\s（(].*$/, '');
      return (
        <g key={`fluid-lane-${baseY}-${idx}`}>
          <text
            x={LEFT_COL_W + 5}
            y={yPos + 1}
            fontSize={LABEL_FONT_SIZE}
            fontFamily={LABEL_FONT_FAMILY}
            fontWeight={LABEL_FONT_WEIGHT}
            fill="#0f172a"
            {...fitLabelProps(lane.label, LABEL_FONT_SIZE)}
          >
            {lane.label}
          </text>

          {/* 行内拖拽标记：按住空白横拖创建输液/输血区间 */}
          {isActivePage && (
            <rect
              x={GRID_X}
              y={baseY + idx * FLUID_ROW_H}
              width={GRID_W}
              height={FLUID_ROW_H}
              fill="transparent"
              className="no-print"
              style={{ cursor: 'crosshair' }}
              onPointerDown={(e) => {
                const clickMin = minuteFromClient(e.clientX);
                startRangeDrag(e, {
                  kind: 'create-fluid',
                  itemId: `create-${source}-${idx}`,
                  edge: 'end',
                  startMin: clickMin,
                  endMin: clickMin,
                  anchorMin: clickMin,
                  createTarget: { source, laneIndex: idx, drugName },
                });
              }}
            />
          )}
          {dragState?.kind === 'create-fluid' &&
            dragState.createTarget?.source === source &&
            dragState.createTarget.laneIndex === idx &&
            dragState.previewStartMin !== dragState.previewEndMin && (
              <line
                x1={xFromMin(dragState.previewStartMin)}
                x2={xFromMin(dragState.previewEndMin)}
                y1={yPos}
                y2={yPos}
                stroke="#2563eb"
                strokeWidth={2}
                strokeDasharray="4 3"
                opacity={0.85}
                className="no-print"
              />
            )}

          {lane.items.map((fld) => {
            const isThisDragging =
              (dragState?.kind === 'fluid' || dragState?.kind === 'fluid-move') &&
              dragState.itemId === fld.id;
            const effStart = isThisDragging ? dragState.previewStartMin : fld.startMin;
            const effEnd = isThisDragging ? dragState.previewEndMin : fld.endMin;
            const clipped = clipToWindow(effStart, effEnd, ws, we);
            if (!clipped) return null;

            const x1 = xFromMin(clipped[0]);
            const x2 = xFromMin(clipped[1]);
            // 线段上只显示剂量数值，不再重复左侧预印药名的 (ml) 单位；空剂量显示可点击的占位符
            const labelText = splitDoseText((fld.doseText || '').trim()).value || '+剂量';
            // 剂量文字相对线段水平居中；靠近网格边缘时收敛
            const labelX = getCenteredTrackLabelX(x1, x2, labelText);

            return (
              <DraggableRangeTrack
                key={fld.id}
                x1={x1}
                x2={x2}
                y={yPos}
                color={color}
                strokeWidth={1.8}
                canDragStart={isActivePage && effStart >= ws && effStart <= we}
                canDragEnd={isActivePage && effEnd >= ws && effEnd <= we}
                isDragging={isThisDragging}
                startTimeStr={startTime}
                previewStartMin={effStart}
                previewEndMin={effEnd}
                label={labelText}
                labelX={labelX}
                onStartDragEdge={(e, edge) =>
                  startRangeDrag(e, {
                    kind: 'fluid',
                    itemId: fld.id,
                    edge,
                    startMin: fld.startMin,
                    endMin: fld.endMin,
                    bounds: freeGapForFluid(timeline.fluids || [], fld.id, source),
                  })
                }
                onStartDragMove={
                  isActivePage && fld.startMin >= ws && fld.endMin <= we
                    ? (e, anchorMin) =>
                        startRangeDrag(e, {
                          kind: 'fluid-move',
                          itemId: fld.id,
                          edge: 'move',
                          startMin: fld.startMin,
                          endMin: fld.endMin,
                          anchorMin,
                          bounds: freeGapForFluid(timeline.fluids || [], fld.id, source),
                        })
                    : undefined
                }
                onSegmentClick={
                  isActivePage
                    ? (e) => {
                        e.stopPropagation();
                        handleSegmentClick({
                          source: fluidSource(fld),
                          itemId: fld.id,
                        });
                      }
                    : undefined
                }
              />
            );
          })}
        </g>
      );
    });

  return (
    <>
      {/* 时间标尺 */}
      <div className="print-flat-sides border-x-[1.5px] border-b border-slate-900 bg-white">
        <svg
          viewBox={`0 0 ${VB_W} ${TIME_H}`}
          className="w-full h-auto block"
          role="img"
          aria-label="时间标尺：分钟偏移与实际时刻"
        >
          <line x1={LEFT_COL_W} y1={0} x2={LEFT_COL_W} y2={TIME_H} stroke="#1e293b" strokeWidth="1.2" />
          <line x1={GRID_X} y1={0} x2={GRID_X} y2={TIME_H} stroke="#1e293b" strokeWidth="1.2" />

          {['时', '间', '分'].map((ch, i) => (
            <text
              key={`time-lbl-${i}`}
              x={LEFT_COL_W / 2}
              y={9 + i * 11}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="600"
              fill="#0f172a"
            >
              {ch}
            </text>
          ))}

          {Array.from({ length: numCols + 1 }).map((_, idx) => {
            const minMark = ws + idx * STEP_MIN;
            const x = xFromMin(minMark);
            // 最右一格贴住外框，末位刻度文字向左收敛，避免被 viewBox 裁切
            const labelX = Math.min(x, VB_W - 16);
            const isMajor = minMark % (STEP_MIN * 3) === 0;
            const isWholeHour = minMark % 60 === 0; // 数字行只标整点
            if (!isMajor && !isWholeHour) return null; // 普通段时间栏只保留整点/15min 文字
            return (
              <g key={`ruler-${idx}`}>
                {isWholeHour && (
                  <text
                    x={labelX}
                    y={13}
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="600"
                    fill="#0f172a"
                    stroke="#ffffff"
                    strokeWidth="3"
                    paintOrder="stroke"
                  >
                    {minMark}
                  </text>
                )}
                {isMajor && (
                  <text
                    x={labelX}
                    y={26}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#64748b"
                    stroke="#ffffff"
                    strokeWidth="3"
                    paintOrder="stroke"
                  >
                    {formatOffsetClock(startTime, minMark)}
                  </text>
                )}
              </g>
            );
          })}

          {/* 当前时间进度条：紧贴标尺底线（核心网格顶线）上方，从 0 min 起随系统时间平滑延伸，
              右端即当前时间点；仅当前页实时显示，打印时不出现。 */}
          {isActivePage && redLineNowMin > ws && (
            <g className="no-print" pointerEvents="none">
              <rect
                x={GRID_X}
                y={TIME_H - 4}
                width={Math.max(0, xFromMin(Math.min(redLineNowMin, we)) - GRID_X)}
                height={3}
                rx={1}
                fill="#dc2626"
                opacity={0.85}
              />
              <line
                x1={xFromMin(Math.min(redLineNowMin, we))}
                y1={TIME_H - 5.5}
                x2={xFromMin(Math.min(redLineNowMin, we))}
                y2={TIME_H - 0.5}
                stroke="#b91c1c"
                strokeWidth={1.6}
              />
            </g>
          )}
        </svg>
      </div>

      {/* 核心 SVG 网格 */}
      <div className="print-flat-sides relative border-x-[1.5px] border-slate-900 bg-white">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          className={`w-full h-auto block ${isActivePage ? 'cursor-crosshair' : ''}`}
          onClick={isActivePage ? handleGridClick : undefined}
          onPointerDown={isActivePage ? handleSvgPointerDown : undefined}
          // 每次新的指针按下都解除上一次拖拽的 click 抑制窗：失焦后重新点横线可立即跳转；
          // 拖拽松手后浏览器补发的 click 不产生新 pointerdown，仍会被正常吞掉。
          onPointerDownCapture={() => {
            suppressClickUntilRef.current = 0;
          }}
          // 记录区内的按下一律不走浏览器原生文本选择，避免拖拽时选中区外文字
          onMouseDown={(e) => e.preventDefault()}
        >
          {/* 图层 1/4：网格层（纯静态，坐标基准由 timelineLayout 提供） */}
          <TimelineGridLayer
            numCols={numCols}
            vbHeight={VB_H}
            remHeight={REM_H}
            onOutputLabelClick={
              isActivePage && onOutputLabelClick
                ? (label, clientX) => onOutputLabelClick(label, minuteFromClientX(clientX))
                : undefined
            }
          />

          {/* 图层 2/4：泳道层（用药 / 输液 / 输血 / 出量，含拖拽与点击交互） */}
          {/* 持续用药条带与速率点击：固定预印行 + 备用行 */}
          {medLanes.map((lane, idx) => {
            const laneY = MED_Y + MED_ROW_H / 2 + 2 + idx * MED_ROW_H;

            return (
              <g key={`med-lane-${idx}`}>
                <text
                  x={LEFT_COL_W + 5}
                  y={laneY + 1}
                  fontSize={LABEL_FONT_SIZE}
                  fontFamily={LABEL_FONT_FAMILY}
                  fontWeight={LABEL_FONT_WEIGHT}
                  fill="#0f172a"
                  {...fitLabelProps(lane.label, LABEL_FONT_SIZE)}
                >
                  {lane.label}
                </text>

                {/* 行内拖拽标记：按住空白横向拖动创建持续用药区间；单击透传为录体征 */}
                {isActivePage && (
                  <rect
                    x={GRID_X}
                    y={MED_Y + idx * MED_ROW_H}
                    width={GRID_W}
                    height={MED_ROW_H}
                    fill="transparent"
                    className="no-print"
                    style={{ cursor: 'crosshair' }}
                    onPointerDown={(e) => {
                      const clickMin = minuteFromClient(e.clientX);
                      const def = FIXED_MED_LANES[idx];
                      const drugName = def ? def.keys[0] : lane.label.replace(/[\s（(].*$/, '');
                      startRangeDrag(e, {
                        kind: 'create-med',
                        itemId: `create-med-${idx}`,
                        edge: 'end',
                        startMin: clickMin,
                        endMin: clickMin,
                        anchorMin: clickMin,
                        createTarget: { source: 'med', laneIndex: idx, drugName },
                      });
                    }}
                  />
                )}

                {/* create 拖拽实时预览 */}
                {dragState?.kind === 'create-med' &&
                  dragState.createTarget?.source === 'med' &&
                  dragState.createTarget.laneIndex === idx &&
                  dragState.previewStartMin !== dragState.previewEndMin && (
                    <line
                      x1={xFromMin(dragState.previewStartMin)}
                      x2={xFromMin(dragState.previewEndMin)}
                      y1={laneY}
                      y2={laneY}
                      stroke="#2563eb"
                      strokeWidth={2}
                      strokeDasharray="4 3"
                      opacity={0.85}
                      className="no-print"
                    />
                  )}

                {lane.meds.flatMap((med) =>
                  getMedSegments(med).map((seg, sIdx) => {
                  const isThisDragging =
                    (dragState?.kind === 'med-segment' || dragState?.kind === 'med-move') &&
                    dragState.itemId === med.id &&
                    dragState.segIndex === sIdx;
                  const effStart = isThisDragging ? dragState.previewStartMin : seg.startMin;
                  // 运行中时段的终点取系统当前时刻（含秒，避免突然跳动），点击结束后才固定为 endMin。
                  // 首量虽已固定结束时间，仍可用 runningStartedAt 驱动右侧倒计时。
                  const timerAnchor =
                    typeof seg.runningStartedAt === 'number' ? seg.runningStartedAt : null;
                  const runningElapsedMin =
                    timerAnchor !== null ? Math.max(0, (liveClock - timerAnchor) / 60000) : null;
                  const liveEnd =
                    seg.running === true
                      ? Math.min(
                          MAX_MINUTES,
                          runningElapsedMin !== null
                            ? seg.startMin + runningElapsedMin
                            : Math.max(seg.startMin, nowMin)
                        )
                      : seg.endMin;
                  const effEnd = isThisDragging ? dragState.previewEndMin : liveEnd;
                  const clipped = clipToWindow(effStart, effEnd, ws, we);
                  if (!clipped) return null;

                  const x1 = xFromMin(clipped[0]);
                  const x2 = xFromMin(clipped[1]);
                  const doseLabel = segmentDoseLabel(med, seg);
                  // 首量倒计时：仅命中 loading 规则的药物第一时段，紧贴横线右端。
                  // 维持段一旦提交（出现第 2 段）就不再显示。
                  // 结束时间自动算出后，倒计时按实际输注时长走，而不是固定用规则下限。
                  const loadingRule =
                    sIdx === 0 && !hasMaintenanceStarted(med) ? loadingRuleForMed(med) : undefined;
                  const anchoredDuration =
                    timerAnchor !== null && seg.running !== true && seg.endMin > seg.startMin
                      ? seg.endMin - seg.startMin
                      : null;
                  const timerState =
                    loadingRule?.durationRange && !isThisDragging
                      ? loadingTimerState(
                          runningElapsedMin ?? effEnd - seg.startMin,
                          anchoredDuration !== null
                            ? { min: anchoredDuration, max: anchoredDuration }
                            : loadingRule.durationRange
                        )
                      : null;
                  // 泵速标注只显示数值，单位不再出现在时间轴上；文字相对线段居中。
                  const labelX = getCenteredTrackLabelX(x1, x2, doseLabel);

                  return (
                    <React.Fragment key={`${med.id}-seg-${sIdx}`}>
                    <DraggableRangeTrack
                      x1={x1}
                      x2={x2}
                      y={laneY}
                      color="#0f766e"
                      strokeWidth={2}
                      canDragStart={isActivePage && !seg.running && effStart >= ws && effStart <= we}
                      canDragEnd={isActivePage && !seg.running && effEnd >= ws && effEnd <= we}
                      showStartCap={seg.running === true || (isActivePage && effStart >= ws && effStart <= we)}
                      showEndCap={seg.running === true || (isActivePage && effEnd >= ws && effEnd <= we)}
                      isDragging={isThisDragging}
                      startTimeStr={startTime}
                      previewStartMin={effStart}
                      previewEndMin={effEnd}
                      label={doseLabel}
                      labelX={labelX}
                      onStartDragEdge={(e, edge) =>
                        startRangeDrag(e, {
                          kind: 'med-segment',
                          itemId: med.id,
                          segIndex: sIdx,
                          edge,
                          startMin: seg.startMin,
                          endMin: seg.endMin,
                          bounds: freeGapForMed(
                            timeline.medications || [],
                            med.id,
                            sIdx,
                            seg.startMin,
                            seg.endMin
                          ),
                        })
                      }
                      liveEnd={seg.running === true && !isThisDragging}
                      onStartDragMove={
                        isActivePage && !seg.running && effStart >= ws && effEnd <= we
                          ? (e, anchorMin) =>
                              startRangeDrag(e, {
                                kind: 'med-move',
                                itemId: med.id,
                                segIndex: sIdx,
                                edge: 'move',
                                startMin: seg.startMin,
                                endMin: seg.endMin,
                                anchorMin,
                                bounds: freeGapForMed(
                                  timeline.medications || [],
                                  med.id,
                                  sIdx,
                                  seg.startMin,
                                  seg.endMin
                                ),
                              })
                          : undefined
                      }
                      onSegmentClick={
                        isActivePage
                          ? (e) => {
                              e.stopPropagation();
                              handleSegmentClick({
                                source: 'med',
                                itemId: med.id,
                                segIndex: sIdx,
                              });
                            }
                          : undefined
                      }
                    />
                    {timerState && (
                      <LoadingTimerBadge endX={x2} y={laneY} state={timerState} />
                    )}
                    </React.Fragment>
                  );
                  })
                )}
              </g>
            );
          })}

          {/* 输液与输血条带：固定预印行 + 备用行 */}
          {renderFluidTracks(infusionLanes, INFUSION_Y, '#1d4ed8', 'infusion')}
          {renderFluidTracks(transfusionLanes, TRANSFUSION_Y, '#b91c1c', 'transfusion')}

          {/* 出量两行整行热区：点击出血量/尿量行任意位置（含左侧标签单元格与行内空白处）
              都直接跳到录入面板-出入量-对应录入项。透明层置于数值文字之前，数字仍命中
              自己的编辑态处理。 */}
          {isActivePage &&
            onOutputLabelClick &&
            (['出血量', '尿量'] as const).map((label, idx) => (
              <rect
                key={`out-row-hot-${label}`}
                x={0}
                y={OUT_Y + idx * OUT_ROW_H}
                width={VB_W}
                height={OUT_ROW_H}
                fill="transparent"
                className="no-print cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  onOutputLabelClick(label, minuteFromClientX(e.clientX));
                }}
              />
            ))}

          {/* 出量标注：按项目分流到出血量/尿量两行；兼容历史「尿量/出血」合并写法 */}
          {(timeline.outputs || [])
            .filter((o) => inWindow(o.atMin, ws, we))
            .flatMap((out) => {
              const label = out.label || '';
              const val = out.valueText || '';
              const hasUrine = label.includes('尿');
              const hasBleed = label.includes('出血') || label.includes('失血');
              const x = xFromMin(out.atMin) + 2;
              // 数值可点击：出血量/尿量统一跳录入面板-出入量并进入编辑态，不再弹就地浮层。
              // stopPropagation 防止冒泡到 SVG 根触发体征格点定位（「已定位到 N min」）。
              const canJump = isActivePage && !!onOutputJump;
              const makeText = (
                key: string,
                y: number,
                text: string,
                partIndex: number | null,
                segmentValue: string,
                label: '出血量' | '尿量'
              ) => {
                const clickable = canJump;
                return (
                  <text
                    key={key}
                    x={x}
                    y={y}
                    fontSize="10.5"
                    fill={clickable ? '#0f766e' : '#0f172a'}
                    fontWeight="500"
                    className={clickable ? 'no-print cursor-pointer' : undefined}
                    style={clickable ? { textDecoration: 'underline dotted' } : undefined}
                    onClick={
                      clickable
                        ? (e) => {
                            e.stopPropagation();
                            onOutputJump?.({
                              label,
                              id: out.id,
                              atMin: out.atMin,
                              segmentValue,
                              partIndex,
                              originalValueText: out.valueText,
                            });
                          }
                        : undefined
                    }
                  >
                    {stripOutputMl(text)}
                  </text>
                );
              };
              if (hasUrine && hasBleed) {
                // 历史示例：label「尿量/出血」、valueText「150ml / 20ml」
                const parts = val.split('/').map((s) => s.trim());
                return [
                  makeText(`${out.id}-bleed`, OUT_Y + ROW_TEXT_DY, parts[1] || val, 1, parts[1] || val, '出血量'),
                  makeText(`${out.id}-urine`, OUT_Y + OUT_ROW_H + ROW_TEXT_DY, parts[0] || val, 0, parts[0] || val, '尿量'),
                ];
              }
              if (hasBleed) return [makeText(out.id, OUT_Y + ROW_TEXT_DY, val, null, val, '出血量')];
              return [makeText(out.id, OUT_Y + OUT_ROW_H + ROW_TEXT_DY, val, null, val, '尿量')];
            })}

          {/* 图层 3/4：曲线层（数值 / 图例 / Y 轴 / 机械通气 / 折线 / 符号） */}
          <TimelineVitalLayer
            pageVitals={pageVitals}
            ventilations={timeline.ventilations || []}
            spontaneousMins={(timeline.events || [])
              .filter((ev) => ev.type === 'spontaneous_breathing')
              .map((ev) => Number(ev.min))}
            ws={ws}
            we={we}
            numCols={numCols}
            isActivePage={isActivePage}
            onLegendMarkerClick={isActivePage ? handleLegendMarkerClick : undefined}
            activeLegendMarker={pendingVitalMarker ?? pendingEventMarker}
            onVitalSymbolClick={onVitalSymbolClick}
            onMoveVitalSymbol={isActivePage ? onMoveVitalSymbol : undefined}
            onSymbolDragCommit={() => {
              suppressClickUntilRef.current = Date.now() + 400;
            }}
            onResizeVentRange={isActivePage ? onResizeVentRange : undefined}
            onMoveVentFrequency={isActivePage ? onMoveVentFrequency : undefined}
            onDeleteVentRange={isActivePage ? onDeleteVentRange : undefined}
            onVentResizeCommit={() => {
              suppressClickUntilRef.current = Date.now() + 400;
            }}
            pendingPlacements={pendingPlacements}
          />

          {/* 自定义监测行（PEEP 下方两行空白监测行）：左侧点击输入项目名称，行内点击输入时间点数值 */}
          {customMonitors.slice(0, CUSTOM_MONITOR_ROW_COUNT).map((item, slot) => {
            const rowY = CUSTOM_MONITOR_TOP_Y + slot * CUSTOM_MONITOR_ROW_H;
            const editable = isActivePage && !!onUpdateCustomMonitors;
            const halfColW = GRID_W / numCols / 2;
            return (
              <g key={`custom-monitor-${slot}`}>
                {item.name ? (
                  <text
                    x={LEFT_COL_W + 5}
                    y={rowY + ROW_TEXT_DY}
                    fontSize={LABEL_FONT_SIZE}
                    fontFamily={LABEL_FONT_FAMILY}
                    fontWeight={LABEL_FONT_WEIGHT}
                    fill="#0f172a"
                    {...fitLabelProps(item.name, LABEL_FONT_SIZE)}
                  >
                    {item.name}
                  </text>
                ) : (
                  editable && (
                    <text
                      x={LEFT_COL_W + 5}
                      y={rowY + ROW_TEXT_DY}
                      fontSize={9.5}
                      fill="#94a3b8"
                      className="no-print"
                      pointerEvents="none"
                    >
                      点击添加项目
                    </text>
                  )
                )}
                {editable && (
                  <>
                    <rect
                      x={0}
                      y={rowY}
                      width={GRID_X}
                      height={CUSTOM_MONITOR_ROW_H}
                      fill="transparent"
                      className="no-print"
                      style={{ cursor: 'text' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        openCustomNameEdit(slot);
                      }}
                    />
                    <rect
                      x={GRID_X}
                      y={rowY}
                      width={GRID_W}
                      height={CUSTOM_MONITOR_ROW_H}
                      fill="transparent"
                      className="no-print"
                      style={{ cursor: 'text' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        openCustomValueEdit(slot, minuteFromClientX(e.clientX));
                      }}
                    />
                  </>
                )}
                {item.points.map((p) => {
                  if (!inWindow(p.min, ws, we)) return null;
                  const sx = Math.min(
                    GRID_X + GRID_W - halfColW,
                    xFromMin(p.min) + halfColW
                  );
                  return (
                    <text
                      key={`custom-val-${slot}-${p.min}`}
                      x={sx}
                      y={rowY + ROW_TEXT_DY}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight={600}
                      fill="#0f766e"
                      pointerEvents="none"
                    >
                      {p.value}
                    </text>
                  );
                })}
              </g>
            );
          })}

          {/* 机械通气拖拽预览：等高水平 ~~~ 线，松手后写入并替换为正式描记 */}
          {ventDrag &&
            ventDrag.previewMin !== ventDrag.startMin &&
            (() => {
              const from = Math.min(ventDrag.startMin, ventDrag.previewMin);
              const to = Math.max(ventDrag.startMin, ventDrag.previewMin);
              const x1 = xFromMin(from);
              const x2 = xFromMin(to);
              const y = yFromRespRate(ventDrag.value);
              const count = Math.max(1, Math.round((x2 - x1) / 16));
              return (
                <g className="no-print" style={{ pointerEvents: 'none' }}>
                  <line
                    x1={x1}
                    y1={y}
                    x2={x2}
                    y2={y}
                    stroke="#0284c7"
                    strokeWidth="1"
                    strokeDasharray="4 3"
                    opacity={0.8}
                  />
                  {Array.from({ length: count }, (_, i) => (
                    <text
                      key={i}
                      x={x1 + ((i + 0.5) * (x2 - x1)) / count}
                      y={y + 3.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#0284c7"
                    >
                      ~~~
                    </text>
                  ))}
                </g>
              );
            })()}

          {/* 呼吸连线：自主呼吸之间、自主呼吸与机械通气之间按时间顺序连成线段，
              画在符号之下（事件层之前），使空心圆点压在线上；拖拽中的点用预览坐标 */}
          {breathLinkNodes.length >= 2 && (
            <g pointerEvents="none">
              {breathLinkNodes.slice(1).map((node, i) => {
                const prev = breathLinkNodes[i];
                // 同一个机械通气区间内部不连线（区间本身已有 ~~~ 波浪线），
                // 只保留「自主呼吸↔自主呼吸」「自主呼吸↔机械通气」的连线。
                if (
                  prev.ventKey &&
                  prev.ventKey === node.ventKey &&
                  prev.ventSide !== node.ventSide
                ) {
                  return null;
                }
                // 若端点正好是被拖拽的自主呼吸，取实时预览位置，让连线跟随拖动
                let x1 = xFromMin(prev.min);
                let y1 = prev.y;
                let x2 = xFromMin(node.min);
                let y2 = node.y;
                if (opDrag && opDrag.isBreath) {
                  if (prev.eventId && prev.eventId === opDrag.id) {
                    x1 = xFromMin(opDrag.previewMin);
                    y1 = yFromRespRate(opDrag.previewRespRate);
                  }
                  if (node.eventId && node.eventId === opDrag.id) {
                    x2 = xFromMin(opDrag.previewMin);
                    y2 = yFromRespRate(opDrag.previewRespRate);
                  }
                }
                return (
                  <line
                    key={`breath-link-${i}`}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#0f766e"
                    strokeWidth="1.1"
                  />
                );
              })}
            </g>
          )}

          {/* 图层 4/4：事件层（操作标记 / 治疗序号 / 备注） */}
          {/* 操作标记：点符号跳事件面板定位；自主呼吸时间锁定只能上下拖改次数，其余标记横向拖改时刻 */}
          {(timeline.events || [])
            .filter(
              (ev) =>
                inWindow(ev.min, ws, we) &&
                !(ev.type === 'spontaneous_breathing' &&
                  isBreathInsideVentRange(ev.min, timeline.ventilations))
            )
            .map((ev) => {
              const evMin = ev.min;
              const isDragging = opDrag?.id === ev.id;
              const noteSeq = freeNoteSeqById.get(ev.id) ?? 1;
              const ex = xFromMin(isDragging ? opDrag.previewMin : evMin);
              // 自主呼吸画在上方记录方格（曲线区），高度由呼吸次数决定；拖拽时随鼠标 y 实时预览。
              // 老数据没有 respRate 时回落到呼吸行。其余里程碑/操作事件仍画在操作标记行。
              const isBreath = ev.type === 'spontaneous_breathing';
              const previewRate = isDragging ? opDrag.previewRespRate : ev.respRate;
              const ey = isBreath
                ? previewRate == null
                  ? MON_Y + MON_H - 12
                  : yFromRespRate(previewRate)
                : OP_Y + OP_H / 2;
              const canInteract =
                isActivePage &&
                !pendingVitalMarker &&
                !pendingEventMarker &&
                (onMoveOp || onExistingOpClick);
              return (
                <g
                  key={`op-ev-${ev.id}`}
                  onPointerDown={canInteract ? (e) => beginOpDrag(e, ev) : undefined}
                  style={{
                    cursor: canInteract
                      ? isBreath
                        ? 'ns-resize'
                        : isDragging
                          ? 'grabbing'
                          : 'grab'
                      : undefined,
                    opacity: isDragging ? 0.75 : 1,
                  }}
                >
                  {/* 适当热区：略大于符号即可，过大容易在相邻落点/曲线时误触已有标记；
                      @ 自由备注为「@HH:MM」文字，热区按文字宽度加宽 */}
                  {/* @ 自由备注：@ 符号单独放大描记在落点，后面跟序号（1、2、3…）；
                      序号按全单 @ 标记时刻升序编号，拖动/增删后自动重排。 */}
                  {ev.type === 'free_note' ? (
                    <>
                      <rect x={ex - 9} y={ey - 8} width="30" height="16" fill="transparent" />
                      <text
                        x={ex}
                        y={ey + 4.2}
                        textAnchor="middle"
                        fontSize="13"
                        fontWeight="700"
                        fill="#0f172a"
                        style={{ pointerEvents: 'none' }}
                      >
                        @
                      </text>
                      <text
                        x={ex + 7}
                        y={ey + 3.2}
                        textAnchor="start"
                        fontSize="10"
                        fontWeight="700"
                        fill="#0f172a"
                        style={{ pointerEvents: 'none' }}
                      >
                        {noteSeq}
                      </text>
                      {canInteract && (
                        <title>@ 自由备注：点击编辑文字内容，按住可拖动调整时刻</title>
                      )}
                    </>
                  ) : (
                    <>
                      <circle cx={ex} cy={ey} r="6" fill="transparent" />
                      <VitalSymbol kind={ev.type} cx={ex} cy={ey} />
                    </>
                  )}
                  {isDragging && (
                    <text x={ex} y={ey - 8} textAnchor="middle" fontSize="9" fontWeight="700" fill="#0d9488" style={{ pointerEvents: 'none' }}>
                      {isBreath ? `${opDrag.previewRespRate}次/分` : `${opDrag.previewMin}′`}
                    </text>
                  )}
                  {canInteract && isBreath && (
                    <title>自主呼吸：时间锁定，按住上下拖动调整呼吸次数</title>
                  )}
                </g>
              );
            })}

          {/* 治疗序号：同一时间的多种药物共用一个序号，只画一个圈；可拖拽改时刻 */}
          {pageBolus
            .filter((bm, i, arr) => arr.findIndex((x) => x.seqNo === bm.seqNo) === i)
            .map((bm) => {
              const seqMin = Number(bm.atMin) || 0;
              const isDragging = seqDrag?.fromMin === seqMin;
              const bx = xFromMin(isDragging ? seqDrag.previewMin : seqMin);
              return (
                <g
                  key={`tx-seq-${bm.seqNo}`}
                  onPointerDown={
                    isActivePage && (onMoveTreatmentSeq || onExistingSeqClick)
                      ? (e) => beginSeqDrag(e, seqMin)
                      : undefined
                  }
                  style={{
                    cursor:
                      isActivePage && (onMoveTreatmentSeq || onExistingSeqClick)
                        ? isDragging ? 'grabbing' : 'grab'
                        : undefined,
                    opacity: isDragging ? 0.75 : 1,
                  }}
                >
                  {/* 适当热区：贴合序号圈，避免误触相邻落点 */}
                  <circle cx={bx} cy={TX_Y + TX_H / 2} r="7" fill="transparent" />
                  <circle
                    cx={bx}
                    cy={TX_Y + TX_H / 2}
                    r="6"
                    fill={isDragging ? '#ccfbf1' : '#ffffff'}
                    stroke={isDragging ? '#0d9488' : '#0f172a'}
                    strokeWidth="1"
                  />
                  <text x={bx} y={TX_Y + TX_H / 2 + 3} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a" style={{ pointerEvents: 'none' }}>
                    {bm.seqNo}
                  </text>
                  {/* 拖拽中显示目标分钟，辅助定位 */}
                  {isDragging && (
                    <text x={bx} y={TX_Y - 2} textAnchor="middle" fontSize="9" fontWeight="700" fill="#0d9488" style={{ pointerEvents: 'none' }}>
                      {seqDrag.previewMin}′
                    </text>
                  )}
                </g>
              );
            })}

          {/* 备注：点击带治疗序号的用药行直接跳到录入面板-用药，表头/普通备注不可点击 */}
          {remLayout.lines.map((ln, i) => (
            <text
              key={`rem-line-${i}`}
              x={REM_TEXT_X + (ln.x || 0)}
              y={REM_Y + ln.y}
              fontSize={11}
              fill={ln.warn ? '#b91c1c' : '#0f172a'}
              onClick={
                ln.edit && isActivePage && onRemarkSeqClick
                  ? (e) => {
                      e.stopPropagation();
                      onRemarkSeqClick(ln.edit!);
                    }
                  : undefined
              }
              style={ln.edit && isActivePage && onRemarkSeqClick ? { cursor: 'pointer' } : undefined}
            >
              {ln.parts
                ? ln.parts.map((pt, k) => (
                    <tspan key={k} dx={k === 0 ? 0 : REM_GAP}>
                      {pt.seq != null && <tspan fontWeight="700">({pt.seq})</tspan>}
                      {pt.rest}
                    </tspan>
                  ))
                : ln.text}
            </text>
          ))}

          {/* 事件落点高亮：写入成功后短暂停留在点击位置，打印时隐藏 */}
          {eventPulse && (
            <g key={eventPulse.id} className="no-print" style={{ pointerEvents: 'none' }}>
              <circle
                cx={xFromMin(eventPulse.min)}
                cy={eventPulse.y}
                r="10"
                fill="none"
                stroke="#0d9488"
                strokeWidth="1.8"
                strokeDasharray="3,2"
              />
              {eventPulse.key === 'vent' ? (
                <text
                  x={xFromMin(eventPulse.min)}
                  y={eventPulse.y + 4}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="#0284c7"
                >
                  ~~~
                </text>
              ) : (
                <VitalSymbol
                  kind={eventPulse.key}
                  cx={xFromMin(eventPulse.min)}
                  cy={eventPulse.y}
                />
              )}
              <text
                x={xFromMin(eventPulse.min) + 12}
                y={eventPulse.y - 7}
                fontSize="9"
                fontWeight="700"
                fill="#0d9488"
              >
                {eventPulse.key === 'spontaneous_breathing' && eventPulse.respRate != null
                  ? `${EVENT_LEGEND_LABELS[eventPulse.key]} ${eventPulse.respRate} 次/分`
                  : `${EVENT_LEGEND_LABELS[eventPulse.key]} ${eventPulse.min}′`}
              </text>
            </g>
          )}

        </svg>

        {/* 自定义监测行就地输入框：覆盖在对应单元格上，回车/失焦保存，Esc 取消 */}
        {customEdit &&
          (() => {
            const rowY = CUSTOM_MONITOR_TOP_Y + customEdit.slot * CUSTOM_MONITOR_ROW_H;
            const topPct = (rowY / VB_H) * 100;
            const heightPct = (CUSTOM_MONITOR_ROW_H / VB_H) * 100;
            let leftPct: number;
            let widthPct: number;
            if (customEdit.kind === 'name') {
              leftPct = (LEFT_COL_W / VB_W) * 100;
              widthPct = ((GRID_X - LEFT_COL_W) / VB_W) * 100;
            } else {
              const colW = GRID_W / numCols;
              const cellX = Math.max(
                GRID_X,
                Math.min(
                  GRID_X + GRID_W - colW,
                  GRID_X + ((customEdit.min - ws) / PAGE_MINUTES) * GRID_W
                )
              );
              leftPct = (cellX / VB_W) * 100;
              widthPct = (colW / VB_W) * 100;
            }
            return (
              <input
                autoFocus
                value={customEdit.draft}
                onChange={(e) =>
                  setCustomEdit((prev) => (prev ? { ...prev, draft: e.target.value } : prev))
                }
                onFocus={(e) => e.target.select()}
                onBlur={() => commitCustomEdit(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitCustomEdit(false);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    commitCustomEdit(true);
                  }
                }}
                placeholder={customEdit.kind === 'name' ? '项目名称' : '数值'}
                aria-label={customEdit.kind === 'name' ? '自定义监测项目名称' : '自定义监测项目数值'}
                title={
                  customEdit.kind === 'value'
                    ? `${customEdit.min} min：输入数值后回车保存，留空保存可清除该时间点`
                    : '输入项目名称后回车保存'
                }
                className="no-print absolute z-20 box-border rounded-sm border border-teal-600 bg-white px-0.5 text-center text-[10px] leading-none text-slate-900 focus:outline-none"
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                }}
              />
            );
          })()}

      </div>
    </>
  );
}

export { REM_MAX_LINES, REM_MIN_H, REM_LINE_H };
