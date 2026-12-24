// frontend/src/utils/recordUtils.ts
import type {
  BolusMedication,
  ContinuousMedication,
  CustomMonitorItem,
  EventItem,
  FluidCategory,
  FullAnesthesiaRecord,
  MedSegment,
  MedTimingFields,
  MedicationItem,
  Page1Data,
  Page2Data,
  RemarkLine,
  VentilationInterval,
  VitalFormState,
  VitalPoint,
} from '../types/record';
import {
  isInductionLabelMed,
  parseInductionDoseText,
} from './inductionText';
import {
  HR_AUTO_MAX,
  HR_AUTO_MIN,
  HR_PEAK_RATIO_MAX,
  VITAL_SIMULATION_MAX_STEP,
  autoEtco2At,
  autoHrAmplitudeAt,
  autoSpo2At,
  autoVentFrequency,
  firstSurgeryGridMinute,
  hrPeakRatioAt,
  postExtubationHrEndFactorAt,
  vitalExtubationDeclineWindow,
  vitalPhaseFactorsAt,
  vitalRecoveryWindow,
  type VitalSimulationMilestones,
} from './vitalSimulation';
import {
  BP_VALUE_MAX,
  RESP_RATE_MAX,
  RESP_RATE_MIN,
  respRateFromY,
  yFromBpHr,
} from './timelineGeometry';
import {
  CUSTOM_MONITOR_SLOT_COUNT,
  MAX_MINUTES,
  MAX_PAGES,
  PAGE_MINUTES,
  REM_COLS,
  REM_COL_GAP,
  REM_FONT,
  REM_LINE_H,
  REM_MAX_LINES,
  REM_MIN_H,
  STEP_MIN,
  STORAGE_KEY_FULL,
  STORAGE_KEY_PAGE1_LEGACY,
  STORAGE_KEY_PAGE2_LEGACY,
} from '../constants/record';

// ASA 基础分级（罗马数字），急诊时在每项后自动加 E
export const ASA_BASE_GRADES = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'] as const;
export const ASA_GRADE_DEFAULT = 'Ⅱ';

// 旧版示例记录自带的演示备注；加载历史缓存时精确剔除，避免刷新后复现（不影响用户自己写的备注）
const LEGACY_SAMPLE_REMARKS = '术中血流动力学平稳，气道压维持在 14-16 cmH2O，生命体征良好。';

// 按急诊状态返回下拉选项：非急诊 Ⅰ~Ⅴ；急诊 ⅠE~ⅤE
export function asaGradeOptions(isEmergency: boolean): string[] {
  return isEmergency ? ASA_BASE_GRADES.map((g) => `${g}E`) : [...ASA_BASE_GRADES];
}

// 历史 ASCII 'II' 规整为罗马数字，保留/去除 E 后缀；空或非法回退默认 Ⅱ
export function normalizeAsaGrade(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  const withE = /E$/i.test(s);
  const base = withE ? s.slice(0, -1) : s;
  const map: Record<string, string> = {
    I: 'Ⅰ',
    II: 'Ⅱ',
    III: 'Ⅲ',
    IV: 'Ⅳ',
    V: 'Ⅴ',
  };
  const mapped = map[base] || ((ASA_BASE_GRADES as readonly string[]).includes(base) ? base : '');
  const grade = mapped || ASA_GRADE_DEFAULT;
  return withE ? `${grade}E` : grade;
}

// 按急诊状态同步 ASA 值的 E 后缀；空值用默认 Ⅱ
export function applyAsaEmergency(raw: unknown, isEmergency: boolean): string {
  const grade = normalizeAsaGrade(raw).replace(/E$/, '');
  return isEmergency ? `${grade}E` : grade;
}

// 向后兼容重导出：确保现有文件即使仍从 recordUtils 导入类型或常量也能正常编译
export type {
  BolusMedication,
  ContinuousMedication,
  CustomMonitorItem,
  CustomMonitorPoint,
  EventItem,
  FluidItem,
  FullAnesthesiaRecord,
  MedSegment,
  MedTimingFields,
  MedicationItem,
  OutputItem,
  Page1Data,
  Page2Data,
  RemarkLine,
  VentilationInterval,
  VitalFormState,
  VitalPoint,
} from '../types/record';

export * from '../constants/record';

export interface InductionDrugEntry {
  name: string;
  concentration?: string;
  doseText: string;
}

type BolusMedWithInduction = BolusMedication & {
  isInduction?: boolean;
  inductionItems?: InductionDrugEntry[];
};

// ==================== 时间与用药分段纯函数 ====================

// 是否为按时间段描记的用药类型（持续泵注 / 吸入麻醉），二者共用分段、拖拽与时间轴渲染逻辑
export function isTimedMedType(type: string | undefined | null): boolean {
  return type === 'continuous' || type === 'inhalation';
}

// 类型守卫：Point 形态（单次推注）
export function isBolusMed(med: MedicationItem): med is BolusMedication {
  return med.type === 'bolus';
}

// 类型守卫：Stepwise 形态（持续泵注 / 吸入，带分段）
export function isIntervalMed(med: MedicationItem): med is ContinuousMedication {
  return med.type === 'continuous' || med.type === 'inhalation';
}

// 获取某条持续用药的标准化时间段数组
export function getMedSegments(med: MedTimingFields | null | undefined): MedSegment[] {
  if (Array.isArray(med?.segments) && med.segments.length > 0) {
    return med.segments.map((s) => ({
      startMin: Math.max(0, Math.min(MAX_MINUTES, Number(s.startMin) || 0)),
      endMin: Math.max(0, Math.min(MAX_MINUTES, Number(s.endMin) || 0)),
      doseText: s.doseText ?? '',
      oxygenConcentration:
        s.oxygenConcentration == null ? undefined : String(s.oxygenConcentration),
      targetDose: s.targetDose == null ? undefined : String(s.targetDose),
      running: s.running === true,
      runningStartedAt: s.runningStartedAt,
    }));
  }
  return [
    {
      startMin: Math.max(0, Math.min(MAX_MINUTES, Number(med?.startMin) || 0)),
      endMin: Math.max(0, Math.min(MAX_MINUTES, Number(med?.endMin) || 0)),
      doseText: med?.doseText ?? '',
      oxygenConcentration:
        (med as { oxygenConcentration?: unknown } | null | undefined)?.oxygenConcentration == null
          ? undefined
          : String(
              (med as { oxygenConcentration?: unknown } | null | undefined)?.oxygenConcentration
            ),
    },
  ];
}

// 解析分钟输入：必须是 0~MAX_MINUTES 的整数，否则返回 null
export function parseMinute(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_MINUTES) return null;
  return n;
}

/** 分钟吸附到 5min 整数时间轴（0/5/10/15…），与画布竖网格线一致；钳制到 0~MAX_MINUTES。
 *  体征标记点只能描记在这些网格线上，不允许落在两条网格线之间的空格。 */
export function snapVitalMinute(min: number): number {
  const n = Number(min);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_MINUTES, Math.round(n / STEP_MIN) * STEP_MIN));
}

// 自定义监测项目归一：固定两行（PEEP 下方两行空白监测行），名称去首尾空格限长，
// 数值点按 5min 网格吸附、同分钟后者覆盖、空值丢弃、按分钟升序；非数组/脏数据回退为空行。
export function normalizeCustomMonitors(raw: unknown): CustomMonitorItem[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: CustomMonitorItem[] = [];
  for (let slot = 0; slot < CUSTOM_MONITOR_SLOT_COUNT; slot += 1) {
    const item = (list[slot] ?? {}) as Partial<CustomMonitorItem> | null;
    const name =
      item && typeof item.name === 'string' ? item.name.trim().slice(0, 20) : '';
    const pointsRaw = item && Array.isArray(item.points) ? item.points : [];
    const byMin = new Map<number, string>();
    for (const point of pointsRaw) {
      const rawMin = Number((point as { min?: unknown } | null)?.min);
      const rawValue = (point as { value?: unknown } | null)?.value;
      const value = typeof rawValue === 'string' ? rawValue.trim() : String(rawValue ?? '').trim();
      if (!Number.isFinite(rawMin) || rawMin < 0 || rawMin > MAX_MINUTES || !value) continue;
      const min = snapVitalMinute(rawMin);
      byMin.set(min, value.slice(0, 16));
    }
    out.push({
      name,
      points: Array.from(byMin.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([min, value]) => ({ min, value })),
    });
  }
  return out;
}

// 解析可选数值输入：空 -> null；非法 -> NaN
export function parseOptionalNumber(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

// 在已有分段中插入新时段：与新时段重叠的旧段会被裁剪或拆分
export function applyRateSegment(segs: MedSegment[], next: MedSegment): MedSegment[] {
  const out: MedSegment[] = [];
  for (const s of segs) {
    if (s.endMin <= next.startMin || s.startMin >= next.endMin) {
      out.push(s);
      continue;
    }
    if (s.startMin < next.startMin) out.push({ ...s, endMin: next.startMin });
    if (s.endMin > next.endMin) out.push({ ...s, startMin: next.endMin });
  }
  out.push(next);
  return out.sort((a, b) => a.startMin - b.startMin);
}

// 由分段推导持续用药的兼容字段（startMin / endMin / doseText）
export function withSegments(
  med: ContinuousMedication,
  segs: MedSegment[]
): ContinuousMedication {
  const first = segs[0];
  return {
    ...med,
    segments: segs,
    startMin: first ? first.startMin : med.startMin,
    endMin: segs.reduce((mx, x) => Math.max(mx, x.endMin), 0),
    doseText: first ? first.doseText : med.doseText,
  };
}

// ==================== 分页与窗口裁剪纯函数 ====================

export function pageWindow(pi: number): { ws: number; we: number } {
  return { ws: pi * PAGE_MINUTES, we: (pi + 1) * PAGE_MINUTES };
}

// 点状数据是否落在本页窗口内（两端含边界）
export function inWindow(min: unknown, ws: number, we: number): boolean {
  const m = Number(min);
  return Number.isFinite(m) && m >= ws && m <= we;
}

// 区间数据按窗口裁剪；不相交返回 null
export function clipToWindow(
  a: unknown,
  b: unknown,
  ws: number,
  we: number
): [number, number] | null {
  const s0 = Number(a);
  const e0 = Number(b);
  if (!Number.isFinite(s0) || !Number.isFinite(e0)) return null;
  if (e0 <= s0) return s0 >= ws && s0 <= we ? [s0, s0] : null;
  const s = Math.max(s0, ws);
  const e = Math.min(e0, we);
  return e > s ? [s, e] : null;
}

// 记录中出现过的最大分钟偏移
export function contentMaxMinute(tl: Partial<Page1Data['timeline']> | undefined): number {
  let mx = 0;
  const bump = (v: unknown) => {
    const n = Number(v);
    if (Number.isFinite(n) && n > mx) mx = n;
  };
  (tl?.vitals || []).forEach((v) => bump(v.min));
  (tl?.events || []).forEach((e) => bump(e.min));
  (tl?.outputs || []).forEach((o) => bump(o.atMin));
  (tl?.fluids || []).forEach((f) => {
    bump(f.startMin);
    bump(f.endMin);
  });
  (tl?.medications || []).forEach((m) => {
    if (isIntervalMed(m)) getMedSegments(m).forEach((sg) => bump(sg.endMin));
    else bump(m.atMin);
  });
  return mx;
}

// 数据（含该页备注文字）必须容纳的最少页数
export function contentPageCount(tl: Partial<Page1Data['timeline']> | undefined): number {
  const byTime = Math.ceil(contentMaxMinute(tl) / PAGE_MINUTES);
  const rb = Array.isArray(tl?.remarksByPage) ? tl.remarksByPage : [];
  let lastRemarkPage = 0;
  rb.forEach((t, i) => {
    if (String(t || '').trim()) lastRemarkPage = Math.max(lastRemarkPage, i + 1);
  });
  return Math.min(MAX_PAGES, Math.max(1, byTime, lastRemarkPage));
}

// 实际页数 = max(数据需要的页数, 用户手动增加后的页数)
export function totalPageCount(tl: Partial<Page1Data['timeline']> | undefined): number {
  const want = Number.isInteger(tl?.pageCount) ? (tl!.pageCount as number) : 1;
  return Math.min(MAX_PAGES, Math.max(contentPageCount(tl), want, 1));
}

// 第 1 页备注沿用 timeline.remarks（兼容旧数据），其余页存 remarksByPage[pi]
export function getPageRemarks(
  tl: Partial<Page1Data['timeline']> | undefined,
  pi: number
): string {
  if (pi === 0) return tl?.remarks || '';
  return (Array.isArray(tl?.remarksByPage) ? tl.remarksByPage[pi] : '') || '';
}

// 将分钟偏移量转换为 HH:MM 刻度文本
export function formatOffsetClock(startTimeStr: string | undefined, offsetMin: number): string {
  try {
    const parts = (startTimeStr || '08:00').split(':');
    const baseH = parseInt(parts[0], 10);
    const baseM = parseInt(parts[1], 10);
    if (Number.isNaN(baseH) || Number.isNaN(baseM)) return `${offsetMin}m`;
    const total = baseH * 60 + baseM + offsetMin;
    const h = Math.floor((((total % 1440) + 1440) % 1440) / 60);
    const m = Math.floor((((total % 1440) + 1440) % 1440) % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  } catch {
    return `${offsetMin}m`;
  }
}

// 取系统当前时刻（HH:MM），用于新建记录单时预填“开始时间”
export function nowClockHM(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** 操作标记行 @ 自由备注的序号：按记录内所有 @ 标记的时刻升序编号（1、2、3…），
 *  同一时刻按 id 稳定排序；新增/删除/拖动后编号随时刻重新分配。 */
export function freeNoteSequenceMap(events: EventItem[]): Map<string, number> {
  return new Map(
    (events || [])
      .filter((ev) => ev.type === 'free_note')
      .slice()
      .sort((a, b) => a.min - b.min || String(a.id).localeCompare(String(b.id)))
      .map((ev, i) => [ev.id, i + 1])
  );
}

/** 操作标记行 @ 自由备注在备注栏的文案：`@序号 内容`（无文字内容时返回空串，不占备注行）。 */
export function formatFreeNoteRemark(
  event: { note?: string },
  seq: number
): string {
  const note = String(event.note ?? '').trim();
  if (!note) return '';
  return `@${Math.max(1, Math.round(Number(seq) || 1))} ${note}`;
}

// 以记录开始时间（HH:MM）为零点，计算系统当前时刻对应的分钟偏移。
// 跨零点时自动加 24 小时；返回带小数的分钟（含秒），便于线段平滑延长。
export function elapsedMinuteFromClock(
  startTimeStr: string | undefined,
  date: Date = new Date()
): number {
  const parts = (startTimeStr || '08:00').split(':');
  const baseH = parseInt(parts[0], 10);
  const baseM = parseInt(parts[1], 10);
  if (Number.isNaN(baseH) || Number.isNaN(baseM)) return 0;
  const nowMin = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
  let diff = nowMin - (baseH * 60 + baseM);
  if (diff < -12 * 60) diff += 24 * 60; // 记录开始时间在前一日
  return Math.max(0, Math.min(MAX_MINUTES, diff));
}

// 判断第 1 页是否仍是空记录单（未填患者姓名，且时间轴无任何数据）
export function isBlankPage1(p1: Page1Data | undefined | null): boolean {
  if (!p1) return true;
  const tl = p1.timeline;
  const isEmptyArray = (v: unknown) => !Array.isArray(v) || v.length === 0;
  return (
    !(p1.patient?.name || '').trim() &&
    isEmptyArray(tl?.medications) &&
    isEmptyArray(tl?.fluids) &&
    isEmptyArray(tl?.outputs) &&
    isEmptyArray(tl?.vitals) &&
    isEmptyArray(tl?.events)
  );
}

// ==================== 备注折行与排版计算 ====================

export function estimateTextWidth(str: unknown, fontSize: number): number {
  let w = 0;
  for (const ch of String(str)) {
    const c = ch.codePointAt(0) || 0;
    if (c === 32) w += 0.32;
    else if (c < 128) w += /[0-9A-Z]/.test(ch) ? 0.62 : /[a-z]/.test(ch) ? 0.56 : 0.5;
    else if (c < 0x2000) w += 0.7;
    else w += 1;
  }
  return w * fontSize;
}

export function wrapByWidth(text: unknown, maxWidth: number, fontSize: number): string[] {
  const out: string[] = [];
  for (const para of String(text ?? '').split(/\r?\n/)) {
    if (para === '') {
      out.push('');
      continue;
    }
    let cur = '';
    let w = 0;
    for (const ch of Array.from(para)) {
      const cw = estimateTextWidth(ch, fontSize);
      if (cur && w + cw > maxWidth) {
        const sp = cur.lastIndexOf(' ');
        if (
          ch !== ' ' &&
          ch.charCodeAt(0) < 128 &&
          cur.charCodeAt(cur.length - 1) < 128 &&
          cur[cur.length - 1] !== ' ' &&
          sp > 0
        ) {
          out.push(cur.slice(0, sp));
          cur = cur.slice(sp + 1) + ch;
        } else {
          out.push(cur);
          cur = ch;
        }
        w = estimateTextWidth(cur, fontSize);
      } else {
        cur += ch;
        w += cw;
      }
    }
    out.push(cur);
  }
  return out;
}

export function layoutRemarks({
  bolus,
  remarks,
  maxWidth,
  fontSize = REM_FONT,
}: {
  bolus: BolusMedWithInduction[];
  remarks: string;
  maxWidth: number;
  fontSize?: number;
}): {
  lines: RemarkLine[];
  truncated: boolean;
  totalLines: number;
  height: number;
} {
  // 备注区横向分 3 列（不画列线），单列宽度按可用宽度与列间距均分
  const colWidth = Math.max(80, (maxWidth - (REM_COLS - 1) * REM_COL_GAP) / REM_COLS);
  const colStep = colWidth + REM_COL_GAP;

  // 每条用药记录独占一行，行高固定；一行宽度不够时折到下一行空白处继续记录。
  // edit 携带来源用药信息，供备注栏就地编辑写回（结构对齐 RemarkLine['edit']）。
  type RemarkEdit = NonNullable<RemarkLine['edit']>;
  const bolusLines: Array<{ parts: Array<{ seq?: number; rest: string }>; edit?: RemarkEdit }> = [];

  // 按治疗序号分组：同一时间点的多种药物共用一个序号，在该序号下逐条记录（类似麻醉诱导）
  const seqGroups = new Map<number, BolusMedWithInduction[]>();
  for (const bm of bolus) {
    const seqNo = Number(bm.seqNo) || 0;
    if (!seqGroups.has(seqNo)) seqGroups.set(seqNo, []);
    seqGroups.get(seqNo)!.push(bm);
  }

  for (const [seqNo, group] of seqGroups) {
    const prefix = `(${seqNo})`;
    // 同组若有麻醉诱导或多种药物，用「(序号) 标签」作表头，下面逐条列出药物
    const induction = group.find(
      (bm) =>
        Boolean(bm.isInduction) &&
        Array.isArray(bm.inductionItems) &&
        bm.inductionItems.length > 0
    );
    const hasMultiple = group.length > 1;

    if (induction || hasMultiple) {
      const label = induction ? '麻醉诱导' : '同时用药';
      // 组表头只显示「(序号) 标签」，不再附带 i.v. 等给药途径
      const headerFull = `${prefix} ${label}`;

      for (const piece of wrapByWidth(headerFull, colWidth, fontSize)) {
        bolusLines.push({
          parts: piece.startsWith(prefix)
            ? [{ seq: seqNo, rest: piece.slice(prefix.length) }]
            : [{ rest: piece }],
        });
      }

      // 麻醉诱导：与「同时用药」同构——逐药一行「· 药名：剂量 途径」，
      // 给药途径是诱导记录级字段（明细项本身不带 route），各明细行共用它。
      if (induction) {
        const inductionRoute = induction.route ?? '';
        induction.inductionItems!.forEach((drug, drugIndex) => {
          const drugLine = `  · ${drug.name}：${drug.doseText}${inductionRoute ? ` ${inductionRoute}` : ''}`;
          const edit = {
            medId: induction.id,
            drugIndex,
            name: drug.name,
            doseText: drug.doseText,
            route: inductionRoute,
          };
          for (const piece of wrapByWidth(drugLine, colWidth, fontSize)) {
            bolusLines.push({ parts: [{ rest: piece }], edit });
          }
        });
      } else {
        for (const bm of group) {
          const cleanName = (bm.name || '').replace(/\s*\(.*?\)\s*$/, '');
          const drugLine = `  · ${cleanName}：${bm.doseText}${bm.route ? ` ${bm.route}` : ''}`;
          const edit = {
            medId: bm.id,
            name: cleanName,
            doseText: bm.doseText,
            route: bm.route ?? '',
          };
          for (const piece of wrapByWidth(drugLine, colWidth, fontSize)) {
            bolusLines.push({ parts: [{ rest: piece }], edit });
          }
        }
      }
      continue;
    }

    // 单条用药：沿用原单行格式
    const bm = group[0];
    const cleanName = (bm.name || '').replace(/\s*\(.*?\)\s*$/, '');
    const dosePart = bm.doseText ? ` ${bm.doseText}` : '';
    const routePart = bm.route ? ` ${bm.route}` : '';
    const rest = ` ${cleanName}${dosePart}${routePart}；`;
    const full = prefix + rest;
    const edit = {
      medId: bm.id,
      name: cleanName,
      doseText: bm.doseText,
      route: bm.route ?? '',
    };

    // 每条记录独占一行；超宽时 wrapByWidth 折到下一行空白处
    const pieces = wrapByWidth(full, colWidth, fontSize);
    pieces.forEach((piece, i) => {
      bolusLines.push({
        parts: [i === 0 ? { seq: seqNo, rest: piece.slice(prefix.length) } : { rest: piece }],
        edit,
      });
    });
  }

  const remarkLines = remarks
    ? wrapByWidth(remarks, colWidth, fontSize).map((text) => ({ text }))
    : [];

  let all: Array<Omit<RemarkLine, 'y' | 'x'>> = [
    ...bolusLines.map((l) => ({ ...l, kind: 'bolus' as const })),
    ...remarkLines.map((l) => ({ ...l, kind: 'remark' as const })),
  ];
  const totalLines = all.length;
  // 三列总容量：先填满第一列，再依次流到第二、三列；全部填满才截断
  const totalCapacity = REM_COLS * REM_MAX_LINES;
  const truncated = totalLines > totalCapacity;
  if (truncated) {
    all = [
      ...all.slice(0, totalCapacity - 1),
      { text: '…（备注过长，余下内容未显示）', kind: 'warn' as const, warn: true },
    ];
  }

  // 列优先排布：单列最多 REM_MAX_LINES 行，超过则流入下一列；行高固定 REM_LINE_H
  const lines: RemarkLine[] = all.map((l, i) => ({
    ...l,
    x: Math.floor(i / REM_MAX_LINES) * colStep,
    y: 17 + (i % REM_MAX_LINES) * REM_LINE_H,
  }));
  const rowsUsed = Math.min(REM_MAX_LINES, Math.max(1, all.length));
  const height = Math.max(REM_MIN_H, lines.length ? 17 + (rowsUsed - 1) * REM_LINE_H + 14 : REM_MIN_H);
  return { lines, truncated, totalLines, height };
}

// ==================== 体征表单校验与临床计算 ====================

export interface ValidateVitalResult {
  errors: string[];
  entry: VitalPoint;
}

export function vitalToForm(v: Partial<VitalPoint>): VitalFormState {
  const f = (x: number | null | undefined) => (x === null || x === undefined ? '' : x);
  return {
    min: v.min ?? 0,
    sbp: f(v.sbp),
    dbp: f(v.dbp),
    map: f(v.map),
    hr: f(v.hr),
    spo2: f(v.spo2),
    etco2: f(v.etco2),
    bis: f(v.bis),
    tidalVolume: f(v.tidalVolume),
    airwayPressure: f(v.airwayPressure),
    peep: f(v.peep),
    temp: f(v.temp),
    respRate: '',
    mechanicalVent: Boolean(v.mechanicalVent),
    bpFromMap: v.bpFromMap === true,
  };
}

/** 平均动脉压 = (收缩压 + 2 × 舒张压) / 3，四舍五入；任一项缺失返回 null。 */
export function derivedMap(
  sbp: number | null | undefined,
  dbp: number | null | undefined
): number | null {
  if (sbp === null || sbp === undefined || dbp === null || dbp === undefined) return null;
  if (!Number.isFinite(sbp) || !Number.isFinite(dbp)) return null;
  return Math.round((sbp + 2 * dbp) / 3);
}

/**
 * 按收缩压/舒张压刷新平均压；任一项缺失时置空。
 * 画布落 MAP 反推血压的点例外：map 是独立录入值，不能被公式覆盖。
 */
export function withDerivedMap<
  T extends { sbp: number | null; dbp: number | null; map: number | null; bpFromMap?: boolean }
>(point: T): T {
  if (point.bpFromMap === true) return point;
  const map = derivedMap(point.sbp, point.dbp);
  return point.map === map ? point : { ...point, map };
}

export function validateVitalForm(form: VitalFormState): ValidateVitalResult {
  const errors: string[] = [];
  const min = parseMinute(form.min);
  if (min === null) errors.push(`记录时间须为 0~${MAX_MINUTES} 的整数`);

  const ranges: Array<[keyof VitalFormState, string, number, number]> = [
    ['sbp', '收缩压', 20, BP_VALUE_MAX],
    ['dbp', '舒张压', 20, BP_VALUE_MAX],
    ['map', '平均压', 20, BP_VALUE_MAX],
    ['hr', '脉搏', 20, BP_VALUE_MAX],
    ['spo2', 'SPO2(%)', 50, 100],
    ['etco2', 'ETCO2(mmHg)', 0, 120],
    ['bis', '麻醉深度监测(BIS)', 0, 100],
    ['tidalVolume', '潮气量(ml)', 0, 2000],
    ['airwayPressure', '气道压(cmH2O)', 0, 100],
    ['peep', 'PEEP(cmH2O)', 0, 50],
    ['temp', '体温', 12, 40],
  ];
  const vals: Record<string, number | null> = {};
  for (const [key, label, lo, hi] of ranges) {
    const n = parseOptionalNumber(form[key]);
    if (Number.isNaN(n)) errors.push(`${label}不是有效数字`);
    else if (n !== null && (n < lo || n > hi)) errors.push(`${label}应在 ${lo}~${hi} 之间`);
    vals[key] = n;
  }

  if (vals.sbp !== null && vals.dbp !== null && !Number.isNaN(vals.sbp) && !Number.isNaN(vals.dbp)) {
    if (vals.dbp >= vals.sbp) errors.push('舒张压须低于收缩压');
  }
  // 平均压常规由收缩压/舒张压派生；画布落 MAP 反推的点保留独立录入的平均压。
  if (form.bpFromMap !== true) {
    vals.map = derivedMap(
      Number.isNaN(vals.sbp) ? null : vals.sbp,
      Number.isNaN(vals.dbp) ? null : vals.dbp
    );
  }

  const respRaw = parseOptionalNumber(form.respRate);
  if (Number.isNaN(respRaw)) errors.push('呼吸不是有效数字');
  else if (respRaw !== null && (respRaw < RESP_RATE_MIN || respRaw > RESP_RATE_MAX)) {
    errors.push(`呼吸应在 ${RESP_RATE_MIN}~${RESP_RATE_MAX} 之间`);
  }
  const hasAny =
    ['sbp', 'dbp', 'map', 'hr', 'spo2', 'etco2', 'bis', 'tidalVolume', 'airwayPressure', 'peep', 'temp'].some(
      (k) => vals[k] !== null && !Number.isNaN(vals[k])
    ) ||
    (respRaw !== null && !Number.isNaN(respRaw));
  if (!hasAny) errors.push('至少填写一项体征数值或呼吸');

  return {
    errors,
    entry: {
      // 记录时间按输入的任意分钟独立保存（不吸附到 5min 网格）；
      // 画布描记时再吸附到 5min 网格显示，实现「数据精确 / 显示吸附」分离
      min: min ?? 0,
      sbp: vals.sbp ?? null,
      dbp: vals.dbp ?? null,
      map: vals.map ?? null,
      hr: vals.hr ?? null,
      spo2: vals.spo2 ?? null,
      etco2: vals.etco2 ?? null,
      bis: vals.bis ?? null,
      tidalVolume: vals.tidalVolume ?? null,
      airwayPressure: vals.airwayPressure ?? null,
      peep: vals.peep ?? null,
      temp: vals.temp ?? null,
      mechanicalVent: Boolean(form.mechanicalVent),
      ...(form.bpFromMap === true ? { bpFromMap: true } : {}),
    },
  };
}

/**
 * 年龄文本规范化：按儿科精度写法归一。
 * 新生儿精确到天（28d → 28天）、婴儿精确到月（6m → 6月）、
 * 幼儿及学龄前精确到几岁几月（2y3m → 2岁3月）、学龄期及以后写周岁（7y → 7岁）。
 * 按用户输入格式归一；纯数字按周岁处理（45 → 45岁）。
 */
export function normalizeAgeText(text: string): string {
  const raw = String(text ?? '').trim();
  if (!raw) return '';
  const compact = raw.replace(/\s+/g, '');
  let match = compact.match(/^(\d+(?:\.\d+)?)(?:天|d|days?)$/i);
  if (match) return `${match[1]}天`;
  match = compact.match(/^(\d+(?:\.\d+)?)(?:月|m|months?)$/i);
  if (match) return `${match[1]}月`;
  match = compact.match(/^(\d+(?:\.\d+)?)(?:岁|y|years?)(\d+(?:\.\d+)?)(?:月|m)$/i);
  if (match) return `${match[1]}岁${match[2]}月`;
  match = compact.match(/^(\d+(?:\.\d+)?)(?:岁|y|years?)$/i);
  if (match) return `${match[1]}岁`;
  // 只填数字默认按周岁
  if (/^\d+(?:\.\d+)?$/.test(compact)) return `${compact}岁`;
  return raw;
}

// 计算 BMI
export function calculateBmi(heightCm: string, weightKg: string): string {
  const h = parseFloat(heightCm);
  const w = parseFloat(weightKg);
  if (!h || !w || h <= 0) return '';
  const meter = h / 100;
  return (w / (meter * meter)).toFixed(1);
}

// 计算 Modified Aldrete 总分
export function calculateAldreteTotal(breakdown?: Record<string, number>): number {
  const b = breakdown || {};
  return (
    (Number(b.activity) || 0) +
    (Number(b.respiration) || 0) +
    (Number(b.circulation) || 0) +
    (Number(b.consciousness) || 0) +
    (Number(b.oxygen) || 0)
  );
}

// 计算抢救记录 6 小时补齐时限状态
export function getRescueWindowInfo(rescueEventTime: string): { text: string; urgent: boolean } {
  if (!rescueEventTime) return { text: '未设置抢救发生时间', urgent: false };
  const eventMs = new Date(rescueEventTime).getTime();
  if (Number.isNaN(eventMs)) return { text: '时间格式无效', urgent: false };
  const deadlineMs = eventMs + 6 * 3600 * 1000;
  const nowMs = Date.now();
  const diffHours = ((deadlineMs - nowMs) / 3600000).toFixed(1);
  const deadlineStr = new Date(deadlineMs).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  if (nowMs <= deadlineMs) {
    return {
      text: `6h 补齐截止: ${deadlineStr}（剩余约 ${diffHours}h）`,
      urgent: false,
    };
  }
  return {
    text: `已超过抢救后 6h 补齐建议时限（截止: ${deadlineStr}）`,
    urgent: true,
  };
}

// ==================== 示例与空白数据工厂 ====================

export function createSamplePage1(): Page1Data {
  return {
    meta: {
      hospitalName: '南京国际医院',
      pageText: '页码: 第 1 页/共 1 页',
      department: '麻醉科',
      ward: '普外一病区',
      bedNo: '12',
      medicalRecordNo: '2026112601',
    },
    patient: {
      name: '张伟',
      gender: '男',
      age: '48岁',
      heightCm: '174',
      weightKg: '72',
      dateYear: '2026',
      dateMonth: '11',
      dateDay: '26',
      asaGrade: 'Ⅱ',
      isEmergency: false,
      isElective: true,
      fastingYes: true,
      fastingNo: false,
      specialNotes: '术前心肺功能尚可，无药物过敏史，常规禁食禁饮。',
      preopDiagnosis: '胆囊结石伴慢性胆囊炎',
      plannedSurgery: '腹腔镜胆囊切除术',
      premedication: '无',
      premedicationDose: '',
      surgicalPosition: '平卧位',
    },
    timeline: {
      startTime: '08:30',
      medications: [
        {
          id: 'med-1',
          name: '丙泊酚',
          concentration: '10mg/ml',
          type: 'continuous',
          startMin: 10,
          endMin: 80,
          doseText: '20',
          segments: [
            { startMin: 10, endMin: 40, doseText: '20' },
            { startMin: 40, endMin: 80, doseText: '25' },
          ],
        },
        {
          id: 'med-2',
          name: '瑞芬太尼',
          concentration: '20μg/ml',
          type: 'continuous',
          startMin: 10,
          endMin: 80,
          doseText: '20',
          segments: [{ startMin: 10, endMin: 80, doseText: '20' }],
        },
        {
          id: 'med-3',
          name: '舒芬太尼',
          concentration: '5μg/ml',
          type: 'bolus',
          atMin: 5,
          doseText: '25μg',
          route: 'i.v.',
        },
      ],
      fluids: [
        {
          id: 'fld-1',
          name: '晶体液 (ml)',
          category: 'infusion',
          startMin: 0,
          endMin: 90,
          doseText: '500ml',
        },
        {
          id: 'fld-2',
          name: '输血 (血型)',
          category: 'transfusion',
          startMin: 35,
          endMin: 55,
          doseText: 'O型 2U',
        },
      ],
      outputs: [{ id: 'out-1', atMin: 85, label: '尿量/出血', valueText: '150ml / 20ml' }],
      vitals: [
        { min: 0, sbp: 132, dbp: 82, map: 99, hr: 78, spo2: 99, etco2: null, bis: null, tidalVolume: null, airwayPressure: null, peep: null, temp: 36.5, mechanicalVent: false },
        { min: 5, sbp: 124, dbp: 76, map: 92, hr: 74, spo2: 100, etco2: null, bis: null, tidalVolume: null, airwayPressure: null, peep: null, temp: 36.5, mechanicalVent: false },
        { min: 10, sbp: 112, dbp: 68, map: 83, hr: 68, spo2: 100, etco2: 36, bis: 46, tidalVolume: 480, airwayPressure: 18, peep: 5, temp: 36.4, mechanicalVent: true },
        { min: 15, sbp: 118, dbp: 74, map: 89, hr: 72, spo2: 100, etco2: 37, bis: 44, tidalVolume: 480, airwayPressure: 17, peep: 5, temp: 36.4, mechanicalVent: true },
        { min: 20, sbp: 126, dbp: 80, map: 95, hr: 76, spo2: 99, etco2: 38, bis: 45, tidalVolume: 500, airwayPressure: 19, peep: 5, temp: 36.3, mechanicalVent: true },
        { min: 30, sbp: 121, dbp: 75, map: 90, hr: 71, spo2: 99, etco2: 37, bis: 43, tidalVolume: 500, airwayPressure: 18, peep: 6, temp: 36.2, mechanicalVent: true },
        { min: 45, sbp: 116, dbp: 71, map: 86, hr: 69, spo2: 100, etco2: 36, bis: 42, tidalVolume: 490, airwayPressure: 18, peep: 6, temp: 36.1, mechanicalVent: true },
        { min: 60, sbp: 119, dbp: 73, map: 88, hr: 70, spo2: 100, etco2: 37, bis: 45, tidalVolume: 500, airwayPressure: 17, peep: 5, temp: 36.1, mechanicalVent: true },
        { min: 75, sbp: 122, dbp: 74, map: 90, hr: 72, spo2: 100, etco2: 36, bis: 48, tidalVolume: 480, airwayPressure: 18, peep: 5, temp: 36.0, mechanicalVent: true },
        { min: 85, sbp: 125, dbp: 78, map: 94, hr: 75, spo2: 99, etco2: 35, bis: 68, tidalVolume: null, airwayPressure: null, peep: null, temp: 36.2, mechanicalVent: false },
      ],
      ventilations: [{ id: 'vent-sample-1', startMin: 10, endMin: 75, frequency: 12 }],
      events: [
        { id: 'ev-1', min: 5, type: 'anesthesia_start', note: '诱导开始' },
        { id: 'ev-2', min: 10, type: 'intubation', note: '气管插管顺利' },
        { id: 'ev-3', min: 15, type: 'surgery_start', note: '气腹建立' },
        { id: 'ev-4', min: 80, type: 'surgery_end', note: '术毕关腹' },
        { id: 'ev-5', min: 85, type: 'extubation', note: '拔管后呼吸平稳' },
      ],
      freshGasFlowText: '',
      remarks: '',
      remarksByPage: [],
      pageCount: 1,
    },
    footer: {
      actualSurgery: '腹腔镜胆囊切除术',
      anesthesiaMethod: '全身麻醉（气管内插管）',
      surgeon: '黄强',
      surgeon2: '杨帆',
      surgeon3: '',
      anesthesiologist: '陈静',
      anesthesiologist2: '王芳',
      anesthesiaNurse: '周敏',
      scrubNurse: '赵芳',
      circulatingNurse: '孙丽',
    },
  };
}

export function createBlankPage1(): Page1Data {
  const now = new Date();
  return {
    meta: {
      hospitalName: '南京国际医院',
      pageText: '页码: 第 1 页/共 1 页',
      department: '',
      ward: '',
      bedNo: '',
      medicalRecordNo: '',
    },
    patient: {
      name: '',
      gender: '',
      age: '',
      heightCm: '',
      weightKg: '',
      dateYear: String(now.getFullYear()),
      dateMonth: String(now.getMonth() + 1).padStart(2, '0'),
      dateDay: String(now.getDate()).padStart(2, '0'),
      asaGrade: ASA_GRADE_DEFAULT,
      isEmergency: false,
      // 默认勾选「择期」与「术前禁食(是)」，与急诊/未禁食互斥
      isElective: true,
      fastingYes: true,
      fastingNo: false,
      specialNotes: '',
      preopDiagnosis: '',
      plannedSurgery: '',
      premedication: '无',
      premedicationDose: '',
      surgicalPosition: '平卧位',
    },
    timeline: {
      startTime: nowClockHM(),
      medications: [],
      fluids: [],
      outputs: [],
      vitals: [],
      ventilations: [],
      events: [],
      customMonitors: normalizeCustomMonitors([]),
      freshGasFlowText: '',
      remarks: '',
      remarksByPage: [],
      pageCount: 1,
    },
    footer: {
      actualSurgery: '',
      anesthesiaMethod: '',
      surgeon: '',
      surgeon2: '',
      surgeon3: '',
      anesthesiologist: '',
      anesthesiologist2: '',
      anesthesiaNurse: '',
      scrubNurse: '',
      circulatingNurse: '',
    },
  };
}

export function createSamplePage2(recordId = 'sample-2026112601'): Page2Data {
  return {
    recordId,
    meta: {
      hospitalName: '南京国际医院',
      pageText: '页码: 第 2 页/共 2 页',
      department: '麻醉科',
      ward: '普外一病区',
      bedNo: '12',
      medicalRecordNo: '2026112601',
    },
    generalAnesthesia: {
      enabled: true,
      induction: {
        rapid: true,
        slow: false,
        awakeIntubation: false,
      },
      intubation: {
        enabled: true,
        tracheal: true,
        bronchial: false,
        bronchialSide: '',
        route: '经口',
        tubeSize: '7.5#',
        depthCm: '22',
        cuff: '正常',
      },
      lma: {
        enabled: false,
        size: '',
      },
      maintenance: '丙泊酚 + 瑞芬太尼全凭静脉维持',
      mac: false,
    },
    neuraxialAnesthesia: {
      enabled: false,
      subarachnoid: false,
      epidural: false,
      cse: false,
      caudal: false,
      punctureSite: '',
      catheter: '',
      depthCm: '',
      blockLevel: '',
      drugs: '',
    },
    regionalBlock: {
      enabled: false,
      site: '',
      blockRange: '',
      catheter: '',
      depthCm: '',
      drugs: '',
    },
    invasiveProcedures: {
      enabled: false,
      arterialLine: false,
      centralVenous: false,
      other: '',
    },
    middleNotes: '诱导过程顺利，插管一次成功，术中生命体征平稳。',
    dischargePacu: {
      extubationPlace: '手术室',
      extubationTime: '09:55',
      preExtubationChecks: {
        lungInflation3x: true,
        suctionCompleted: true,
        ngTubeAspirated: false,
      },
      muscleStrength: '肌力恢复良好，可抬头及握拳',
      coughSwallowReflex: '咳嗽及吞咽反射恢复',
      consciousness: '完全清醒',
      pca: '无',
      blockLevelOrRange: '',
      destination: '恢复室 (PACU)',
      modifiedAldreteScore: '10',
      aldreteBreakdown: {
        activity: 2,
        respiration: 2,
        circulation: 2,
        consciousness: 2,
        oxygen: 2,
      },
      pacuNotes: '入 PACU 观察平稳，无恶心呕吐及出血倾向。',
    },
    specialIncidents: {
      hasSpecial: false,
      description: '',
      rescueEventTime: '',
      rescueStaff: '',
    },
  };
}

export function createBlankPage2(recordId = ''): Page2Data {
  return {
    recordId,
    meta: {
      hospitalName: '南京国际医院',
      pageText: '页码: 第 2 页/共 2 页',
      department: '',
      ward: '',
      bedNo: '',
      medicalRecordNo: '',
    },
    generalAnesthesia: {
      enabled: false,
      induction: {
        rapid: false,
        slow: false,
        awakeIntubation: false,
      },
      intubation: {
        enabled: false,
        tracheal: false,
        bronchial: false,
        bronchialSide: '',
        route: '',
        tubeSize: '',
        depthCm: '',
        cuff: '',
      },
      lma: {
        enabled: false,
        size: '',
      },
      maintenance: '',
      mac: false,
    },
    neuraxialAnesthesia: {
      enabled: false,
      subarachnoid: false,
      epidural: false,
      cse: false,
      caudal: false,
      punctureSite: '',
      catheter: '',
      depthCm: '',
      blockLevel: '',
      drugs: '',
    },
    regionalBlock: {
      enabled: false,
      site: '',
      blockRange: '',
      catheter: '',
      depthCm: '',
      drugs: '',
    },
    invasiveProcedures: {
      enabled: false,
      arterialLine: false,
      centralVenous: false,
      other: '',
    },
    middleNotes: '',
    dischargePacu: {
      extubationPlace: '',
      extubationTime: '',
      preExtubationChecks: {
        lungInflation3x: false,
        suctionCompleted: false,
        ngTubeAspirated: false,
      },
      muscleStrength: '',
      coughSwallowReflex: '',
      consciousness: '',
      pca: '',
      blockLevelOrRange: '',
      destination: '',
      modifiedAldreteScore: '',
      aldreteBreakdown: {},
      pacuNotes: '',
    },
    specialIncidents: {
      hasSpecial: false,
      description: '',
      rescueEventTime: '',
      rescueStaff: '',
    },
  };
}

export function createSampleFullRecord(): FullAnesthesiaRecord {
  const recordId = 'sample-2026112601';
  return {
    recordId,
    page1: createSamplePage1(),
    page2: createSamplePage2(recordId),
  };
}

export function createBlankFullRecord(): FullAnesthesiaRecord {
  const recordId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `rec-${Date.now()}`;
  return {
    recordId,
    page1: createBlankPage1(),
    page2: createBlankPage2(recordId),
  };
}

// ==================== 数据归一化与本地持久化 ====================

// ---- 时序三态升格：老数据补齐结构，规则见 SPEC 4.1.2（无损，不伪造时长） ----

function clampMinute(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_MINUTES, Math.round(n)));
}

function normalizeMedication(raw: unknown, index: number): MedicationItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;

  const baseName = String(o.name ?? '');
  // 结构化诱导明细归一化（老数据无明细时保持 undefined，稍后从 doseText 兜底拆分）
  const normalizedInductionItems = (): InductionDrugEntry[] | undefined => {
    if (!Array.isArray(o.inductionItems)) return undefined;
    const items = o.inductionItems
      .map((item): InductionDrugEntry | null => {
        const entry = (item ?? {}) as Record<string, unknown>;
        const name = String(entry.name ?? '').trim();
        const doseText = String(entry.doseText ?? '').trim();
        if (!name && !doseText) return null;
        return {
          name,
          concentration:
            entry.concentration == null ? undefined : String(entry.concentration),
          doseText,
        };
      })
      .filter((item): item is InductionDrugEntry => item !== null);
    return items;
  };

  const typeRaw = String(o.type ?? '');
  const hasAtMin = o.atMin !== undefined && o.atMin !== null && o.atMin !== '';
  const type: MedicationItem['type'] =
    typeRaw === 'bolus' || typeRaw === 'continuous' || typeRaw === 'inhalation'
      ? typeRaw
      : hasAtMin
        ? 'bolus'
        : 'continuous';

  const base = {
    id: String(o.id ?? '').trim() || `med-${index + 1}`,
    name: String(o.name ?? ''),
    concentration: o.concentration == null ? undefined : String(o.concentration),
    doseText: String(o.doseText ?? ''),
    // 氧气吸入的氧浓度（%），与氧流量分开记录
    oxygenConcentration:
      o.oxygenConcentration == null ? undefined : String(o.oxygenConcentration),
    // 血管活性药目标剂量（μg/kg/min）；老记录无此字段时保持缺省，时间轴沿用原显示
    targetDose: o.targetDose == null ? undefined : String(o.targetDose),
    seqNo: typeof o.seqNo === 'number' && Number.isFinite(o.seqNo) ? o.seqNo : undefined,
    // 麻醉诱导明细必须随归一化保留，否则刷新后实时汇总只能把「麻醉诱导」算成一味药
    isInduction: isInductionLabelMed(baseName, o.isInduction) ? true : undefined,
    inductionItems: normalizedInductionItems(),
  };

  // 老数据：诱导标签只在 doseText 里写了「药名 剂量；药名 剂量」，没有结构化明细。
  // 归一化时拆出逐药明细，供实时汇总、备注排版、用药面板共用同一份数据。
  if (base.isInduction && (!base.inductionItems || base.inductionItems.length === 0)) {
    const parsed = parseInductionDoseText(base.doseText);
    if (parsed.length > 0) {
      base.inductionItems = parsed.map((item) => ({
        name: item.name,
        doseText: item.doseText,
        concentration: item.concentration,
      }));
    }
  }

  // Point：单次推注，只需一个时刻
  if (type === 'bolus') {
    return {
      ...base,
      type: 'bolus',
      atMin: clampMinute(o.atMin),
      route: o.route == null ? undefined : String(o.route),
    };
  }

  // Stepwise：优先用 segments；缺失时由 startMin/endMin 升格为单段
  const rawSegs = Array.isArray(o.segments) ? o.segments : [];
  const segs: MedSegment[] = rawSegs.map((s) => {
    const seg = (s ?? {}) as Record<string, unknown>;
    return {
      startMin: clampMinute(seg.startMin),
      endMin: clampMinute(seg.endMin),
      doseText: String(seg.doseText ?? ''),
      oxygenConcentration:
        seg.oxygenConcentration == null ? undefined : String(seg.oxygenConcentration),
      targetDose: seg.targetDose == null ? undefined : String(seg.targetDose),
      running: seg.running === true,
      runningStartedAt:
        typeof seg.runningStartedAt === 'number' && Number.isFinite(seg.runningStartedAt)
          ? seg.runningStartedAt
          : undefined,
    };
  });

  if (segs.length === 0) {
    const start = clampMinute(o.startMin);
    const end = clampMinute(o.endMin);
    // 起止不可用时落零长度段：数据保留、渲染不可见，绝不编造时长
    segs.push({ startMin: start, endMin: end > start ? end : start, doseText: base.doseText });
  } else {
    segs.sort((a, b) => a.startMin - b.startMin);
  }

  const first = segs[0];
  return {
    ...base,
    type,
    segments: segs,
    startMin: first.startMin,
    endMin: segs.reduce((mx, x) => Math.max(mx, x.endMin), 0),
    doseText: base.doseText || first.doseText,
  };
}

function normalizeFluids(raw: unknown): Page1Data['timeline']['fluids'] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    const start = clampMinute(o.startMin);
    const end = clampMinute(o.endMin);
    return {
      id: String(o.id ?? '').trim() || `fld-${i + 1}`,
      name: String(o.name ?? ''),
      // 白名单收口：未知分类按输液处理，展示与统计口径不失效
      category: (['infusion', 'transfusion', 'plasma'].includes(String(o.category))
        ? String(o.category)
        : 'infusion') as FluidCategory,
      startMin: start,
      endMin: end > start ? end : start,
      doseText: String(o.doseText ?? ''),
    };
  });
}

function normalizeOutputs(raw: unknown): Page1Data['timeline']['outputs'] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    return {
      id: String(o.id ?? '').trim() || `out-${i + 1}`,
      atMin: clampMinute(o.atMin),
      label: String(o.label ?? ''),
      valueText: String(o.valueText ?? ''),
    };
  });
}

// 体征采样点去重：同一分钟只允许存在一个采样点、每种标记（v/^/●）各一个。
// 合并口径：按字段优先保留先出现的非空值（后者只补空字段），机械通气/手动修正取或。
// 无重复时原样返回同一数组引用，避免无谓的重渲染与引用变化。
const VITAL_NUMERIC_KEYS = [
  'sbp',
  'dbp',
  'map',
  'hr',
  'spo2',
  'etco2',
  'bis',
  'tidalVolume',
  'airwayPressure',
  'peep',
  'temp',
] as const;

export function dedupeVitals(vitals: VitalPoint[]): VitalPoint[] {
  if (vitals.length < 2) return vitals;
  const byMin = new Map<number, VitalPoint>();
  let merged = false;
  for (const point of vitals) {
    const prev = byMin.get(point.min);
    if (!prev) {
      byMin.set(point.min, point);
      continue;
    }
    merged = true;
    const next: VitalPoint = { ...prev };
    for (const key of VITAL_NUMERIC_KEYS) {
      if (next[key] === null || next[key] === undefined) next[key] = point[key] ?? null;
    }
    next.mechanicalVent = prev.mechanicalVent || point.mechanicalVent;
    if (next.ventValue == null && point.ventValue != null) next.ventValue = point.ventValue;
    if (prev.isManualOverride || point.isManualOverride) next.isManualOverride = true;
    if (prev.manualInterval === true || point.manualInterval === true) next.manualInterval = true;
    if (prev.bpFromMap === true || point.bpFromMap === true) next.bpFromMap = true;
    // ETCO2 手工值优先于自动值；自动值合并后保留 etco2Auto 标记，避免被当成手工基线。
    const prevManualEtco2 = hasVitalValue(prev.etco2) && prev.etco2Auto !== true;
    const pointManualEtco2 = hasVitalValue(point.etco2) && point.etco2Auto !== true;
    if (pointManualEtco2) {
      next.etco2 = point.etco2 as number;
      delete next.etco2Auto;
    } else if (prevManualEtco2) {
      delete next.etco2Auto;
    } else if (next.etco2Auto === true || point.etco2Auto === true) {
      next.etco2Auto = true;
    }
    // SPO2 手工值优先于自动值；自动值合并后保留 spo2Auto 标记，避免被当成手工基线。
    const prevManualSpo2 = hasVitalValue(prev.spo2) && prev.spo2Auto !== true;
    const pointManualSpo2 = hasVitalValue(point.spo2) && point.spo2Auto !== true;
    if (pointManualSpo2) {
      next.spo2 = point.spo2 as number;
      delete next.spo2Auto;
    } else if (prevManualSpo2) {
      delete next.spo2Auto;
    } else if (next.spo2Auto === true || point.spo2Auto === true) {
      next.spo2Auto = true;
    }
    // 任一方是用户录入点，合并结果就不再是自动补点，可作为 MAP 反推基线。
    if (prev.autofilled !== true || point.autofilled !== true) delete next.autofilled;
    if (next.bpFromMap !== true) next.map = derivedMap(next.sbp, next.dbp);
    byMin.set(point.min, next);
  }
  if (!merged) return vitals;
  return [...byMin.values()].sort((a, b) => a.min - b.min);
}

// ==================== 每 5 分钟自动补点 ====================
// 记录单要求：常规体征（收缩压/舒张压/脉搏，平均压由公式派生）每 5min 有一个采样点。
// 手工录入后把 0 ~ 最新分钟之间缺失的整 5 分钟点补上，常规数值沿用「前一个已有点」。
// 15min 组（SPO2/ETCO2/麻醉深度 BIS/潮气量/气道压/PEEP/体温）不随补点自动写值，
// 由下方「15min 组记录规则」统一处理。
export const VITAL_AUTOFILL_STEP = STEP_MIN;
export const VITAL_AUTOFILL_DEFAULTS = {
  sbp: 120,
  dbp: 80,
  hr: 70,
} as const;

// ==================== 15min 组记录规则 ====================
// SPO2 / ETCO2 / 麻醉深度(BIS) / 潮气量 / 气道压 / PEEP / 体温：
// 「首次记录后每 15min 记录一次，中间 5、10min 的记录点留空，到 15min 时点再显示前一次记录的数值」。
// 口径：
// - 首次记录分钟 = 现存数据中最早出现任意一项 15min 组数值的采样点（anchor），不预填默认值；
// - 有效记录点（due）= anchor、anchor+15、anchor+30 …（只落在 5min 网格点）；
// - 有效记录点显示/沿用最近一次已记录的数值（逐字段向前沿用），中间 5/10min 点这 7 项一律为空；
// - 有效记录点本身允许手动改写并成为后续时间点的「前一次记录」。
export const VITAL_INTERVAL_STEP = 15;
export const VITAL_INTERVAL_KEYS = [
  'spo2',
  'etco2',
  'bis',
  'tidalVolume',
  'airwayPressure',
  'peep',
  'temp',
] as const;
export type VitalIntervalKey = (typeof VITAL_INTERVAL_KEYS)[number];

const hasVitalValue = (v: unknown): v is number =>
  v !== null && v !== undefined && String(v).trim() !== '';

/** 15min 组首次记录分钟（anchor）；尚无任何一项记录返回 null。 */
export function firstVitalIntervalMinute(vitals: VitalPoint[]): number | null {
  let first: number | null = null;
  for (const v of vitals) {
    if (VITAL_INTERVAL_KEYS.some((k) => hasVitalValue(v[k]))) {
      if (first === null || v.min < first) first = v.min;
    }
  }
  return first;
}

/** 某分钟是否为 15min 组的有效记录点（anchor 起每 15min）。 */
export function isVitalIntervalDue(minute: number, anchor: number | null): boolean {
  return (
    anchor !== null &&
    minute >= anchor &&
    (minute - anchor) % VITAL_INTERVAL_STEP === 0
  );
}

/**
 * 术后阶段分界时刻（出手术室）：拔管事件与「@ 送恢复室」自由备注中最早的一个，无则 null。
 * 面板 15min 组 ETCO2 停止沿用、SPO2 自动记录，以及自动补记的机械通气截止、
 * 术后代偿峰值（110~120% / 心率 125~130%）与回落至术前 ±5% 曲线均以此为分界。
 */
export function extubationMinute(
  events: { type?: string; min?: number; note?: string }[] | null | undefined
): number | null {
  const mins = (events || [])
    .filter((e) => {
      if (!Number.isFinite(Number(e.min))) return false;
      return (
        e.type === 'extubation' ||
        (e.type === 'free_note' && String(e.note || '').includes('送恢复室'))
      );
    })
    .map((e) => Number(e.min));
  return mins.length ? Math.min(...mins) : null;
}

/**
 * 取某分钟 15min 组应显示/回填的数值：
 * - 有效记录点（每 15min）：逐字段沿用「该分钟及之前最近一次已记录的数值」（含中间点手动录入的值）；
 * - 中间 5/10min 点：默认留空，只有该分钟被手动录入过才显示当时的数值；
 * - 首次记录之前一律为空；
 * - 拔管之后（minute > extubationMin）ETCO2 不再沿用，保持空白（手工录入的 ETCO2 仍按原值显示）。
 */
export function resolveIntervalVitalsAt(
  vitals: VitalPoint[],
  minute: number,
  anchor: number | null = firstVitalIntervalMinute(vitals),
  extubationMin: number | null = null
): Record<VitalIntervalKey, number | null> {
  const out = {} as Record<VitalIntervalKey, number | null>;
  VITAL_INTERVAL_KEYS.forEach((k) => {
    out[k] = null;
  });
  if (anchor === null) return out;
  if (!isVitalIntervalDue(minute, anchor)) {
    // 中间 5/10min 点默认显示空白；只有鼠标点击手动录入过（带 manualInterval 标记）的分钟才显示该点数值。
    const exact = vitals.find((v) => v.min === minute && v.manualInterval === true);
    if (!exact) return out;
    VITAL_INTERVAL_KEYS.forEach((k) => {
      if (
        k === 'etco2' &&
        extubationMin !== null &&
        minute > extubationMin &&
        exact.etco2Auto === true
      ) {
        return;
      }
      if (hasVitalValue(exact[k])) out[k] = exact[k] as number;
    });
    return out;
  }
  const sources = vitals
    .filter(
      (v) =>
        v.min <= minute &&
        (isVitalIntervalDue(v.min, anchor) || v.manualInterval === true)
    )
    .sort((a, b) => a.min - b.min);
  VITAL_INTERVAL_KEYS.forEach((k) => {
    let last: number | null = null;
    for (const p of sources) {
      // 拔管后 ETCO2 不再沿用；仅保留该分钟本身手工录入的 ETCO2（非自动补记）
      if (k === 'etco2' && extubationMin !== null && minute > extubationMin) {
        if (
          p.min === minute &&
          p.etco2Auto !== true &&
          hasVitalValue(p.etco2)
        ) {
          last = p.etco2 as number;
        }
        continue;
      }
      if (hasVitalValue(p[k])) last = p[k] as number;
    }
    out[k] = last;
  });
  return out;
}

/** 清空一条体征点上的 15min 组七项及手动标记。 */
export function stripIntervalFields(point: VitalPoint): VitalPoint {
  const next: VitalPoint = { ...point };
  VITAL_INTERVAL_KEYS.forEach((k) => {
    next[k] = null;
  });
  delete next.manualInterval;
  delete next.etco2Auto;
  delete next.spo2Auto;
  return next;
}

/**
 * 清洗落盘的 15min 组数据：非有效记录点（中间 5/10min）且没有 manualInterval 标记的旧值一律清空；
 * 有效记录点（anchor 起每 15min）与用户手动填写过的中间点（manualInterval=true）保留原值。
 * 幂等；无变化返回原引用。
 */
export function normalizeIntervalVitals(vitals: VitalPoint[]): VitalPoint[] {
  if (!vitals.length) return vitals;
  const anchor = firstVitalIntervalMinute(vitals);
  if (anchor === null) return vitals;
  let changed = false;
  const next = vitals.map((v) => {
    if (isVitalIntervalDue(v.min, anchor) || v.manualInterval === true) return v;
    if (VITAL_INTERVAL_KEYS.some((k) => hasVitalValue(v[k]))) {
      changed = true;
      return stripIntervalFields(v);
    }
    return v;
  });
  return changed ? next : vitals;
}

const emptyDisplayVital = (min: number): VitalPoint => ({
  min,
  sbp: null,
  dbp: null,
  map: null,
  hr: null,
  spo2: null,
  etco2: null,
  bis: null,
  tidalVolume: null,
  airwayPressure: null,
  peep: null,
  temp: null,
  mechanicalVent: false,
});

/**
 * 展示用体征序列：按 15min 组规则替换七项数值，并在首次记录后每 15min 的有效记录点
 * 补出仅含七项的展示点（不落盘），保证「中间 5、10min 留空，到 15min 时点再显示前一次记录」。
 * 输入应为去重后的体征点；无变化时尽量返回原结构（不保证引用）。
 */
export function withIntervalVitalsDisplay(
  vitals: VitalPoint[],
  extubationMin: number | null = null
): VitalPoint[] {
  if (!vitals.length) return vitals;
  const sorted = [...vitals].sort((a, b) => a.min - b.min);
  const anchor = firstVitalIntervalMinute(sorted);
  if (anchor === null) return sorted;
  const lastMin = sorted[sorted.length - 1]?.min ?? 0;
  const existingMins = new Set(sorted.map((v) => v.min));
  const out: VitalPoint[] = sorted.map((v) => ({
    ...v,
    ...resolveIntervalVitalsAt(sorted, v.min, anchor, extubationMin),
  }));
  for (let m = anchor; m <= lastMin; m += STEP_MIN) {
    if (!isVitalIntervalDue(m, anchor) || existingMins.has(m)) continue;
    const values = resolveIntervalVitalsAt(sorted, m, anchor, extubationMin);
    if (VITAL_INTERVAL_KEYS.some((k) => values[k] !== null)) {
      out.push({ ...emptyDisplayVital(m), ...values });
    }
  }
  return out.sort((a, b) => a.min - b.min);
}

/**
 * 补齐常规体征采样点：把 0 ~ 最新分钟之间缺失的整 5 分钟点补上，常规数值沿用「前一个已有点」。
 * 15min 组字段一律不自动填写（保持 null，由 15min 组记录规则展示/落盘）。
 * 无变化返回原引用，幂等；空数组不凭空造点。
 */
export function autofillVitals(vitals: VitalPoint[]): VitalPoint[] {
  if (!vitals.length) return vitals;
  const byMin = new Map<number, VitalPoint>();
  vitals.forEach((v) => byMin.set(v.min, v));
  const lastMin = Math.min(MAX_MINUTES, Math.max(...vitals.map((v) => v.min)));
  const out: VitalPoint[] = [];
  let prev: VitalPoint | null = null;
  let changed = false;

  for (let m = 0; m <= lastMin; m += VITAL_AUTOFILL_STEP) {
    const existing = byMin.get(m);
    if (existing) {
      let point = existing;
      const patch: Partial<VitalPoint> = {};
      // 平均压已不是录入项：已有点也按公式补齐，保证 ● 与 MAP 折线不会因历史数据缺 map 而断开。
      // 由画布落 MAP 反推的点例外：map 是独立录入值，不能被公式覆盖。
      if (existing.bpFromMap !== true) {
        const auto = derivedMap(existing.sbp, existing.dbp);
        if (auto !== null && existing.map !== auto) patch.map = auto;
      }
      if (Object.keys(patch).length) {
        point = { ...existing, ...patch };
        changed = true;
      }
      out.push(point);
      prev = point;
      continue;
    }
    changed = true;
    const point: VitalPoint = {
      min: m,
      sbp: prev ? prev.sbp : VITAL_AUTOFILL_DEFAULTS.sbp,
      dbp: prev ? prev.dbp : VITAL_AUTOFILL_DEFAULTS.dbp,
      map: null,
      hr: prev ? prev.hr : VITAL_AUTOFILL_DEFAULTS.hr,
      // 15min 组（含 SPO2）不再随补点自动填写，全部保持 null
      spo2: null,
      etco2: null,
      bis: null,
      tidalVolume: null,
      airwayPressure: null,
      peep: null,
      temp: null,
      mechanicalVent: prev ? prev.mechanicalVent : false,
      autofilled: true,
    };
    point.map = derivedMap(point.sbp, point.dbp);
    out.push(point);
    prev = point;
  }

  if (!changed) return vitals;
  // 不在 5min 网格上的历史点（如旧的 3min 手工点）原样保留
  const offGrid = vitals.filter((v) => v.min % VITAL_AUTOFILL_STEP !== 0);
  return [...out, ...offGrid].sort((a, b) => a.min - b.min);
}

/**
 * 自主呼吸参数每 5min 自动沿用前一次数值补点：从首个自主呼吸事件起逐格补齐，
 * 到最早机械通气区间的起点即停止（起点及之后不再补）；已存在的同分钟记录不覆盖。
 * 与 autofillVitals 同口径，仅在记录载入 / 刷新时调用一次。
 */
export function autofillBreathEvents(
  events: EventItem[],
  ventilations: VentilationInterval[],
  lastMin: number
): EventItem[] {
  const breaths = events
    .filter((e) => e.type === 'spontaneous_breathing' && e.respRate != null)
    .sort((a, b) => a.min - b.min);
  if (!breaths.length) return events;

  const ventStarts = (ventilations || [])
    .map((v) => Number(v.startMin))
    .filter((n) => Number.isFinite(n));
  const stopAt = ventStarts.length ? Math.min(...ventStarts) : MAX_MINUTES;
  const end = Math.min(lastMin, stopAt - 1);
  const start = Math.ceil(breaths[0].min / STEP_MIN) * STEP_MIN;
  if (start > end) return events;

  const breathByMin = new Map<number, EventItem>();
  breaths.forEach((b) => breathByMin.set(b.min, b));
  const out = [...events];
  let rate = Number(breaths[0].respRate);

  for (let m = start; m <= end; m += STEP_MIN) {
    // 该分钟已有记录（含用户改过的点）时，以它的数值作为后续沿用值。
    const exact = breathByMin.get(m);
    if (exact && exact.respRate != null) {
      rate = Number(exact.respRate);
      continue;
    }
    out.push({
      id: `ev-breath-auto-${m}`,
      min: m,
      type: 'spontaneous_breathing',
      note: '',
      respRate: rate,
      autofilled: true,
    });
  }
  return out.sort((a, b) => a.min - b.min);
}

/**
 * 机械通气是否覆盖某个采样分钟：闭区间判定，起止分钟也算覆盖。
 * 一个时间轴（同一分钟）只能有一种呼吸，要么自主呼吸、要么机械通气，二者严格互斥，
 * 不再有「交界点共存」的例外。
 */
export function ventCoversVitalMin(
  vent: VentilationInterval,
  min: number
): boolean {
  return min >= vent.startMin && min <= vent.endMin;
}

/**
 * 送恢复室时刻：「@ 送恢复室」自由备注（free_note 且 note 含「送恢复室」）所在的最早分钟。
 * 与拔管标记同为术后阶段分界：到达该时刻后进入迅速回落至诱导前水平的阶段并继续自动补记；
 * 无该备注时返回 null。
 */
export function recoveryRoomStopMinute(
  events: { type?: string; min?: number; note?: string }[] | null | undefined
): number | null {
  const mins = (events || [])
    .filter(
      (e) =>
        e.type === 'free_note' &&
        String(e.note || '').includes('送恢复室') &&
        Number.isFinite(Number(e.min))
    )
    .map((e) => Number(e.min));
  return mins.length ? Math.min(...mins) : null;
}

/**
 * 实时按系统时钟持续补记 5min 采样格（分阶段连续随机曲线，见 vitalSimulation.ts）：
 * 首个手工录入点为真实基线；后续自动点按「诱导前降 5~10% → 诱导后 MAP 降 20~30%
 * → 插管回跳后回落 → 手术开始首次描记在插管前 ±10% 内、此后在 -20%~+10% 内
 * → 手术结束且停药后升至术前 110~120% 并维持至拔管/送恢复室 → 拔管/送恢复室后迅速回落至诱导前水平并保持」
 * 平滑随机变化，每步变化受限，绝不跳跃；插管后自动建立机械通气区间、停止补自主呼吸。
 * 手工输入会终止此前沿用值并成为新的参照基线，后续自动点随之重算；手工点永不改写。
 * 「@ 送恢复室」与拔管标记同为术后分界：未放拔管标记时，全套曲线按送恢复室时刻自动切换
 * （术前代偿峰值、术后回落、ETCO2 停止、SPO2 自动记录、机械通气截止、恢复自主呼吸）。
 * ETCO2 在首次记录后至拔管/送恢复室前每 15min 自动记录：以 40 mmHg 为中轴线，围绕中轴在 35~45 内
 * 平滑起伏，步长 1 mmHg 平稳过渡；拔管/送恢复室后不再记录。
 * SPO2 以首个手工值为术前水平，拔管/送恢复室后每 15min 自动记录：逐步下降至术前水平或略低
 * （0~3%），下限 90%，步长 1% 平稳过渡。尚无任何可参照数值时不凭空造默认值。无变化返回 null。
 */
export function autofillVitalGridByClock(
  timeline: Page1Data['timeline'],
  nowMin: number
): {
  vitals: VitalPoint[];
  events: EventItem[];
  ventilations: VentilationInterval[];
} | null {
  const rawDueMin = Math.min(
    MAX_MINUTES,
    Math.floor(Math.max(0, nowMin) / STEP_MIN) * STEP_MIN
  );
  const vitals = Array.isArray(timeline.vitals) ? timeline.vitals : [];
  const events = Array.isArray(timeline.events) ? timeline.events : [];
  const ventilations = Array.isArray(timeline.ventilations)
    ? timeline.ventilations
    : [];
  // 「@ 送恢复室」与拔管标记同为术后分界（取最早者），补记持续到当前时刻：
  // 分界前升至代偿峰值，分界后迅速（下一 5min 描记点）回落至诱导前水平并保持。
  const dueMin = rawDueMin;
  if (dueMin < STEP_MIN) return null;

  const seed = String(timeline.startTime || '08:00');

  const milestoneMin = (type: string): number | null => {
    const found = events
      .filter((e) => e.type === type && Number.isFinite(Number(e.min)))
      .sort((a, b) => a.min - b.min)[0];
    return found ? Number(found.min) : null;
  };
  // 停药分钟：最后一味持续泵注/吸入麻醉药结束的时刻（氧气吸入不算麻醉药；计时中视为尚未停药）
  const drugStopMin = (() => {
    const meds = Array.isArray(timeline.medications) ? timeline.medications : [];
    let latest: number | null = null;
    const consider = (raw: unknown) => {
      const v = Number(raw);
      if (Number.isFinite(v) && v >= 0 && (latest === null || v > latest)) latest = v;
    };
    meds.forEach((med) => {
      if (!med || (med.type !== 'continuous' && med.type !== 'inhalation')) return;
      if (String(med.name || '').includes('氧')) return;
      const segs = Array.isArray(med.segments) ? med.segments : [];
      if (segs.length > 0) {
        segs.forEach((seg) => {
          if (seg?.running === true) return;
          const end = Number((seg as { endMin?: unknown }).endMin);
          if (Number.isFinite(end)) consider(end);
        });
      } else if (med.type === 'continuous') {
        consider((med as { endMin?: unknown }).endMin);
      }
    });
    return latest;
  })();
  const ms: VitalSimulationMilestones = {
    anesthesiaStart: milestoneMin('anesthesia_start'),
    intubation: milestoneMin('intubation'),
    surgeryStart: milestoneMin('surgery_start'),
    surgeryEnd: milestoneMin('surgery_end'),
    // 拔管与「@ 送恢复室」任一先出现即作为术后分界，两者皆无则为 null
    extubation: extubationMinute(events),
    drugStop: drugStopMin,
  };
  // 手术结束（且停药）后 15~20min 内恢复至术前 110~120% 并维持至拔管
  const recovery = vitalRecoveryWindow(seed, ms);
  // 拔管后迅速（下一 5min 描记点）回落至诱导前水平并保持
  const extDecline = vitalExtubationDeclineWindow(seed, ms);
  // 恢复/拔管回落过渡窗口：允许连续单调变化，豁免「连续同向≤3 次」限制
  const inRecoveryPhase = (m: number): boolean =>
    (recovery !== null &&
      m >= recovery.startMin &&
      m <= recovery.startMin + recovery.durationMin) ||
    (extDecline !== null &&
      m >= extDecline.startMin &&
      m <= extDecline.startMin + extDecline.durationMin);
  const inPostOpRecovery = (m: number): boolean =>
    (recovery !== null && m >= recovery.startMin) ||
    (extDecline !== null && m >= extDecline.startMin);
  // 未单独记录「插管」里程碑时，以画布上最早的机械通气起点作为插管后脉搏上升的参照
  // （规则为「插管后改为机械通气」，因此通气线起点即插管应激的起点）。
  const intubRef =
    ms.intubation ??
    (() => {
      const starts = ventilations
        .map((v) => v.startMin)
        .filter((s) => Number.isFinite(s) && s <= dueMin);
      return starts.length ? Math.min(...starts) : null;
    })();

  let changed = false;
  const nextVentilations = [...ventilations];

  const sortedVitals = [...vitals].sort((a, b) => a.min - b.min);
  const sortedBreaths = events
    .filter((e) => e.type === 'spontaneous_breathing')
    .sort((a, b) => a.min - b.min);
  // 同分钟以手动点优先（setPage1 已去重，这里做防御）
  const vitalByMin = new Map<number, VitalPoint>();
  sortedVitals.forEach((v) => {
    const prev = vitalByMin.get(v.min);
    if (!prev || (prev.autofilled === true && v.autofilled !== true)) {
      vitalByMin.set(v.min, v);
    }
  });
  const breathByMin = new Map<number, EventItem>();
  sortedBreaths.forEach((e) => {
    const prev = breathByMin.get(e.min);
    if (!prev || (prev.autofilled === true && e.autofilled !== true)) {
      breathByMin.set(e.min, e);
    }
  });

  let baseSbp: number | null = null;
  let baseDbp: number | null = null;
  let baseHr: number | null = null;
  let baseResp: number | null = null;
  let baseEtco2: number | null = null;
  let etco2FirstMin: number | null = null;
  let prevEtco2: number | null = null;
  // 术前水平 SPO2（首个手工录入值）与拔管后逐步下降的起点
  let baseSpo2: number | null = null;
  let spo2FirstMin: number | null = null;
  let prevSpo2: number | null = null;
  // 与画布 15min 组展示共用同一锚点，自动 ETCO2 才不会落在留空列里
  const displayAnchor = firstVitalIntervalMinute(sortedVitals);
  let prevMap: number | null = null;
  let prevSbp: number | null = null;
  let prevDbp: number | null = null;
  let prevHr: number | null = null;
  // 手术结束进入恢复期时的实际心率（恢复曲线平滑起点）
  let hrRecoveryStart: number | null = null;
  // 拔管前心率峰值（诱导前基线 125~130%），拔管后由该峰值回落
  let hrRecoveryPeak: number | null = null;
  let lastHrDir = 0;
  // 连续同向变动计数：心率和平均动脉压均不允许连续同向超过 3 次
  let mapRunDir = 0;
  let mapRunLen = 0;
  let hrRunDir = 0;
  let hrRunLen = 0;
  let prevResp: number | null = null;
  let vi = 0;
  let bi = 0;
  const nextVitals = [...vitals];
  const nextEvents = [...events];

  // 机械通气线终点与「当前平均动脉压时间轴」一致，随补记同步向右延伸；
  // 有拔管/送恢复室标记时不超过该分界分钟，且只延伸最后一段仍在持续的通气线。
  const latestMapMinute = (list: VitalPoint[]): number | null =>
    list.reduce<number | null>((acc, v) => {
      const mapVal =
        derivedMap(v.sbp, v.dbp) ??
        (hasVitalValue(v.map) && Number.isFinite(Number(v.map))
          ? Number(v.map)
          : null);
      if (mapVal === null) return acc;
      return acc === null || v.min > acc ? v.min : acc;
    }, null);
  const ventCapFor = (startMin: number, mapEnd: number) =>
    ms.extubation !== null && ms.extubation > startMin
      ? Math.min(mapEnd, ms.extubation)
      : mapEnd;
  // 机械通气线终点与「当前平均动脉压时间轴」一致，随补记向右延伸；
  // 有拔管/送恢复室标记时不超过该分界分钟（之后恢复自主呼吸），标记被提前时同样收缩回新时刻。
  // 只调整最后一段仍在持续的通气线，避免回头改动已经结束的早期区间。
  const reconcileVentLine = (mapEnd: number | null) => {
    if (mapEnd === null) return;
    const active = [...nextVentilations].sort(
      (a, b) => b.endMin - a.endMin || b.startMin - a.startMin
    )[0];
    if (!active || active.startMin > mapEnd) return;
    const cap = Math.max(active.startMin, ventCapFor(active.startMin, mapEnd));
    if (cap === active.endMin) return;
    // 仅延伸方向需要检查是否与相邻通气区间冲突；收缩方向只会腾出空间
    if (
      cap > active.endMin &&
      nextVentilations.some(
        (v) =>
          v.id !== active.id &&
          v.startMin <= cap &&
          v.endMin >= active.startMin
      )
    ) {
      return;
    }
    const idx = nextVentilations.findIndex((v) => v.id === active.id);
    if (idx < 0) return;
    const prevEnd = active.endMin;
    nextVentilations[idx] = { ...active, endMin: cap };
    changed = true;
    // 延伸时清掉落入延伸段（含交界点）的自动自主呼吸，避免与机械通气区间重叠；
    // 收缩时腾出的分钟由主循环按新拔管时刻重新补记自主呼吸。
    if (cap > prevEnd) {
      for (let i = nextEvents.length - 1; i >= 0; i -= 1) {
        const ev = nextEvents[i];
        if (
          ev.type === 'spontaneous_breathing' &&
          ev.autofilled === true &&
          Number(ev.min) >= prevEnd &&
          Number(ev.min) <= cap
        ) {
          nextEvents.splice(i, 1);
        }
      }
    }
  };
  // 先按已有 MAP 时间轴预调整，使本轮补记的「机械通气覆盖」判断立即生效
  reconcileVentLine(latestMapMinute(nextVitals));

  const limitStep = (value: number, prev: number | null, maxDelta: number) =>
    prev === null ? value : Math.min(prev + maxDelta, Math.max(prev - maxDelta, value));
  // 把收缩压/舒张压同向微调，使派生 MAP 落在 [lo, hi] 整数区间（每步恰好改变 1 mmHg）
  const clampBpToBand = (sbp: number, dbp: number, lo: number, hi: number) => {
    let s = sbp;
    let d = dbp;
    let map = derivedMap(s, d) ?? lo;
    for (let i = 0; i < 8 && (map < lo || map > hi); i += 1) {
      const delta = map < lo ? 1 : -1;
      s += delta;
      d += delta;
      map = derivedMap(s, d) ?? map;
    }
    return { sbp: s, dbp: d, map };
  };

  for (let m = 0; m <= dueMin; m += STEP_MIN) {
    // 手工录入终止此前沿用值，成为后续自动点的参照基线
    while (vi < sortedVitals.length && sortedVitals[vi].min <= m) {
      const vp = sortedVitals[vi++];
      if (vp.autofilled === true) continue;
      if (hasVitalValue(vp.sbp)) baseSbp = vp.sbp as number;
      if (hasVitalValue(vp.dbp)) baseDbp = vp.dbp as number;
      if (hasVitalValue(vp.hr)) baseHr = vp.hr as number;
    }
    while (bi < sortedBreaths.length && sortedBreaths[bi].min <= m) {
      const bp = sortedBreaths[bi++];
      if (bp.autofilled === true) continue;
      if (hasVitalValue(bp.respRate)) baseResp = Number(bp.respRate);
    }

    const f = vitalPhaseFactorsAt(seed, m, ms);
    const baseMap = derivedMap(baseSbp, baseDbp);
    let targetMap: number | null = null;
    let targetHr: number | null = null;
    let targetSbp: number | null = null;
    let targetDbp: number | null = null;
    if (baseMap !== null || baseHr !== null) {
      if (baseMap !== null && baseSbp !== null && baseDbp !== null) {
        const rawMap = baseMap * f.map;
        // 诱导后需在 5min 内降到基线的 70~80%（下降 20~30%），放宽该步上限保证达到幅度；
        // 手术开始后首次描记需达到插管前基线的 -10%~+10%，同样放宽该步上限
        const mapFallingAfterInd =
          ms.anesthesiaStart !== null &&
          m >= ms.anesthesiaStart &&
          m <= ms.anesthesiaStart + 5;
        const firstSurgMin = firstSurgeryGridMinute(ms.surgeryStart);
        const mapFirstSurgery = firstSurgMin !== null && m === firstSurgMin;
        const mapRecovering = inRecoveryPhase(m);
        const mapMaxStep = mapFallingAfterInd
          ? Math.max(6, 0.28 * baseMap)
          : mapFirstSurgery
            ? Math.max(8, 0.4 * baseMap)
            : mapRecovering
              ? Math.max(8, 0.45 * baseMap)
              : Math.max(5, VITAL_SIMULATION_MAX_STEP.mapRatio * baseMap);
        targetMap = Math.round(limitStep(rawMap, prevMap, mapMaxStep));
        // 手术中 MAP 严格收口在插管前基线的幅度带内：首次 -10%~+10%，此后 -20%~+10%
        const firstSurg = firstSurgeryGridMinute(ms.surgeryStart);
        const inSurgery =
          firstSurg !== null &&
          m >= firstSurg &&
          (ms.surgeryEnd === null || m < ms.surgeryEnd);
        const band: [number, number] | null = inSurgery
          ? [
              Math.ceil((m === firstSurg ? 0.9 : 0.8) * baseMap - 1e-9),
              Math.floor(1.1 * baseMap + 1e-9),
            ]
          : null;
        if (band && band[1] >= band[0]) {
          targetMap = Math.min(band[1], Math.max(band[0], targetMap));
        }
        const ratio = targetMap / baseMap;
        targetSbp = Math.round(baseSbp * ratio);
        targetDbp = Math.round(baseDbp * ratio);
        if (band && band[1] >= band[0]) {
          const bp = clampBpToBand(targetSbp, targetDbp, band[0], band[1]);
          targetSbp = bp.sbp;
          targetDbp = bp.dbp;
          targetMap = bp.map;
        } else {
          targetMap = derivedMap(targetSbp, targetDbp);
        }
        // 平均动脉压不允许连续同向超过 3 次：第 4 次起强制反向 1 mmHg
        // （术后恢复/拔管回落过渡窗口是既定单向变化，不适用该限制）
        if (
          !mapRecovering &&
          prevMap !== null &&
          targetMap !== null &&
          mapRunDir !== 0 &&
          mapRunLen >= 3 &&
          Math.sign(targetMap - prevMap) === mapRunDir
        ) {
          let rev = prevMap - mapRunDir;
          if (band && band[1] >= band[0]) {
            rev = Math.min(band[1], Math.max(band[0], rev));
          }
          if (rev !== prevMap) {
            const revRatio = rev / baseMap;
            const adj = clampBpToBand(
              Math.round(baseSbp * revRatio),
              Math.round(baseDbp * revRatio),
              rev,
              rev
            );
            targetSbp = adj.sbp;
            targetDbp = adj.dbp;
            targetMap = derivedMap(adj.sbp, adj.dbp) ?? targetMap;
          }
        }
      }
      if (baseHr !== null) {
        // 心率相对首次手工基线变化 20~50%（平滑随机幅度），方向与 MAP 变化一致；
        // 插管 / 拔管峰值需超过诱导前基线 25~30%，峰值允许超过 110。
        const mapDir =
          targetMap !== null && prevMap !== null
            ? Math.sign(targetMap - prevMap)
            : 0;
        const firstIntubGrid =
          intubRef === null ? null : Math.ceil(intubRef / STEP_MIN) * STEP_MIN;
        const hrRisingAfterIntub = firstIntubGrid !== null && m === firstIntubGrid;
        // 心率峰值允许超过 110：插管/拔管峰值需达到诱导前基线的 125~130%
        const hrPeakCeiling = Math.max(
          HR_AUTO_MAX,
          Math.floor(baseHr * HR_PEAK_RATIO_MAX)
        );
        const hrInTransition = inRecoveryPhase(m);
        const hrInExtDecline = extDecline !== null && m >= extDecline.startMin;
        const hrRecovering = inPostOpRecovery(m);
        const hrUpper: number = hrRecovering
          ? hrPeakCeiling
          : hrRisingAfterIntub
            ? hrPeakCeiling
            : Math.max(
                HR_AUTO_MAX,
                Math.min(prevHr ?? HR_AUTO_MAX, hrPeakCeiling)
              );
        const hrMaxStep = hrRisingAfterIntub
          ? Math.max(24, 0.85 * baseHr)
          : hrInTransition
            ? Math.max(20, 0.75 * baseHr)
            : Math.max(8, 0.2 * baseHr);
        if (hrRecovering) {
          // 术后恢复：手术结束至拔管前升至诱导前基线的 125~130% 并维持；
          // 拔管后由该峰值迅速回落至诱导前水平并保持。
          let hrTarget: number;
          let hrGoal: number;
          if (!hrInExtDecline && recovery !== null && m >= recovery.startMin) {
            if (hrRecoveryStart === null) hrRecoveryStart = prevHr ?? baseHr;
            if (hrRecoveryPeak === null) {
              hrRecoveryPeak = Math.min(
                hrPeakCeiling,
                Math.max(
                  HR_AUTO_MIN,
                  Math.round(
                    baseHr * hrPeakRatioAt(seed, 52, recovery.startMin)
                  )
                )
              );
            }
            const rawT = Math.max(
              0,
              Math.min(1, (m - recovery.startMin) / recovery.durationMin)
            );
            const w = rawT * rawT * (3 - 2 * rawT);
            hrTarget = hrRecoveryStart + (hrRecoveryPeak - hrRecoveryStart) * w;
            hrGoal = hrRecoveryPeak;
          } else if (
            hrInExtDecline &&
            extDecline !== null &&
            hrRecoveryPeak !== null
          ) {
            const t = Math.max(
              0,
              Math.min(1, (m - extDecline.startMin) / extDecline.durationMin)
            );
            const w = t * t * (3 - 2 * t);
            const finalHr = baseHr * postExtubationHrEndFactorAt(seed, m);
            hrTarget = hrRecoveryPeak + (finalHr - hrRecoveryPeak) * w;
            hrGoal = finalHr;
          } else {
            hrTarget = baseHr * f.hr;
            hrGoal = hrTarget;
          }
          let rawHr = Math.round(limitStep(hrTarget, prevHr, hrMaxStep));
          rawHr = Math.min(hrUpper, Math.max(HR_AUTO_MIN, rawHr));
          if (prevHr !== null && rawHr === prevHr) {
            // 相邻不得相同：未到目标前朝目标方向动 1，到达后围绕目标交替 ±1（不越出目标取整边界）
            const delta =
              hrTarget > prevHr
                ? 1
                : hrTarget < prevHr
                  ? -1
                  : hrGoal > prevHr
                    ? 1
                    : hrGoal < prevHr
                      ? -1
                      : prevHr > baseHr
                        ? -1
                        : 1;
            const cand = prevHr + delta;
            const inRange = cand >= HR_AUTO_MIN && cand <= hrUpper;
            const atTarget = Math.abs(hrTarget - prevHr) < 1e-9;
            const bounded =
              inRange &&
              (atTarget || (cand <= Math.ceil(hrTarget) && cand >= Math.floor(hrTarget)));
            rawHr = bounded ? cand : prevHr - delta;
            rawHr = Math.min(hrUpper, Math.max(HR_AUTO_MIN, rawHr));
          }
          targetHr = Math.min(hrUpper, Math.max(HR_AUTO_MIN, rawHr));
          if (prevHr !== null && targetHr !== null) {
            lastHrDir = Math.sign(targetHr - prevHr) || lastHrDir;
          }
        } else {
          const hrAmp = autoHrAmplitudeAt(seed, m);
          let hrTarget: number;
          if (hrRisingAfterIntub) {
            // 插管首点峰值直接对齐诱导前基线的 125~130%
            hrTarget = Math.round(
              baseHr * hrPeakRatioAt(seed, 51, m)
            );
          } else {
            hrTarget =
              mapDir === 0 ? (prevHr ?? baseHr) : baseHr * (1 + mapDir * hrAmp);
          }
          const rawHr = Math.round(limitStep(hrTarget, prevHr, hrMaxStep));
          let hr = rawHr;
          if (prevHr !== null) {
            if (mapDir > 0) {
              hr = Math.max(hr, Math.min(hrUpper, prevHr + 1));
            } else if (mapDir < 0) {
              hr = Math.min(hr, Math.max(HR_AUTO_MIN, prevHr - 1));
            } else {
              hr = prevHr;
            }
          }
          const clampedHr: number = Math.min(hrUpper, Math.max(HR_AUTO_MIN, hr));
          targetHr = clampedHr;
          // 不允许相邻自动描记相同：MAP 持平或已贴边界时微动 1 次/分；
          // MAP 持平时围绕上一值上下交替 ±1，避免沿同一方向持续漂移
          if (prevHr !== null && clampedHr === prevHr) {
            const dir = mapDir !== 0 ? mapDir : -(lastHrDir || -1);
            const candidate: number = prevHr + dir;
            targetHr =
              candidate >= HR_AUTO_MIN && candidate <= hrUpper
                ? candidate
                : prevHr - dir;
          }
          if (prevHr !== null && targetHr !== null) {
            lastHrDir = Math.sign(targetHr - prevHr) || lastHrDir;
          }
          // 心率不允许连续同向超过 3 次：第 4 次起强制反向 1 次/分
          if (
            prevHr !== null &&
            targetHr !== null &&
            hrRunDir !== 0 &&
            hrRunLen >= 3 &&
            Math.sign(targetHr - prevHr) === hrRunDir
          ) {
            const rev: number = prevHr - hrRunDir;
            if (rev >= HR_AUTO_MIN && rev <= hrUpper) targetHr = rev;
          }
        }
      }
    }

    const vp = vitalByMin.get(m);
    // 手工 ETCO2 成为新基线（etco2Auto 标记的是自动补记值，不当作手工基线）
    const manualEtco2 =
      vp?.autofilled !== true &&
      vp?.etco2Auto !== true &&
      hasVitalValue(vp?.etco2)
        ? Number(vp.etco2)
        : null;
    if (manualEtco2 !== null && Number.isFinite(manualEtco2)) {
      baseEtco2 = manualEtco2;
      if (etco2FirstMin === null) etco2FirstMin = m;
      prevEtco2 = manualEtco2;
    }
    // 自动 ETCO2 与画布 15min 组显示节奏对齐：首次手工记录之后、拔管之前的每个有效 15min 点；
    // 拔管后不再自动记录 ETCO2（既有自动点上的 ETCO2 会在下方落盘分支被置空，手工录入保留）。
    let targetEtco2: number | null = null;
    if (
      manualEtco2 === null &&
      baseEtco2 !== null &&
      etco2FirstMin !== null &&
      m > etco2FirstMin &&
      (ms.extubation === null || m <= ms.extubation) &&
      isVitalIntervalDue(m, displayAnchor)
    ) {
      targetEtco2 = autoEtco2At(seed, m, baseEtco2, prevEtco2 ?? baseEtco2);
      prevEtco2 = targetEtco2;
    }
    // 手工 SPO2 成为新的术前水平基线（spo2Auto 标记的是自动补记值，不当作手工基线）
    const manualSpo2 =
      vp?.autofilled !== true &&
      vp?.spo2Auto !== true &&
      hasVitalValue(vp?.spo2)
        ? Number(vp.spo2)
        : null;
    if (manualSpo2 !== null && Number.isFinite(manualSpo2)) {
      // 术前水平只取首个手工 SPO2，不随术中吸氧时的高值抬高
      if (spo2FirstMin === null) {
        baseSpo2 = manualSpo2;
        spo2FirstMin = m;
      }
      prevSpo2 = manualSpo2;
    }
    // 拔管后每 15min 自动 SPO2：逐步下降至术前水平或略低（不低于 90，步长 1）
    let targetSpo2: number | null = null;
    if (
      manualSpo2 === null &&
      baseSpo2 !== null &&
      spo2FirstMin !== null &&
      ms.extubation !== null &&
      m > ms.extubation &&
      isVitalIntervalDue(m, displayAnchor)
    ) {
      targetSpo2 = autoSpo2At(seed, m, baseSpo2, prevSpo2 ?? baseSpo2);
      prevSpo2 = targetSpo2;
    }

    if (vp) {
      if (vp.autofilled === true) {
        if (
          targetMap !== null ||
          targetHr !== null ||
          targetEtco2 !== null ||
          vp.etco2 !== null ||
          targetSpo2 !== null ||
          vp.spo2 !== null
        ) {
          const next: VitalPoint = {
            ...vp,
            ...(targetMap !== null || targetHr !== null
              ? { sbp: targetSbp, dbp: targetDbp, map: targetMap, hr: targetHr }
              : {}),
            etco2: targetEtco2,
            ...(targetEtco2 !== null
              ? { etco2Auto: true }
              : { etco2Auto: undefined }),
            spo2: targetSpo2,
            ...(targetSpo2 !== null
              ? { spo2Auto: true }
              : { spo2Auto: undefined }),
          };
          if (
            vp.sbp !== next.sbp ||
            vp.dbp !== next.dbp ||
            vp.map !== next.map ||
            vp.hr !== next.hr ||
            vp.etco2 !== next.etco2 ||
            vp.etco2Auto !== next.etco2Auto ||
            vp.spo2 !== next.spo2 ||
            vp.spo2Auto !== next.spo2Auto
          ) {
            const idx = nextVitals.findIndex((x) => x === vp);
            if (idx >= 0) {
              nextVitals[idx] = next;
              changed = true;
            }
          }
        }
      } else {
        // 该分钟已有手动体征但自动项为空：补上自动 ETCO2 / SPO2，不改动手工血压/心率
        const patch: Partial<VitalPoint> = {};
        if (targetEtco2 !== null && vp.etco2 !== targetEtco2) {
          patch.etco2 = targetEtco2;
          patch.etco2Auto = true;
        }
        if (targetSpo2 !== null && vp.spo2 !== targetSpo2) {
          patch.spo2 = targetSpo2;
          patch.spo2Auto = true;
        }
        if (Object.keys(patch).length) {
          const next: VitalPoint = { ...vp, ...patch };
          const idx = nextVitals.findIndex((x) => x === vp);
          if (idx >= 0) {
            nextVitals[idx] = next;
            changed = true;
          }
        }
      }
    } else if (
      targetMap !== null ||
      targetHr !== null ||
      targetEtco2 !== null ||
      targetSpo2 !== null
    ) {
      nextVitals.push({
        min: m,
        sbp: targetSbp,
        dbp: targetDbp,
        map: targetMap,
        hr: targetHr,
        spo2: targetSpo2,
        ...(targetSpo2 !== null ? { spo2Auto: true } : {}),
        etco2: targetEtco2,
        ...(targetEtco2 !== null ? { etco2Auto: true } : {}),
        bis: null,
        tidalVolume: null,
        airwayPressure: null,
        peep: null,
        temp: null,
        mechanicalVent: false,
        autofilled: true,
      });
      changed = true;
    }
    // 更新连续同向计数（手工点作为新起点重置；持平不构成方向变动也重置）
    const manualMapPoint =
      vp?.autofilled !== true && derivedMap(vp?.sbp, vp?.dbp) !== null;
    if (manualMapPoint) {
      mapRunDir = 0;
      mapRunLen = 0;
    } else if (targetMap !== null) {
      const stepDir = prevMap !== null ? Math.sign(targetMap - prevMap) : 0;
      if (stepDir === 0) {
        mapRunDir = 0;
        mapRunLen = 0;
      } else if (stepDir === mapRunDir) {
        mapRunLen += 1;
      } else {
        mapRunDir = stepDir;
        mapRunLen = 1;
      }
    }
    const manualHrPoint = vp?.autofilled !== true && hasVitalValue(vp?.hr);
    if (manualHrPoint) {
      hrRunDir = 0;
      hrRunLen = 0;
    } else if (targetHr !== null) {
      const stepDir = prevHr !== null ? Math.sign(targetHr - prevHr) : 0;
      if (stepDir === 0) {
        hrRunDir = 0;
        hrRunLen = 0;
      } else if (stepDir === hrRunDir) {
        hrRunLen += 1;
      } else {
        hrRunDir = stepDir;
        hrRunLen = 1;
      }
    }
    if (vp?.autofilled !== true && derivedMap(vp?.sbp, vp?.dbp) !== null) {
      prevMap = derivedMap(vp?.sbp, vp?.dbp) ?? prevMap;
      prevSbp = hasVitalValue(vp?.sbp) ? (vp.sbp as number) : prevSbp;
      prevDbp = hasVitalValue(vp?.dbp) ? (vp.dbp as number) : prevDbp;
    } else if (targetMap !== null) {
      prevMap = targetMap;
      prevSbp = targetSbp ?? prevSbp;
      prevDbp = targetDbp ?? prevDbp;
    }
    if (vp?.autofilled !== true && hasVitalValue(vp?.hr)) {
      prevHr = vp.hr as number;
    } else if (targetHr !== null) {
      prevHr = targetHr;
    }

    // 本分钟补记完成后先同步调整通气线，再判定是否已进入机械通气覆盖段
    reconcileVentLine(latestMapMinute(nextVitals));
    // 插管后（至拔管/送恢复室，含分界分钟）改机械通气：停止补自主呼吸并清理落入该段的自动呼吸点
    const inAutoVent =
      ms.intubation !== null &&
      m >= ms.intubation &&
      (ms.extubation === null || m <= ms.extubation);
    const ventCovered =
      inAutoVent || nextVentilations.some((v) => ventCoversVitalMin(v, m));
    let targetResp: number | null = null;
    if (baseResp !== null) {
      targetResp = Math.round(
        limitStep(
          Math.max(
            RESP_RATE_MIN,
            Math.min(RESP_RATE_MAX, baseResp * f.resp)
          ),
          prevResp,
          VITAL_SIMULATION_MAX_STEP.resp
        )
      );
    }
    const bp = breathByMin.get(m);
    if (bp?.autofilled === true) {
      if (ventCovered) {
        const idx = nextEvents.findIndex((x) => x === bp);
        if (idx >= 0) {
          nextEvents.splice(idx, 1);
          changed = true;
        }
      } else if (targetResp !== null && bp.respRate !== targetResp) {
        const idx = nextEvents.findIndex((x) => x === bp);
        if (idx >= 0) {
          nextEvents[idx] = { ...bp, respRate: targetResp };
          changed = true;
        }
      }
    } else if (!bp && targetResp !== null && !ventCovered) {
      nextEvents.push({
        id: `ev-breath-auto-${m}`,
        min: m,
        type: 'spontaneous_breathing',
        note: '',
        respRate: targetResp,
        autofilled: true,
      });
      changed = true;
    }
    if (bp && !ventCovered && hasVitalValue(bp.respRate)) {
      prevResp = Number(bp.respRate);
    } else if (targetResp !== null && !ventCovered) {
      prevResp = targetResp;
    }
  }

  // 拔管后不再记录 ETCO2：清掉拔管时刻之后已自动补记的 ETCO2（手工录入保留）。
  // 若事后补录了较早的拔管事件，既有自动描记同样收敛。放在循环之后，避免干扰 vitalByMin 引用。
  if (ms.extubation !== null) {
    for (let i = 0; i < nextVitals.length; i += 1) {
      const v = nextVitals[i];
      if (v.min > ms.extubation && v.etco2Auto === true) {
        const next = { ...v, etco2: null };
        delete next.etco2Auto;
        nextVitals[i] = next;
        changed = true;
      }
    }
  }

  // 插管里程碑生成的自动通气线：已有手动通气线覆盖插管时刻时不另建，由手动线负责延伸。
  const mapEndMin = latestMapMinute(nextVitals);
  if (mapEndMin !== null && ms.intubation !== null && dueMin >= ms.intubation) {
    const end = ventCapFor(ms.intubation, mapEndMin);
    if (end > ms.intubation) {
      const autoId = `vent-auto-intub-${ms.intubation}`;
      const manualVentCovers = nextVentilations.some(
        (v) =>
          v.id !== autoId &&
          v.startMin <= ms.intubation! &&
          ms.intubation! <= v.endMin
      );
      if (!manualVentCovers) {
        const idx = nextVentilations.findIndex((v) => v.id === autoId);
        if (idx >= 0) {
          if (nextVentilations[idx].endMin !== end) {
            nextVentilations[idx] = { ...nextVentilations[idx], endMin: end };
            changed = true;
          }
        } else {
          nextVentilations.push({
            id: autoId,
            startMin: ms.intubation,
            endMin: end,
            frequency: autoVentFrequency(
              seed,
              ms.intubation,
              RESP_RATE_MIN,
              RESP_RATE_MAX
            ),
          });
          changed = true;
        }
      }
    }
  }
  // 补记完成后再按最新 MAP 时间轴调整一次（含本轮新补的采样点，拔管提前时同步收缩）
  reconcileVentLine(latestMapMinute(nextVitals));

  if (!changed) return null;
  return {
    vitals: nextVitals.sort((a, b) => a.min - b.min),
    events: nextEvents.sort((a, b) => a.min - b.min),
    ventilations: nextVentilations.sort((a, b) => a.startMin - b.startMin),
  };
}

function normalizeEvents(raw: unknown): Page1Data['timeline']['events'] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, i) => {
    const o = (item ?? {}) as Record<string, unknown>;
    return {
      id: String(o.id ?? '').trim() || `ev-${i + 1}`,
      min: clampMinute(o.min),
      type: String(o.type ?? ''),
      note: String(o.note ?? ''),
      ...(o.respRate == null || String(o.respRate).trim() === ''
        ? {}
        : {
            respRate: Math.max(
              RESP_RATE_MIN,
              Math.min(RESP_RATE_MAX, Math.round(Number(o.respRate) || RESP_RATE_MIN))
            ),
          }),
      ...(o.autofilled === true ? { autofilled: true } : {}),
    };
  });
}

// 一张麻醉单内三条里程碑各只能出现一次，且时刻必须严格递增。
export const ORDERED_MILESTONE_TYPES = [
  'anesthesia_start',
  'surgery_start',
  'surgery_end',
] as const;
export type OrderedMilestoneType = (typeof ORDERED_MILESTONE_TYPES)[number];
const ORDERED_MILESTONE_LABELS: Record<OrderedMilestoneType, string> = {
  anesthesia_start: '麻醉开始',
  surgery_start: '手术开始',
  surgery_end: '手术结束',
};
const MILESTONE_ORDER_TEXT = '麻醉开始 → 手术开始 → 手术结束';

function isOrderedMilestone(type: string): type is OrderedMilestoneType {
  return (ORDERED_MILESTONE_TYPES as readonly string[]).includes(type);
}

function readMilestoneTimes(
  events: EventItem[],
  skipId?: string
): { times: Partial<Record<OrderedMilestoneType, number>>; duplicate: OrderedMilestoneType | null } {
  const times: Partial<Record<OrderedMilestoneType, number>> = {};
  let duplicate: OrderedMilestoneType | null = null;
  for (const ev of events) {
    if (ev.id === skipId || !isOrderedMilestone(ev.type)) continue;
    if (times[ev.type] !== undefined) {
      duplicate = ev.type;
      continue;
    }
    times[ev.type] = Number(ev.min);
  }
  return { times, duplicate };
}

function milestoneOrderError(times: Partial<Record<OrderedMilestoneType, number>>): string | null {
  const a = times.anesthesia_start;
  const s = times.surgery_start;
  const e = times.surgery_end;
  if (a !== undefined && s !== undefined && a >= s) {
    return `顺序须为 ${MILESTONE_ORDER_TEXT}（麻醉开始须早于手术开始）`;
  }
  if (s !== undefined && e !== undefined && s >= e) {
    return `顺序须为 ${MILESTONE_ORDER_TEXT}（手术开始须早于手术结束）`;
  }
  return null;
}

/** 批量校验当前事件列表：重复或倒序时返回提示文案，正常返回 null。 */
export function validateEventOrder(events: EventItem[]): string | null {
  const { times, duplicate } = readMilestoneTimes(events);
  if (duplicate) return `${ORDERED_MILESTONE_LABELS[duplicate]}在一张麻醉单里只能出现一次`;
  return milestoneOrderError(times);
}

/** 新增/编辑单个事件前的校验：同类已存在或会破坏顺序时返回提示文案。 */
export function validateEventPlacement(
  events: EventItem[],
  candidate: { min: number; type: string },
  editingId?: string
): string | null {
  if (!isOrderedMilestone(candidate.type)) return null;
  const label = ORDERED_MILESTONE_LABELS[candidate.type];
  const { times, duplicate } = readMilestoneTimes(events, editingId);
  if (duplicate) return `${label}在一张麻醉单里只能出现一次`;
  if (times[candidate.type] !== undefined) return `${label}在一张麻醉单里只能出现一次`;
  return milestoneOrderError({ ...times, [candidate.type]: Number(candidate.min) });
}

// ==================== 机械通气区间（独立于生命体征） ====================

/** 归一化机械通气区间：起止钳制 0~MAX_MINUTES，频率 f 钳制 8~60，按起点排序。 */
export function normalizeVentilations(rows: unknown): VentilationInterval[] {
  if (!Array.isArray(rows)) return [];
  const out: VentilationInterval[] = [];
  rows.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const r = raw as Record<string, unknown>;
    const a = Number(r.startMin);
    const b = Number(r.endMin);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    const startMin = Math.max(0, Math.min(MAX_MINUTES, Math.round(Math.min(a, b))));
    const endMin = Math.max(0, Math.min(MAX_MINUTES, Math.round(Math.max(a, b))));
    const rawF = Number(r.frequency);
    const frequency = Math.max(
      RESP_RATE_MIN,
      Math.min(RESP_RATE_MAX, Math.round(Number.isFinite(rawF) && rawF > 0 ? rawF : 12))
    );
    const id =
      typeof r.id === 'string' && r.id ? r.id : `vent-${startMin}-${endMin}-${idx}`;
    out.push({ id, startMin, endMin, frequency });
  });
  const sorted = out.sort((x, y) => x.startMin - y.startMin || x.endMin - y.endMin);
  // 同一时间段只容许一条机械通气标记：历史数据如有重叠，保留靠前区间，
  // 后续区间起点顺延到前一条结束后的下一个采样格，完全被占用则丢弃。
  const nonOverlapping: VentilationInterval[] = [];
  for (const item of sorted) {
    let startMin = item.startMin;
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (prev && startMin <= prev.endMin) startMin = prev.endMin + STEP_MIN;
    if (startMin > item.endMin) continue;
    nonOverlapping.push(startMin === item.startMin ? item : { ...item, startMin });
  }
  return nonOverlapping;
}

/**
 * 机械通气区间在「已描记时间点」列表中的展示锚点分钟。
 * 取区间内部第一个 5min 采样格（startMin + STEP_MIN，严格落在 (startMin, endMin) 内），
 * 使点击该行时面板时间偏移落在通气区间内部、呼吸框按通气频率 f 只读显示；
 * 区间过短（不足一个采样格）时回退到 startMin（同样由通气覆盖，呼吸框按 f 只读）。
 */
export function ventilationAnchorMinute(vent: VentilationInterval): number {
  const start = Math.round(vent.startMin);
  const end = Math.round(vent.endMin);
  const inner = start + STEP_MIN;
  return inner < end ? Math.min(inner, MAX_MINUTES) : Math.min(start, MAX_MINUTES);
}

/**
 * 自主呼吸分钟是否落在机械通气区间内（闭区间，含起止分钟）。
 * 呼吸连线用此剔除这类自主呼吸节点：同一分钟内通气 start 节点会排在自主呼吸之前，
 * 若不剔除，相邻连线会把自主呼吸误连到区间 end，画出斜穿整段通气曲线的长线。
 * 仅影响连线展示；数据互斥由各处落点/归一化逻辑保证。
 */
export function isBreathInsideVentRange(
  min: number,
  ventilations: VentilationInterval[] | null | undefined
): boolean {
  return (ventilations || []).some((v) => min >= v.startMin && min <= v.endMin);
}

const LEGACY_VENT_FALLBACK_FREQ = 12;

// 旧版机械通气挂在体征采样点上（mechanicalVent + ventValue）：迁移为独立通气区间，
// 并清掉体征点上的通气字段（纯通气点直接丢弃），此后机械通气与生命体征录入互不关联。
function migrateLegacyVentPoints(points: VitalPoint[]): {
  vitals: VitalPoint[];
  ventilations: VentilationInterval[];
} {
  const runs: { startMin: number; endMin: number; y: number }[] = [];
  const ventPoints = points
    .filter((v) => v.mechanicalVent)
    .slice()
    .sort((a, b) => a.min - b.min);
  for (const v of ventPoints) {
    const y = typeof v.ventValue === 'number' ? yFromBpHr(v.ventValue) : -1;
    const last = runs[runs.length - 1];
    if (last && Math.abs(last.y - y) < 0.01 && v.min - last.endMin <= STEP_MIN) {
      last.endMin = v.min;
    } else {
      runs.push({ startMin: v.min, endMin: v.min, y });
    }
  }
  const ventilations: VentilationInterval[] = runs.map((run) => ({
    id: `vent-mig-${run.startMin}-${run.endMin}`,
    startMin: run.startMin,
    endMin: run.endMin,
    frequency:
      run.y < 0 ? LEGACY_VENT_FALLBACK_FREQ : respRateFromY(run.y),
  }));
  const vitalKeys = [
    'sbp', 'dbp', 'map', 'hr', 'spo2', 'etco2', 'bis',
    'tidalVolume', 'airwayPressure', 'peep', 'temp',
  ] as const;
  const vitals: VitalPoint[] = [];
  for (const v of points) {
    if (!v.mechanicalVent) {
      vitals.push(v);
      continue;
    }
    const cleaned: VitalPoint = { ...v, mechanicalVent: false };
    delete cleaned.ventValue;
    const hasData = vitalKeys.some((k) => cleaned[k] !== null && cleaned[k] !== undefined);
    if (hasData || cleaned.isManualOverride === true) vitals.push(cleaned);
  }
  return { vitals, ventilations };
}

export function normalizeFullRecord(raw: unknown): FullAnesthesiaRecord {
  const sample = createSampleFullRecord();
  const blank = createBlankFullRecord();
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;

  const recordId =
    typeof obj?.recordId === 'string' && obj.recordId.trim()
      ? obj.recordId
      : blank.recordId;

  const p1Raw =
    obj?.page1 && typeof obj.page1 === 'object'
      ? (obj.page1 as Record<string, unknown>)
      : obj?.timeline || obj?.patient || obj?.footer
        ? obj
        : null;

  const p2Raw =
    obj?.page2 && typeof obj.page2 === 'object'
      ? (obj.page2 as Record<string, unknown>)
      : null;

  const p1Meta = (p1Raw?.meta as Partial<Page1Data['meta']>) || {};
  const p1Patient = (p1Raw?.patient as Partial<Page1Data['patient']>) || {};
  const p1Timeline = (p1Raw?.timeline as Partial<Page1Data['timeline']>) || {};
  const p1Footer = (p1Raw?.footer as Partial<Page1Data['footer']>) || {};

  const p2Meta = (p2Raw?.meta as Partial<Page2Data['meta']>) || {};
  const p2Ga = (p2Raw?.generalAnesthesia as Partial<Page2Data['generalAnesthesia']>) || {};
  const p2Na = (p2Raw?.neuraxialAnesthesia as Partial<Page2Data['neuraxialAnesthesia']>) || {};
  const p2Rb = (p2Raw?.regionalBlock as Partial<Page2Data['regionalBlock']>) || {};
  const p2Inv = (p2Raw?.invasiveProcedures as Partial<Page2Data['invasiveProcedures']>) || {};
  const p2Pacu = (p2Raw?.dischargePacu as Partial<Page2Data['dischargePacu']>) || {};
  const p2Inc = (p2Raw?.specialIncidents as Partial<Page2Data['specialIncidents']>) || {};

  // 事件先归一：插管时刻决定 15min 组自动记录的起点
  const p1Events = normalizeEvents(p1Timeline.events);

  // 机械通气区间：独立字段；老数据从体征采样点上的 mechanicalVent 迁移，
  // 同时清掉体征点上的通气标记，不再随生命体征录入一起读写。
  const normalizedRawVitals = Array.isArray(p1Timeline.vitals)
    ? p1Timeline.vitals.map((v) => ({
        min: Math.max(0, Math.min(MAX_MINUTES, Number(v?.min) || 0)),
        sbp: v?.sbp ?? null,
        dbp: v?.dbp ?? null,
        map: v?.map ?? null,
        hr: v?.hr ?? null,
        spo2: v?.spo2 ?? null,
        etco2: v?.etco2 ?? null,
        bis: v?.bis ?? null,
        tidalVolume: v?.tidalVolume ?? null,
        airwayPressure: v?.airwayPressure ?? null,
        peep: v?.peep ?? null,
        temp: v?.temp ?? null,
        mechanicalVent: Boolean(v?.mechanicalVent),
        ...(typeof v?.ventValue === 'number' ? { ventValue: v.ventValue } : {}),
        // 仅显式为 true 时保留，避免给所有历史采样点凭空新增字段
        ...(v?.isManualOverride === true ? { isManualOverride: true } : {}),
        ...(v?.manualInterval === true ? { manualInterval: true } : {}),
        ...(v?.bpFromMap === true ? { bpFromMap: true } : {}),
        ...(v?.autofilled === true ? { autofilled: true } : {}),
        ...(v?.etco2Auto === true ? { etco2Auto: true } : {}),
        ...(v?.spo2Auto === true ? { spo2Auto: true } : {}),
      }))
    : [];
  const migratedVent = migrateLegacyVentPoints(normalizedRawVitals);
  const normalizedVentilations = Array.isArray(p1Timeline.ventilations)
    ? normalizeVentilations(p1Timeline.ventilations)
    : migratedVent.ventilations;

  // 一个时间轴只能有一种呼吸：自主呼吸与机械通气区间严格闭区间互斥，
  // 历史数据丢弃落在通气区间内（含起止分钟）的自主呼吸点。
  const p1EventsSafe = p1Events.filter(
    (ev) =>
      !(
        ev.type === 'spontaneous_breathing' &&
        normalizedVentilations.some((v) => ev.min >= v.startMin && ev.min <= v.endMin)
      )
  );

  // 自主呼吸每 5min 沿用前一次数值补点，止于首个机械通气区间起点；补点只在此处做一次。
  const lastRecordedMin = Math.max(
    migratedVent.vitals.length ? Math.max(...migratedVent.vitals.map((v) => v.min)) : 0,
    p1EventsSafe.length ? Math.max(...p1EventsSafe.map((ev) => Number(ev.min))) : 0
  );
  const p1EventsFilled = autofillBreathEvents(
    p1EventsSafe,
    normalizedVentilations,
    lastRecordedMin
  );

  const page1: Page1Data = {
    meta: {
      ...blank.page1.meta,
      ...p1Meta,
      // 老记录缺床号时回退空串（避免非字符串脏值）
      bedNo: typeof p1Meta.bedNo === 'string' ? p1Meta.bedNo : '',
    },
    patient: {
      ...blank.page1.patient,
      ...p1Patient,
      isEmergency: Boolean(p1Patient.isEmergency),
      // 老记录缺这两个字段时沿用新建默认值（择期 / 术前禁食 默认勾选）
      isElective:
        p1Patient.isElective === undefined
          ? blank.page1.patient.isElective
          : Boolean(p1Patient.isElective),
      asaGrade: applyAsaEmergency(
        p1Patient.asaGrade ?? blank.page1.patient.asaGrade,
        Boolean(p1Patient.isEmergency)
      ),
      fastingYes:
        p1Patient.fastingYes === undefined
          ? blank.page1.patient.fastingYes
          : Boolean(p1Patient.fastingYes),
      fastingNo: Boolean(p1Patient.fastingNo),
      // 麻醉前用药默认「无」、手术体位默认「平卧位」；老记录空值回退默认，「仰卧位」并入「平卧位」
      premedication: (() => {
        const raw =
          typeof p1Patient.premedication === 'string' ? p1Patient.premedication.trim() : '';
        return raw || blank.page1.patient.premedication;
      })(),
      // 麻醉前用药为「无」或空时不保留剂量；有用药时剂量按字符串保留，老记录缺字段回退空串
      premedicationDose: (() => {
        const med =
          typeof p1Patient.premedication === 'string' ? p1Patient.premedication.trim() : '';
        if (!med || med === '无') return '';
        return typeof p1Patient.premedicationDose === 'string'
          ? p1Patient.premedicationDose.trim()
          : '';
      })(),
      surgicalPosition: (() => {
        const raw =
          typeof p1Patient.surgicalPosition === 'string' ? p1Patient.surgicalPosition.trim() : '';
        if (!raw) return blank.page1.patient.surgicalPosition;
        return raw === '仰卧位' ? '平卧位' : raw;
      })(),
    },
    timeline: {
      ...blank.page1.timeline,
      ...p1Timeline,
      startTime:
        typeof p1Timeline.startTime === 'string' && p1Timeline.startTime
          ? p1Timeline.startTime
          : nowClockHM(),
      medications: Array.isArray(p1Timeline.medications)
        ? p1Timeline.medications
            .map((m, i) => normalizeMedication(m, i))
            .filter((m): m is MedicationItem => m !== null)
        : [],
      fluids: normalizeFluids(p1Timeline.fluids),
      outputs: normalizeOutputs(p1Timeline.outputs),
      // 体征分钟按录入值精确持久化（如 23min），载入时不再吸附到 5min 网格；
      // 画布描记层会单独吸附到网格显示。autofillVitals 内部已保留非网格点。
      vitals: normalizeIntervalVitals(autofillVitals(migratedVent.vitals)),
      ventilations: normalizedVentilations,
      events: p1EventsFilled,
      customMonitors: normalizeCustomMonitors(p1Timeline.customMonitors),
      // 七氟烷新鲜气体流量整单全局设定：随整单持久化并原样恢复。
      freshGasFlowText:
        typeof p1Timeline.freshGasFlowText === 'string'
          ? p1Timeline.freshGasFlowText
          : '',
      remarks:
        typeof p1Timeline.remarks === 'string' && p1Timeline.remarks.trim() !== LEGACY_SAMPLE_REMARKS
          ? p1Timeline.remarks
          : '',
      remarksByPage: Array.isArray(p1Timeline.remarksByPage)
        ? p1Timeline.remarksByPage.map((x) => String(x ?? ''))
        : [],
      pageCount: Number.isInteger(p1Timeline.pageCount)
        ? Math.max(1, Math.min(MAX_PAGES, Number(p1Timeline.pageCount)))
        : 1,
    },
    footer: {
      ...blank.page1.footer,
      ...p1Footer,
    },
  };

  const page2: Page2Data = {
    ...blank.page2,
    ...p2Raw,
    recordId: typeof p2Raw?.recordId === 'string' && p2Raw.recordId ? p2Raw.recordId : recordId,
    meta: {
      ...blank.page2.meta,
      ...p2Meta,
      bedNo: typeof p2Meta.bedNo === 'string' ? p2Meta.bedNo : '',
    },
    generalAnesthesia: {
      ...blank.page2.generalAnesthesia,
      ...p2Ga,
      induction: {
        ...blank.page2.generalAnesthesia.induction,
        ...(p2Ga.induction || {}),
      },
      intubation: {
        ...blank.page2.generalAnesthesia.intubation,
        ...(p2Ga.intubation || {}),
      },
      lma: {
        ...blank.page2.generalAnesthesia.lma,
        ...(p2Ga.lma || {}),
      },
    },
    neuraxialAnesthesia: {
      ...blank.page2.neuraxialAnesthesia,
      ...p2Na,
    },
    regionalBlock: {
      ...blank.page2.regionalBlock,
      ...p2Rb,
    },
    invasiveProcedures: {
      ...blank.page2.invasiveProcedures,
      ...p2Inv,
    },
    middleNotes: typeof p2Raw?.middleNotes === 'string' ? p2Raw.middleNotes : '',
    dischargePacu: {
      ...blank.page2.dischargePacu,
      ...p2Pacu,
      preExtubationChecks: {
        ...blank.page2.dischargePacu.preExtubationChecks,
        ...(p2Pacu.preExtubationChecks || {}),
      },
      aldreteBreakdown:
        p2Pacu.aldreteBreakdown && typeof p2Pacu.aldreteBreakdown === 'object'
          ? p2Pacu.aldreteBreakdown
          : {},
    },
    specialIncidents: {
      ...blank.page2.specialIncidents,
      ...p2Inc,
      hasSpecial: Boolean(p2Inc.hasSpecial),
    },
  };

  if (!raw) return sample;
  return { recordId, page1, page2 };
}

export function formatDateCode(
  year?: string,
  month?: string,
  day?: string
): string {
  const now = new Date();
  const y = (year || String(now.getFullYear())).replace(/\D/g, '').padStart(4, '0').slice(-4);
  const m = (month || String(now.getMonth() + 1)).replace(/\D/g, '').padStart(2, '0').slice(-2);
  const d = (day || String(now.getDate())).replace(/\D/g, '').padStart(2, '0').slice(-2);
  return `${y}${m}${d}`;
}

export function generateDailyRecordNo(
  options?: {
    year?: string;
    month?: string;
    day?: string;
    prefix?: string;
    existingNos?: string[];
  }
): string {
  const datePart = formatDateCode(options?.year, options?.month, options?.day);
  const prefix = options?.prefix ? `${options.prefix}-` : '';
  const base = `${prefix}${datePart}`;

  // 1. 若传入了已有编号列表，找出当天最大序号并 +1
  let maxSeq = 0;
  for (const rawNo of options?.existingNos || []) {
    const match = String(rawNo || '').match(new RegExp(`^${base}[-_]?(\\d+)$`));
    if (match) {
      const seq = parseInt(match[1], 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }

  // 2. 同时参考本地当天的递增计数，避免新建草稿时撞号
  let counterSeq = 0;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const key = `anesthesia_daily_seq_${base}`;
      counterSeq = parseInt(window.localStorage.getItem(key) || '0', 10) || 0;
      const nextSeq = Math.max(maxSeq, counterSeq) + 1;
      window.localStorage.setItem(key, String(nextSeq));
      return `${base}-${String(nextSeq).padStart(2, '0')}`;
    }
  } catch {
    // 忽略存储异常
  }

  return `${base}-${String(maxSeq + 1).padStart(2, '0')}`;
}

export function loadInitialFullRecord(): FullAnesthesiaRecord {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const savedFull = window.localStorage.getItem(STORAGE_KEY_FULL);
      if (savedFull) {
        const parsed = JSON.parse(savedFull);
        if (parsed && typeof parsed === 'object') {
          return normalizeFullRecord(parsed);
        }
      }

      const legacyP1 = window.localStorage.getItem(STORAGE_KEY_PAGE1_LEGACY);
      const legacyP2 = window.localStorage.getItem(STORAGE_KEY_PAGE2_LEGACY);
      if (legacyP1 || legacyP2) {
        return normalizeFullRecord({
          page1: legacyP1 ? JSON.parse(legacyP1) : undefined,
          page2: legacyP2 ? JSON.parse(legacyP2) : undefined,
        });
      }
    }
  } catch {
    // 忽略损坏的本地缓存，回退到示例记录
  }
  return createSampleFullRecord();
}

export function persistFullRecord(record: FullAnesthesiaRecord): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY_FULL, JSON.stringify(record));
    }
  } catch {
    // 忽略配额超限或隐私模式下的存储异常
  }
}