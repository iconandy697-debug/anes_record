// frontend/src/components/Page1Record.tsx
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Clock,
  Droplets,
  Flag,
  Pill,
  Plus,
  Syringe,
  Trash2,
  Users,
} from 'lucide-react';
import TimelineChart from './TimelineChart';
import DrugAutocompleteInput from './DrugAutocompleteInput';
import DrugLibraryModal from './DrugLibraryModal';
import InfusionConfigCalculator from './InfusionConfigCalculator';
import QuickDoseButtons from './QuickDoseButtons';
import StaffAutocompleteInput from './StaffAutocompleteInput';
import StaffLibraryModal from './StaffLibraryModal';
import SummaryBar from './panels/SummaryBar';
import { isSevoflurane, parseFreshFlowMlMin } from '../utils/summaryCalc';
import {
  doseTextFromPreset,
  ensureDoseUnit,
  isInhalationRouteDrug,
  isOxygenInhalation,
  resolveDoseUnit,
  retypeDoseText,
  splitConcentrationText,
  splitDoseText,
} from '../utils/doseUnit';
import {
  calculateInfusionRate,
  findInfusionConfigRule,
  findInfusionRateRules,
  formatConcentration,
  formatRate,
  parseConcentrationUgPerMl,
  preferredConcentrationUnit,
  type InfusionRateRule,
  type RateRegimenKind,
} from '../utils/infusionRateCalc';
import {
  drugGroup,
  isPlasmaItem,
  loadCustomDrugs,
  loadDeletedDrugKeys,
  mergeDrugLibrary,
  saveCustomDrugs,
  saveDeletedDrugKeys,
  type DrugPreset,
} from '../data/anesthesiaDrugs';
import {
  loadCustomStaff,
  loadDeletedStaffKeys,
  mergeStaffLibrary,
  saveCustomStaff,
  saveDeletedStaffKeys,
  type StaffMember,
  type StaffRole,
} from '../data/staffLibrary';
import {
  applyAsaEmergency,
  autofillVitalGridByClock,
  asaGradeOptions,
  EVENT_SYMBOLS,
  getEventSymbol,
  MAX_MINUTES,
  PAGE_MINUTES,
  calculateBmi,
  elapsedMinuteFromClock,
  formatOffsetClock,
  getMedSegments,
  inWindow,
  isBolusMed,
  isIntervalMed,
  isTimedMedType,
  dedupeVitals,
  derivedMap,
  extubationMinute,
  firstVitalIntervalMinute,
  isVitalIntervalDue,
  normalizeIntervalVitals,
  normalizeCustomMonitors,
  freeNoteSequenceMap,
  nowClockHM,
  normalizeAgeText,
  pageWindow,
  parseMinute,
  parseOptionalNumber,
  resolveIntervalVitalsAt,
  snapVitalMinute,
  validateEventOrder,
  validateEventPlacement,
  validateVitalForm,
  ventilationAnchorMinute,
  ventCoversVitalMin,
  vitalToForm,
  VITAL_INTERVAL_KEYS,
  withDerivedMap,
  withIntervalVitalsDisplay,
  withSegments,
  type BolusMedication,
  type ContinuousMedication,
  type MedicationItem,
  type Page1Data,
} from '../utils/recordUtils';
import { STEP_MIN } from '../constants/record';
import {
  buildPreopSpecialText,
  PREOP_SPECIAL_OPTIONS,
} from '../utils/preopSpecialNotes';
import type { EventItem, FluidCategory, StandardEventType, VitalFormState, VentilationInterval, VitalPoint } from '../types/record';
import {
  type EventLegendKey,
  type VitalMarkerKey,
  type VitalMarkerPlacement,
} from '../constants/timelineLayout';
import { BP_VALUE_MAX, RESP_RATE_MAX, RESP_RATE_MIN } from '../utils/timelineGeometry';
import {
  estimateBpFromMap,
  findBpBaseline,
  findPreviousHr,
  type BpBaseline,
  type MapBpEstimate,
} from '../utils/mapBpEstimate';

export interface Page1RecordProps {
  data: Page1Data;
  onChange: React.Dispatch<React.SetStateAction<Page1Data>>;
  curPage: number;
  pageCount: number;
  totalCombinedPages: number;
  printAll: boolean;
  drawerOpen: boolean;
  onGoToPage: (pageIndex: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onOpenDrawer?: () => void;
}

type InductionDrugDraft = {
  id: string;
  name: string;
  concentration: string;
  doseText: string;
};

// 输注速度计算卡片的本地草稿；ruleId 变化时说明换了药，自动回退到该方案推荐起点
type RateCalcState = {
  ruleId: string;
  kind: RateRegimenKind;
  dose: string;
  minutes: string;
  weight: string;
};

// 两阶段方案（首量 + 维持）两行式面板各自的录入草稿；体重统一取患者信息，不在行内另存
type TwoPhaseRowDraft = {
  dose: string;
  minutes: string;
};

// 生命体征默认值：新建常规监测点（收缩压/舒张压/脉搏）时预填；
// 呼吸与 SPO2 只在 0min 或首次记录时带出默认值，其余时间点仍按空白草稿 / 15min 沿用规则；
// 其余 15min 组（ETCO2/BIS/潮气量/气道压/PEEP/体温）不预填。
// 平均压-map 由收缩/舒张压自动计算，不设默认。
const VITAL_DEFAULTS = {
  sbp: 120,
  dbp: 80,
  hr: 70,
  spo2: 96,
  respRate: 16,
};

// 手术体位下拉候选项（默认「平卧位」）
const SURGICAL_POSITIONS = ['平卧位', '左侧卧位', '右侧卧位', '俯卧位', '截石位'];

// 点击标记 / 改单个输入框时只写这一项，避免把同刻其他未录入项覆盖掉。
const VITAL_FIELD_TO_POINT_KEY: Partial<Record<keyof VitalFormState, keyof VitalPoint>> = {
  sbp: 'sbp',
  dbp: 'dbp',
  map: 'map',
  hr: 'hr',
  spo2: 'spo2',
  etco2: 'etco2',
  bis: 'bis',
  tidalVolume: 'tidalVolume',
  airwayPressure: 'airwayPressure',
  peep: 'peep',
  temp: 'temp',
};

const emptyVitalPoint = (min: number, mechanicalVent: boolean): VitalPoint => ({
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
  mechanicalVent,
});

// 画布落 MAP 反推血压：基线取首次三项齐全的采样点，心率优先级为
// 该分钟录入值 > 前一次心率 > 基线心率。map 作为独立录入值保留（bpFromMap），不再被公式覆盖。
function buildMapDerivedPoint(
  base: VitalPoint,
  mapValue: number,
  baseline: BpBaseline | null,
  hrAtMin?: number | null
): { point: VitalPoint; estimate: MapBpEstimate } | null {
  if (!baseline) return null;
  const map = Math.max(20, Math.min(BP_VALUE_MAX, Math.round(mapValue)));
  const estimate = estimateBpFromMap(baseline, map, hrAtMin);
  return {
    point: {
      ...base,
      sbp: estimate.sbp,
      dbp: estimate.dbp,
      map,
      bpFromMap: true,
      autofilled: false,
    },
    estimate,
  };
}

// 心率写入/清除 MAP 反推点时，用新心率（清除则回退前一次心率）重算 SBP/DBP。
// map 保持不变，画布上的 v/^/* 符号与折线随数据自动移动到新位置。
// 非 MAP 反推点返回 null，交由常规合并逻辑处理。
function applyHrToMapDerivedPoint(
  vitals: VitalPoint[],
  min: number,
  hr: number | null
): VitalPoint | null {
  const current = vitals.find((v) => v.min === min);
  if (!current || current.bpFromMap !== true || current.map == null) return null;
  const baseline = findBpBaseline(vitals);
  if (!baseline) return null;
  const hrForCalc =
    hr !== null && Number.isFinite(hr) && hr > 0
      ? hr
      : findPreviousHr(vitals, min) ?? baseline.hr;
  const updated = { ...current, hr };
  return buildMapDerivedPoint(updated, current.map, baseline, hrForCalc)?.point ?? null;
}

// 机械通气区间建立时，清掉区间内（含起止分钟）的自动补点呼吸事件。
// 自动补点不构成互斥冲突，只有用户手动录入的自主呼吸才拦截区间落点。
function pruneAutofilledBreathsInRange(
  events: EventItem[],
  from: number,
  to: number
): EventItem[] {
  return events.filter(
    (ev) =>
      !(
        ev.type === 'spontaneous_breathing' &&
        ev.autofilled === true &&
        Number(ev.min) >= from &&
        Number(ev.min) <= to
      )
  );
}

// 写入单个体征字段：按 min 合并，只改这一个字段，绝不改写同刻其他体征。
// 收缩压/舒张压/脉搏三项独立录入；平均压不单独录入，每次写入后按
// MAP = (收缩压 + 2 × 舒张压) / 3 自动重算并写回 map 字段（缺任一项则清空），
// 曲线区据此自动描记平均动脉压符号与折线。
// 由 MAP 反推得到的点一旦手动改了收缩压/舒张压，即解除独立平均压、恢复公式派生。
function mergeVitalField(
  base: VitalPoint,
  field: keyof VitalFormState,
  value: number | null
): VitalPoint {
  const key = VITAL_FIELD_TO_POINT_KEY[field];
  if (!key) return base;
  const next = { ...base, [key]: value };
  delete next.autofilled; // 用户写过的点不再是自动补点，可作为 MAP 反推基线
  if (field === 'sbp' || field === 'dbp') next.bpFromMap = false;
  return withDerivedMap(next);
}

// 加速模式批量提交：把多个落点按分钟合并成一次写入，口径与 writeVitalField 一致
// （单项合并、只改落点字段、不覆盖同刻其他体征、平均压随收缩/舒张压自动派生、不带机械通气）。
// 平均压落点按基线反推收缩压/舒张压，并保留独立平均压。
// 新建采样点 mechanicalVent 一律 false，与三项体征完全解耦。纯函数，供 onChange updater 与表单预览共用。
function applyVitalPlacements(
  vitals: VitalPoint[],
  placements: VitalMarkerPlacement[],
  baseline: BpBaseline | null
): VitalPoint[] {
  const grouped = new Map<number, VitalMarkerPlacement[]>();
  placements.forEach((p) => {
    const list = grouped.get(p.min) ?? [];
    list.push(p);
    grouped.set(p.min, list);
  });
  let next = [...vitals];
  grouped.forEach((items, min) => {
    let entry = next.find((v) => v.min === min) ?? emptyVitalPoint(min, false);
    items.forEach((p) => {
      if (p.kind === 'map') {
        const hrAtMin = parseOptionalNumber(entry.hr);
        const hrForCalc =
          hrAtMin !== null && !Number.isNaN(hrAtMin)
            ? hrAtMin
            : findPreviousHr(vitals, min) ?? baseline?.hr;
        const built = buildMapDerivedPoint(entry, p.value, baseline, hrForCalc);
        if (built) entry = built.point;
        return;
      }
      entry = mergeVitalField(entry, p.kind, p.value);
    });
    next = [...next.filter((v) => v.min !== min), entry];
  });
  return next.sort((a, b) => a.min - b.min);
}

// 15min 组记录摘要（仅列出该分钟确实有值的项；中间 5/10min 点留空不显示）。
function intervalVitalSummary(v: VitalPoint): string {
  const parts: string[] = [];
  if (v.spo2 !== null && v.spo2 !== undefined) parts.push(`SPO2 ${v.spo2}%`);
  if (v.etco2 !== null && v.etco2 !== undefined) parts.push(`ETCO2 ${v.etco2}`);
  if (v.bis !== null && v.bis !== undefined) parts.push(`麻醉深度监测(BIS) ${v.bis}`);
  if (v.tidalVolume !== null && v.tidalVolume !== undefined) parts.push(`潮气量 ${v.tidalVolume}`);
  if (v.airwayPressure !== null && v.airwayPressure !== undefined) {
    parts.push(`气道压 ${v.airwayPressure}`);
  }
  if (v.peep !== null && v.peep !== undefined) parts.push(`PEEP ${v.peep}`);
  if (v.temp !== null && v.temp !== undefined) parts.push(`${v.temp}℃`);
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

function blankVitalFormAt(min: number, mechanicalVent: boolean): VitalFormState {
  return {
    min,
    sbp: '',
    dbp: '',
    map: '',
    hr: '',
    spo2: '',
    etco2: '',
    bis: '',
    tidalVolume: '',
    airwayPressure: '',
    peep: '',
    temp: '',
    respRate: '',
    mechanicalVent,
    bpFromMap: false,
  };
}

// 表单是否仍为新建记录时的初始默认草稿（用户尚未录入任何内容）。
// 仅在此状态下允许自动补记把面板定位到最新时间点，避免打断手工录入。
function isInitialVitalFormDraft(form: VitalFormState): boolean {
  return (
    form.min === '0' &&
    form.sbp === VITAL_DEFAULTS.sbp &&
    form.dbp === VITAL_DEFAULTS.dbp &&
    form.map === String(derivedMap(VITAL_DEFAULTS.sbp, VITAL_DEFAULTS.dbp) ?? '') &&
    form.hr === VITAL_DEFAULTS.hr &&
    form.spo2 === String(VITAL_DEFAULTS.spo2) &&
    form.etco2 === '' &&
    form.bis === '' &&
    form.tidalVolume === '' &&
    form.airwayPressure === '' &&
    form.peep === '' &&
    form.temp === '' &&
    form.respRate === String(VITAL_DEFAULTS.respRate) &&
    form.mechanicalVent === true &&
    form.bpFromMap === false
  );
}

// 0min 或首次记录（尚无体征点）时，呼吸与 SPO2 草稿带出默认值；已有值不覆盖。
// 其余时间点维持空白草稿，SPO2 仍按首次记录后每 15min 沿用的规则显示。
function withFirstRecordDefaults(
  form: VitalFormState,
  min: number,
  vitals: VitalPoint[]
): VitalFormState {
  if (min !== 0 && vitals.length > 0) return form;
  return {
    ...form,
    spo2: form.spo2 === '' ? String(VITAL_DEFAULTS.spo2) : form.spo2,
    respRate: form.respRate === '' ? String(VITAL_DEFAULTS.respRate) : form.respRate,
  };
}

type InductionExtra = {
  isInduction?: boolean;
  inductionItems?: Array<{
    name: string;
    concentration?: string;
    doseText: string;
  }>;
};

// 保持判别联合可收窄：交集若写成 MedicationItem & {...} 会丢掉 type 判别能力
type MedicationWithInduction =
  | (BolusMedication & InductionExtra)
  | (ContinuousMedication & InductionExtra);

// 聚焦并滚动到录入框：同一个框已经聚焦时，再次 focus() 不会触发浏览器滚动，
// 因此必须显式 scrollIntoView，否则从时间轴线段跳回来时页面停在原处。
function focusAndRevealInput(el: HTMLInputElement, selectText: boolean) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (selectText) el.select();
}

function focusInputSoon(el: HTMLInputElement | null | undefined, selectText = false) {
  if (!el) return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      focusAndRevealInput(el, selectText);
    });
  });
}

// 切换标签页后再聚焦：调用瞬间目标输入框还没挂载，必须延迟读取 ref
function focusInputRefSoon(getEl: () => HTMLInputElement | null, selectText = false) {
  // 面板标签页/浮层渲染完成时机不定；用 setTimeout 而非 rAF，后台标签页也能可靠聚焦
  let tries = 0;
  const tick = () => {
    const el = getEl();
    if (el) {
      focusAndRevealInput(el, selectText);
      return;
    }
    if (++tries < 12) window.setTimeout(tick, 24);
  };
  window.setTimeout(tick, 0);
}

// 持续泵注时段列表中新增的一行：默认接在上一段之后，开始 = 上一段结束，
// 结束按同样时长顺延，避免重叠、也不触发「结束须晚于开始」校验。
type MedSegmentRow = {
  id: string;
  startMin: number | string;
  endMin: number | string;
  doseText: string;
  /** 氧气吸入该时段的氧浓度（%），与氧流量分开记录 */
  oxygenConcentration?: string;
  /** 配置换算卡该时段的目标剂量（单位随药规则）；缺省时随第一时段 */
  targetDose?: string;
  /** 实时计时中：开始时间取点击时的系统时刻，结束时间未定 */
  running?: boolean;
  /** 计时开始的系统时刻，供倒计时按真实秒数推进 */
  runningStartedAt?: number;
};

function nextRateRange(startMin: number, endMin: number): MedSegmentRow {
  const span = Math.max(1, endMin - startMin);
  const nextStart = Math.min(endMin, MAX_MINUTES - 1);
  const nextEnd = Math.min(MAX_MINUTES, nextStart + span);
  return {
    id: `seg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    startMin: nextStart,
    endMin: nextEnd > nextStart ? nextEnd : nextStart + 1,
    doseText: '',
  };
}

// 用药途径统一显示为 i.v.；兼容历史记录中保存的「静脉推注 / 静脉单次推注」。
function normalizeRoute(route?: string): string {
  const text = String(route ?? '').trim();
  if (!text) return '';
  return /静脉(单次)?推注/.test(text) ? 'i.v.' : text;
}

const createDefaultInductionDrugs = (): InductionDrugDraft[] => [
  { id: 'ind-1', name: '丙泊酚', concentration: '', doseText: 'mg' },
  { id: 'ind-2', name: '舒芬太尼', concentration: '', doseText: 'μg' },
  { id: 'ind-3', name: '罗库溴铵', concentration: '', doseText: 'mg' },
];

export default function Page1Record({
  data,
  onChange,
  curPage,
  pageCount,
  totalCombinedPages,
  printAll,
  drawerOpen,
  onGoToPage,
  onNotify,
  onOpenDrawer,
}: Page1RecordProps) {
  const [vitalErrors, setVitalErrors] = useState<string[]>([]);
  const [medError, setMedError] = useState('');
  const [activeTab, setActiveTab] = useState<'vitals' | 'meds' | 'fluids' | 'events'>('vitals');
  // 术前特殊情况模板勾选状态（仅用于生成文本，不入库；结果写入 patient.specialNotes）。
  const [preopSelectedKeys, setPreopSelectedKeys] = useState<string[]>([]);
  const [preopTemplateOpen, setPreopTemplateOpen] = useState(false);

  const [customDrugs, setCustomDrugs] = useState<DrugPreset[]>(() => loadCustomDrugs());
  const [deletedDrugKeys, setDeletedDrugKeys] = useState<string[]>(() => loadDeletedDrugKeys());
  const [drugLibraryOpen, setDrugLibraryOpen] = useState(false);

  const [customStaff, setCustomStaff] = useState<StaffMember[]>(() => loadCustomStaff());
  const [deletedStaffKeys, setDeletedStaffKeys] = useState<string[]>(() => loadDeletedStaffKeys());
  const [staffLibraryOpen, setStaffLibraryOpen] = useState(false);
  const [staffModalRole, setStaffModalRole] = useState<StaffRole>('anesthesiologist');
  const surgeonRef = useRef<HTMLInputElement>(null);
  const surgeon2Ref = useRef<HTMLInputElement>(null);
  const surgeon3Ref = useRef<HTMLInputElement>(null);
  const anesthesiologistRef = useRef<HTMLInputElement>(null);
  const anesthesiologist2Ref = useRef<HTMLInputElement>(null);
  const anesthesiaNurseRef = useRef<HTMLInputElement>(null);
  const scrubNurseRef = useRef<HTMLInputElement>(null);
  const circulatingNurseRef = useRef<HTMLInputElement>(null);
  const medDoseRef = useRef<HTMLInputElement>(null);
  const medNameRef = useRef<HTMLInputElement>(null);
  // 画布带出药名（含氧气吸入）跳转用药面板时递增，避免药品名称框自动展开候选库
  const [medNameSuppressSignal, setMedNameSuppressSignal] = useState(0);
  const medStartRef = useRef<HTMLInputElement>(null);
  const fluidDoseRef = useRef<HTMLInputElement>(null);
  const fluidNameRef = useRef<HTMLInputElement>(null);
  const fluidStartRef = useRef<HTMLInputElement>(null);
  const outputValueRef = useRef<HTMLInputElement>(null);
  const inductionDoseRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // 拔管时刻：拔管后 ETCO2 不再沿用/显示，传给 15min 组展示与表单回填逻辑。
  const extMin = useMemo(
    () => extubationMinute(data.timeline.events),
    [data.timeline.events]
  );
  // 同一分钟只保留一个采样点：面板列表与计数也用去重后的数据，杜绝同刻出现两个同名标记。
  // 自主呼吸归属体征记录：把 events 里的自主呼吸并入列表，标记面板的“记录”不再列它。
  // 15min 组（SPO2/ETCO2/BIS/潮气量/气道压/PEEP/体温）按规则展示：有效记录点显示沿用值，
  // 中间 5/10min 点留空；有效记录点缺失时补出仅含这七项的展示行，不写回原始数据。
  const vitalRecordList = useMemo(() => {
    type Row = {
      key: string;
      min: number;
      vital?: VitalPoint;
      respRate?: number | null;
      vent?: VentilationInterval;
    };
    const byMin = new Map<number, Row>();
    withIntervalVitalsDisplay(dedupeVitals(data.timeline.vitals), extMin).forEach((v) =>
      byMin.set(v.min, { key: `v-${v.min}`, min: v.min, vital: v })
    );
    (data.timeline.events || []).forEach((ev) => {
      if (ev.type !== 'spontaneous_breathing') return;
      const min = Number(ev.min);
      const row = byMin.get(min) ?? { key: `v-${min}`, min };
      row.respRate = ev.respRate ?? null;
      byMin.set(min, row);
    });
    const rows: Row[] = [...byMin.values()];
    // 机械通气像自主呼吸一样纳入已描记时间点：每个通气区间按其内部采样锚点单独成行。
    (data.timeline.ventilations || []).forEach((vent) => {
      rows.push({ key: `vent-${vent.id}`, min: ventilationAnchorMinute(vent), vent });
    });
    return rows.sort((a, b) => a.min - b.min);
  }, [data.timeline.vitals, data.timeline.events, data.timeline.ventilations, extMin]);
  const storedVitalMins = useMemo(
    () => new Set((data.timeline.vitals || []).map((v) => v.min)),
    [data.timeline.vitals]
  );
  // 15min 组首次记录分钟（anchor）：无记录时为 null，任意分钟都可完成首次记录。
  const intervalAnchor = useMemo(
    () => firstVitalIntervalMinute(data.timeline.vitals || []),
    [data.timeline.vitals]
  );
  const drugLibrary = useMemo(
    () => mergeDrugLibrary(customDrugs, deletedDrugKeys),
    [customDrugs, deletedDrugKeys]
  );
  // 切换类别时按药库分组重置药名，避免血浆/血制品名称残留到输液栏
  const resolveFluidName = (name: string, nextCategory: string) => {
    const preset = drugLibrary.find((d) => d.name === name);
    if (nextCategory === 'infusion') {
      return preset && drugGroup(preset) === 'fluid' ? name : '乳酸林格液';
    }
    if (nextCategory === 'transfusion') {
      return preset && drugGroup(preset) === 'blood' && !isPlasmaItem(preset) ? name : '';
    }
    return preset && isPlasmaItem(preset) ? name : '';
  };
  const staffLibrary = useMemo(
    () => mergeStaffLibrary(customStaff, deletedStaffKeys),
    [customStaff, deletedStaffKeys]
  );

  const handleSaveCustomDrugs = (nextCustomDrugs: DrugPreset[]) => {
    setCustomDrugs(nextCustomDrugs);
    saveCustomDrugs(nextCustomDrugs);
  };

  const handleSaveDeletedDrugKeys = (nextDeletedDrugKeys: string[]) => {
    setDeletedDrugKeys(nextDeletedDrugKeys);
    saveDeletedDrugKeys(nextDeletedDrugKeys);
  };

  const handleSaveCustomStaff = (nextCustomStaff: StaffMember[]) => {
    setCustomStaff(nextCustomStaff);
    saveCustomStaff(nextCustomStaff);
  };

  const handleSaveDeletedStaffKeys = (nextDeletedStaffKeys: string[]) => {
    setDeletedStaffKeys(nextDeletedStaffKeys);
    saveDeletedStaffKeys(nextDeletedStaffKeys);
  };

  const openStaffModalWithRole = (role: StaffRole) => {
    setStaffModalRole(role);
    setStaffLibraryOpen(true);
  };

  // 按住 Shift 时体征数值输入框步长切为 1（松开恢复各自默认步长），便于精细调节
  const [shiftHeld, setShiftHeld] = useState(false);
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(false);
    };
    const onBlur = () => setShiftHeld(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const [vitalForm, setVitalForm] = useState<VitalFormState>({
    // 新建/清空/载入麻醉单时从 0min 起录（组件随 recordSession 重挂载）
    min: 0,
    sbp: VITAL_DEFAULTS.sbp,
    dbp: VITAL_DEFAULTS.dbp,
    map: String(derivedMap(VITAL_DEFAULTS.sbp, VITAL_DEFAULTS.dbp) ?? ''),
    hr: VITAL_DEFAULTS.hr,
    // 首次记录默认带出 SPO2 96；其余 15min 组只在手动录入时才有值
    spo2: String(VITAL_DEFAULTS.spo2),
    // ETCO2/麻醉深度(BIS)/潮气量/气道压/PEEP/体温不再预填默认值，只在手动录入时才有值
    etco2: '',
    bis: '',
    tidalVolume: '',
    airwayPressure: '',
    peep: '',
    temp: '',
    respRate: String(VITAL_DEFAULTS.respRate),
    mechanicalVent: true,
  });
  // 自定义监测行（PEEP 下方两行空白监测行）：名称即时写入记录，数值草稿按「记录时间」写入
  const customMonitors = useMemo(
    () => normalizeCustomMonitors(data.timeline.customMonitors),
    [data.timeline.customMonitors]
  );
  const [customValueDrafts, setCustomValueDrafts] = useState<[string, string]>(['', '']);
  // 只关心已保存数值点的变化（改项目名称不应把未写入的数值草稿冲掉）
  const customPointsKey = useMemo(
    () =>
      customMonitors
        .map((m) => m.points.map((p) => `${p.min}:${p.value}`).join(','))
        .join('|'),
    [customMonitors]
  );
  // 记录时间变化或画布直接改值时，把该分钟已存的自定义数值回填到草稿
  useEffect(() => {
    const parsed = parseMinute(vitalForm.min);
    const min = parsed === null ? null : snapVitalMinute(parsed);
    setCustomValueDrafts(
      customMonitors.map((m) =>
        min === null ? '' : m.points.find((p) => p.min === min)?.value ?? ''
      ) as [string, string]
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vitalForm.min, customPointsKey]);
  const updateCustomMonitorName = (slot: number, value: string) => {
    onChange((prev) => {
      const list = normalizeCustomMonitors(prev.timeline.customMonitors);
      list[slot] = { ...list[slot], name: value.slice(0, 20) };
      return { ...prev, timeline: { ...prev.timeline, customMonitors: list } };
    });
  };
  const writeCustomMonitorValue = (slot: number) => {
    const parsed = parseMinute(vitalForm.min);
    if (parsed === null) {
      onNotify(`记录时间须为 0~${MAX_MINUTES} 的整数`, 'error');
      return;
    }
    const min = snapVitalMinute(parsed);
    const text = customValueDrafts[slot].trim().slice(0, 16);
    const label = customMonitors[slot].name || `项目${slot + 1}`;
    onChange((prev) => {
      const list = normalizeCustomMonitors(prev.timeline.customMonitors);
      const points = list[slot].points.filter((p) => p.min !== min);
      if (text) points.push({ min, value: text });
      list[slot] = { ...list[slot], points: points.sort((a, b) => a.min - b.min) };
      return { ...prev, timeline: { ...prev.timeline, customMonitors: list } };
    });
    onNotify(
      text ? `已记录 ${label} @${min} min：${text}` : `已清除 ${label} @${min} min 的数值`
    );
  };
  // 当前记录时间是否落在机械通气覆盖分钟内：是则呼吸框锁定为通气频率 f（不再作为自主呼吸录入）。
  // 一个时间轴只能有一种呼吸，区间起止分钟同样由通气占用，不再与自主呼吸共存。
  const activeVentAtVitalMin = useMemo(() => {
    const rawMin = parseMinute(vitalForm.min);
    if (rawMin === null) return null;
    // 与保存时的 entry.min 一致，先吸附到 5 分钟网格再判断通气时段
    const min = snapVitalMinute(rawMin);
    return (
      (data.timeline.ventilations || []).find((v) => ventCoversVitalMin(v, min)) ?? null
    );
  }, [vitalForm.min, data.timeline.ventilations]);

  // 点击体征标记写入后，记下该采样点；之后在这张表单里改数值即时回写同一时间点。
  // 改时间偏移或切到别的时间点会解除锚定，避免误改另一个采样点。
  const vitalSyncMinRef = useRef<number | null>(null);
  // 体征面板输入框 DOM 引用：回车保存后按手序把焦点送到下一个输入框。
  const vitalInputRefs = useRef<
    Partial<Record<
      'map' | 'sbp' | 'dbp' | 'hr' | 'respRate' | 'spo2' | 'etco2' | 'bis' |
      'tidalVolume' | 'airwayPressure' | 'peep' | 'temp',
      HTMLInputElement | null
    >>
  >({});
  const [medForm, setMedForm] = useState({
    name: '丙泊酚',
    concentration: '10mg/ml',
    type: 'continuous' as 'continuous' | 'bolus' | 'induction' | 'inhalation',
    startMin: 40 as number | string,
    endMin: 80 as number | string,
    atMin: 10 as number | string,
    doseText: '25',
    oxygenConcentration: '' as string,
    route: 'i.v.',
    inductionRoute: 'i.v.',
    inductionDrugs: createDefaultInductionDrugs(),
  });

  const [selectedContMedId, setSelectedContMedId] = useState('med-1');
  // 持续泵注的时段列表：第一时段就是 medForm（起止 + 速率），这里存第 2 段及之后的行。
  // 单位统一由当前给药方式 / 药品推导，不再是独立「变速时段」的口径。
  const [extraSegRows, setExtraSegRows] = useState<MedSegmentRow[]>([]);
  // 第一时段是否处于「实时计时」：开始时间由点击时的系统时刻换算，结束时间待点击结束时才写入
  const [firstSegRunning, setFirstSegRunning] = useState(false);
  // 计时锚点：用真实 epoch 毫秒推进倒计时，避免记录 startTime 晚于当前时刻时 nowMin 恒为 0
  const [firstSegStartedAt, setFirstSegStartedAt] = useState<number | null>(null);
  const [rateSegError, setRateSegError] = useState('');
  const extraSegRefs = useRef<Record<string, HTMLInputElement | null>>({});
  // 输注速度计算卡片：方案 / 剂量 / 首量时长 / 体重（体重留空时直接用患者信息中的体重）
  const [rateCalc, setRateCalc] = useState<RateCalcState>({
    ruleId: '',
    kind: 'loading',
    dose: '0.5',
    minutes: '10',
    weight: '',
  });
  // 两行式面板：首量与维持各自保留剂量 / 时长 / 体重草稿，互不干扰
  const [twoPhaseDraft, setTwoPhaseDraft] = useState<{
    loading: TwoPhaseRowDraft;
    maintenance: TwoPhaseRowDraft;
  }>({
    loading: { dose: '0.5', minutes: '10' },
    maintenance: { dose: '0.2', minutes: '' },
  });
  // 首量是否已点「确定」提交：仅用于已提交态的灰色视觉提示，字段仍保持可编辑
  const [loadingCommitted, setLoadingCommitted] = useState(false);
  // 持续泵注药「目标剂量」（单位随药规则）：配置卡内输入，按药规则 id 存储，换药自动回落推荐起点
  const [configTargetDoseState, setConfigTargetDoseState] = useState<{
    ruleId: string;
    dose: string;
  }>({ ruleId: '', dose: '' });
  // 「当前编辑时段」：0 = 第一时段，1..n = extraSegRows[index-1]。
  // 配置卡改目标剂量只作用于该时段，避免一次修改改写所有时段的横线数值。
  const [activeConfigSegIndex, setActiveConfigSegIndex] = useState(0);
  const [selectedMedDrug, setSelectedMedDrug] = useState<DrugPreset | null>(null);
  const [selectedFluidDrug, setSelectedFluidDrug] = useState<DrugPreset | null>(null);
  const [selectedInductionDrugs, setSelectedInductionDrugs] = useState<
    Record<string, DrugPreset>
  >({});

  const [fluidForm, setFluidForm] = useState({
    name: '乳酸林格液',
    category: 'infusion' as FluidCategory,
    startMin: 0 as number | string,
    endMin: 80 as number | string,
    doseText: '500ml',
  });
  // 切换输液/输血/血浆后通知药名联想框展开对应候选
  const [fluidRevealSignal, setFluidRevealSignal] = useState(0);

  const [outputForm, setOutputForm] = useState({
    atMin: 80 as number | string,
    label: '尿量',
    valueText: '120ml',
  });
  // 从画布点「出血量/尿量」跳转回填时的编辑目标：有值则提交走更新（按段拼回），为空则走新增。
  // partIndex 兼容历史合并写法「尿量/出血」：1=出血量段、0=尿量段、null=单条整段。
  const [editingOutput, setEditingOutput] = useState<{
    label: '出血量' | '尿量';
    id: string;
    partIndex: number | null;
    originalValueText: string;
  } | null>(null);

  const [eventForm, setEventForm] = useState({
    min: 12 as number | string,
    type: 'intubation' as StandardEventType,
    note: '',
    respRate: 16 as number | string,
  });
  // 点击时间轴已有操作标记回填后，确认时更新该条而不是重复新增
  const [pendingEventId, setPendingEventId] = useState<string | null>(null);
  const freeNoteSeqById = useMemo(
    () => freeNoteSequenceMap(data.timeline.events || []),
    [data.timeline.events]
  );
  const eventMinRef = useRef<HTMLInputElement>(null);
  const eventNoteRef = useRef<HTMLInputElement>(null);

  // 时间轴画线后待补充具体数据的记录：面板提交时更新它，避免重复新增
  const [pendingSegmentTarget, setPendingSegmentTarget] = useState<{
    kind: 'med' | 'fluid' | 'bolus';
    id: string;
    segIndex?: number;
  } | null>(null);

  // 当前画布拖拽正在同步的面板目标，避免同一拖拽过程中反复整表回填覆盖草稿
  const rangePreviewTargetRef = useRef<string | null>(null);
  const rangePreviewFocusAtRef = useRef(0);

  // 画完线段后跳到录入面板对应标签，带入药名与起止时间并聚焦剂量/速率输入框
  const handleSegmentDrawn = ({
    source,
    drugName,
    startMin,
    endMin,
    itemId,
  }: {
    source: 'med' | 'infusion' | 'transfusion';
    drugName: string;
    startMin: number;
    endMin: number;
    itemId: string;
  }) => {
    onOpenDrawer?.();
    if (source === 'med') {
      const preset = drugLibrary.find((d) => d.name === drugName);
      setActiveTab('meds');
      setSelectedContMedId(itemId);
      setSelectedMedDrug(preset ?? null);
      setMedForm((prev) => ({
        ...prev,
        name: drugName,
        // 从药库带出该药的浓度和给药方式，避免画线跳转后浓度框空白
        concentration: preset?.defaultConcentration ?? '',
        type: preset?.defaultType === 'inhalation' ? 'inhalation' : 'continuous',
        route: preset?.defaultRoute ?? prev.route,
        startMin,
        endMin,
        atMin: startMin,
        doseText: '',
      }));
      setFirstSegRunning(false);
      setExtraSegRows([]);
      setRateSegError('');
      setPendingSegmentTarget({ kind: 'med', id: itemId, segIndex: 0 });
      rangePreviewTargetRef.current = `med:${itemId}:0`;
      // 画布固定行（如氧气吸入）已带出药名：收起并抑制药品库自动弹出
      if (drugName.trim()) setMedNameSuppressSignal((n) => n + 1);
      // 空白备用行没有预印药名：先聚焦药名框，录入后再填速率
      focusInputRefSoon(
        () => (drugName.trim() ? medDoseRef.current : medNameRef.current),
        true
      );
    } else {
      setActiveTab('fluids');
      setFluidForm((prev) => ({
        ...prev,
        name: drugName,
        category: source === 'transfusion' ? 'transfusion' : 'infusion',
        startMin,
        endMin,
        doseText: '',
      }));
      setFluidRevealSignal((n) => n + 1);
      setPendingSegmentTarget({ kind: 'fluid', id: itemId });
      rangePreviewTargetRef.current = `${source === 'transfusion' ? 'transfusion' : 'infusion'}:${itemId}:0`;
      // 空白备用行没有预印液体名：先聚焦名称框，录入后再填剂量
      focusInputRefSoon(
        () => (drugName.trim() ? fluidDoseRef.current : fluidNameRef.current),
        true
      );
    }
  };

  // 把已有横线对应的记录整条回填到录入面板；preview 为拖拽中实时起止分钟（可选）。
  // 点击线段与拖动线段共用，保证失焦后重新点击/拖动都能跳回同一条记录。
  const backfillSegmentToPanel = ({
    source,
    itemId,
    segIndex,
    preview,
    focusStart = true,
  }: {
    source: 'med' | 'infusion' | 'transfusion';
    itemId: string;
    segIndex?: number;
    preview?: { startMin: number; endMin: number };
    focusStart?: boolean;
  }) => {
    onOpenDrawer?.();
    if (source === 'med') {
      const med = (data.timeline?.medications || []).find(
        (m) => m.id === itemId && isIntervalMed(m)
      );
      if (!med) return false;
      const segs = getMedSegments(med);
      const idx = Math.max(0, Math.min(segs.length - 1, segIndex ?? 0));
      const first = segs[0];
      if (!first) return false;
      const preset = drugLibrary.find((d) => d.name === med.name);
      setActiveTab('meds');
      setSelectedContMedId(itemId);
      setSelectedMedDrug(preset ?? null);
      // 持续泵注药回填所选时段的目标剂量：第一时段进记录级草稿，其余进对应额外行
      const clickConfigRule = findInfusionConfigRule(med.name);
      if (clickConfigRule) {
        const clickedDose =
          segs[idx]?.targetDose || med.targetDose || String(clickConfigRule.doseMin);
        setConfigTargetDoseState({ ruleId: clickConfigRule.id, dose: clickedDose });
      }
      setActiveConfigSegIndex(idx);
      setMedForm((prev) => ({
        ...prev,
        name: med.name,
        concentration: med.concentration ?? preset?.defaultConcentration ?? '',
        type: med.type === 'inhalation' ? 'inhalation' : 'continuous',
        route: preset?.defaultRoute ?? prev.route,
        startMin: preview && idx === 0 ? preview.startMin : first.startMin,
        // 运行中时段的 endMin 只是保存占位，回填时留空，界面维持「进行中」
        endMin: preview && idx === 0 ? preview.endMin : first.running ? '' : first.endMin,
        atMin: preview && idx > 0 ? preview.startMin : (segs[idx]?.startMin ?? first.startMin),
        doseText: first.doseText ?? '',
        oxygenConcentration: first.oxygenConcentration ?? '',
      }));
      // 两阶段药点历史线段：让草稿时长等于首量段实际时长，
      // 这样派生出的维持开始时间仍等于历史首量结束时间，不破坏既有记录
      const segRules = findInfusionRateRules(med.name);
      const histLoadingSpan = first.endMin - first.startMin;
      if (
        segRules.some((r) => r.kind === 'loading') &&
        segRules.some((r) => r.kind === 'maintenance') &&
        Number.isInteger(histLoadingSpan) &&
        histLoadingSpan > 0
      ) {
        setTwoPhaseDraft((prev) => ({
          ...prev,
          loading: { ...prev.loading, minutes: String(histLoadingSpan) },
        }));
        setLoadingCommitted(true);
      }
      setFirstSegRunning(first.running === true);
      setFirstSegStartedAt(first.running ? (first.runningStartedAt ?? Date.now()) : null);
      // 整条用药的时段回填到列表：第一时段进主表单，其余进额外行
      setExtraSegRows(
        segs.slice(1).map((s, rowIdx) => ({
          id: `seg-load-${s.startMin}-${s.endMin}-${Math.random().toString(36).slice(2, 6)}`,
          startMin: preview && idx === rowIdx + 1 ? preview.startMin : s.startMin,
          endMin: preview && idx === rowIdx + 1 ? preview.endMin : s.running ? '' : s.endMin,
          doseText: s.doseText ?? '',
          oxygenConcentration: s.oxygenConcentration,
          targetDose: s.targetDose,
          running: s.running === true,
          runningStartedAt: s.running ? (s.runningStartedAt ?? Date.now()) : undefined,
        }))
      );
      setRateSegError('');
      setPendingSegmentTarget({ kind: 'med', id: itemId, segIndex: idx });
      rangePreviewTargetRef.current = `med:${itemId}:${idx}`;
      if (focusStart) {
        if (med.name.trim()) setMedNameSuppressSignal((n) => n + 1);
        focusInputRefSoon(() => medStartRef.current, true);
      }
      return true;
    }
    const fld = (data.timeline?.fluids || []).find((f) => f.id === itemId);
    if (!fld) return false;
    setActiveTab('fluids');
    setSelectedFluidDrug(drugLibrary.find((d) => d.name === fld.name) ?? null);
    setFluidForm((prev) => ({
      ...prev,
      name: fld.name,
      category:
        fld.category === 'transfusion' || fld.category === 'plasma' ? 'transfusion' : 'infusion',
      startMin: preview ? preview.startMin : fld.startMin,
      endMin: preview ? preview.endMin : fld.endMin,
      doseText: ensureDoseUnit(String(fld.doseText ?? '').trim(), undefined, undefined, 'ml'),
    }));
    setFluidRevealSignal((n) => n + 1);
    setPendingSegmentTarget({ kind: 'fluid', id: itemId });
    rangePreviewTargetRef.current = `${source}:${itemId}:0`;
    if (focusStart) focusInputRefSoon(() => fluidStartRef.current, true);
    return true;
  };

  // 点击已有线段：把该记录的数据带进录入面板，聚焦开始时间框
  const handleSegmentClick = (payload: {
    source: 'med' | 'infusion' | 'transfusion';
    itemId: string;
    segIndex?: number;
  }) => {
    backfillSegmentToPanel(payload);
  };

  // 画布拖拽画线/拖动已有横线时，实时把预览起止分钟同步到录入面板；
  // 这样失焦后重新点击或拖动横线也能立即跳回对应输入面板，并实时更新开始/结束时间。
  const handleRangePreview = ({
    source,
    itemId,
    segIndex,
    startMin,
    endMin,
    isCreate,
  }: {
    source: 'med' | 'infusion' | 'transfusion';
    itemId: string;
    segIndex?: number;
    startMin: number;
    endMin: number;
    isCreate: boolean;
  }) => {
    onOpenDrawer?.();
    const focusIfNotActive = (getEl: () => HTMLInputElement | null) => {
      if (document.activeElement === getEl()) return;
      const now = Date.now();
      if (now - rangePreviewFocusAtRef.current < 250) return;
      rangePreviewFocusAtRef.current = now;
      focusInputRefSoon(getEl, false);
    };
    if (source === 'med') {
      const idx = Math.max(0, segIndex ?? 0);
      const targetKey = `med:${itemId}:${idx}`;
      if (!isCreate && rangePreviewTargetRef.current !== targetKey) {
        // 拖动的不是当前面板里的记录：先整条回填，再套用拖拽起止时间
        backfillSegmentToPanel({
          source,
          itemId,
          segIndex: idx,
          preview: { startMin, endMin },
          focusStart: false,
        });
        rangePreviewTargetRef.current = targetKey;
      } else if (isCreate) {
        // 新画线尚未入库，仅实时预览起止时间，松手后由 handleSegmentDrawn 建立目标
        rangePreviewTargetRef.current = null;
        setActiveTab('meds');
        if (idx === 0) {
          setMedForm((prev) => ({ ...prev, startMin, endMin }));
        } else {
          setExtraSegRows((prev) =>
            prev.map((row, i) => (i === idx - 1 ? { ...row, startMin, endMin } : row))
          );
        }
      } else if (idx === 0) {
        setMedForm((prev) => ({ ...prev, startMin, endMin }));
      } else {
        setExtraSegRows((prev) =>
          prev.map((row, i) => (i === idx - 1 ? { ...row, startMin, endMin } : row))
        );
      }
      focusIfNotActive(() => medStartRef.current);
    } else {
      const targetKey = `${source}:${itemId}:0`;
      if (!isCreate && rangePreviewTargetRef.current !== targetKey) {
        backfillSegmentToPanel({
          source,
          itemId,
          preview: { startMin, endMin },
          focusStart: false,
        });
        rangePreviewTargetRef.current = targetKey;
      } else {
        rangePreviewTargetRef.current = isCreate ? null : targetKey;
        setActiveTab('fluids');
        setFluidForm((prev) => ({
          ...prev,
          category: source === 'transfusion' ? 'transfusion' : 'infusion',
          startMin,
          endMin,
        }));
      }
      focusIfNotActive(() => fluidStartRef.current);
    }
  };

  const bmiValue = useMemo(
    () => calculateBmi(data.patient.heightCm, data.patient.weightKg),
    [data.patient.heightCm, data.patient.weightKg]
  );

  const continuousMeds = useMemo(() => {
    const list = Array.isArray(data.timeline?.medications) ? data.timeline.medications : [];
    return list.filter(isIntervalMed);
  }, [data.timeline?.medications]);

  // 氧气吸入单独记录氧流量（L/min）与氧浓度（%），两者都不再沿用「输注速度 / 药物浓度」叫法。
  const isOxygenInfusion = isOxygenInhalation(medForm.name);
  // 单位由给药方式决定：持续泵注恒为 ml/h，氧气吸入恒为 L/min，其余沿用药品剂量/浓度单位。
  const medDoseUnit = resolveDoseUnit(
    medForm.type,
    selectedMedDrug,
    medForm.doseText,
    medForm.concentration,
    medForm.name
  );
  // 时段列表所有行共用当前表单的单位：泵注 ml/h、吸入 %、氧气吸入 L/min
  const rateSegUnit = medDoseUnit;
  // 氧气吸入的数值是氧流量；其余吸入麻醉药是吸入浓度；泵注药才是输注速度。
  // 即使给药方式尚未切换，也按药名优先判定，避免标签与单位不一致。
  const usesInhalationAgent =
    medForm.type === 'inhalation' || isInhalationRouteDrug(medForm.name);
  const rateSegLabel = isOxygenInfusion
    ? '氧流量'
    : usesInhalationAgent
      ? '吸入浓度'
      : '输注速度';
  // 七氟烷的「药物浓度」位改录新鲜气体流量（L/min），直接供液态消耗量计算使用。
  const isFreshGasFlowMed = isSevoflurane(medForm.name);

  // 药名是吸入药（七氟烷 / 氧气吸入等）时，无论从药库点选、手输药名还是点线段回填，
  // 都强制把给药方式同步为「吸入」，避免界面仍显示「持续泵注」。
  useEffect(() => {
    if (isInhalationRouteDrug(medForm.name) && medForm.type !== 'inhalation') {
      // oxlint-disable-next-line react/set-state-in-effect
      setMedForm((prev) => ({ ...prev, type: 'inhalation', route: '吸入' }));
    }
  }, [medForm.name, medForm.type]);
  // 药物浓度同样拆成「可编辑数值 + 只读单位后缀」，单位优先取药库常用候选的统一单位
  // （丙泊酚为 mg/ml），其次当前值与默认浓度；历史 / 配置卡写入的 μg/ml 会换算成 mg/ml 展示。
  const concentrationParts = splitConcentrationText(medForm.concentration);
  const concentrationPreset =
    selectedMedDrug ?? drugLibrary.find((d) => d.name === medForm.name);
  const concentrationOptions = concentrationPreset?.concentrationOptions ?? [];
  const optionUnit = preferredConcentrationUnit(concentrationOptions);
  const medConcentrationUnit =
    optionUnit ||
    concentrationParts.unit ||
    splitConcentrationText(concentrationPreset?.defaultConcentration ?? '').unit;
  const storedConcentrationUgPerMl = parseConcentrationUgPerMl(medForm.concentration);
  const concentrationDisplayValue =
    optionUnit && concentrationParts.unit !== optionUnit && storedConcentrationUgPerMl !== null
      ? formatConcentration(storedConcentrationUgPerMl, optionUnit).replace(optionUnit, '')
      : concentrationParts.value;
  // 有常用候选时，浓度框本身即下拉：统一按候选单位显示完整文本（含单位），
  // 配置卡手改药量算出的非候选浓度也作为一项保留，避免下拉显示空白。
  const concentrationSelectValue =
    optionUnit && storedConcentrationUgPerMl !== null
      ? formatConcentration(storedConcentrationUgPerMl, optionUnit)
      : medForm.concentration.trim();
  const concentrationCandidateOptions = concentrationOptions
    .map((option) => String(option ?? '').trim())
    .filter(Boolean);
  const concentrationSelectOptions =
    concentrationSelectValue &&
    !concentrationCandidateOptions.includes(concentrationSelectValue)
      ? [...concentrationCandidateOptions, concentrationSelectValue]
      : concentrationCandidateOptions;
  // 氧气吸入没有药物浓度，录入面板不显示该字段。
  const hideMedConcentration = isOxygenInhalation(medForm.name);

  // 患者体重统一取自页头患者信息，两行式面板与配置换算卡共用，避免行内体重和患者信息不一致
  const patientWeightText = String(data.patient.weightKg ?? '');
  // 右美托咪定等按体重给药药物：两行式面板按「剂量 × 体重 ÷ 浓度」推算泵速
  const rateCalcRules = useMemo(
    () => findInfusionRateRules(medForm.name || selectedMedDrug?.name),
    [medForm.name, selectedMedDrug?.name]
  );
  const activeRateRule: InfusionRateRule | undefined =
    rateCalcRules.find((r) => r.kind === rateCalc.kind) ?? rateCalcRules[0];
  // 首量 + 术中维持两阶段方案（当前为右美托咪定）：保留独立两行式录入面板
  const isTwoPhaseInfusion =
    rateCalcRules.some((r) => r.kind === 'loading') &&
    rateCalcRules.some((r) => r.kind === 'maintenance');
  const loadingRule = rateCalcRules.find((r) => r.kind === 'loading');
  const maintenanceRule = rateCalcRules.find((r) => r.kind === 'maintenance');

  // 全部持续泵注药共用统一配置换算卡：目标剂量按「当前编辑时段」输入，泵速只重算该时段
  const configRule = useMemo(
    () => findInfusionConfigRule(medForm.name || selectedMedDrug?.name),
    [medForm.name, selectedMedDrug?.name]
  );
  const isConfigContinuous =
    medForm.type === 'continuous' && !!configRule && !isTwoPhaseInfusion;
  const firstTargetDose =
    configRule && configTargetDoseState.ruleId === configRule.id
      ? configTargetDoseState.dose
      : String(configRule?.doseMin ?? '');
  // 删除时段后索引可能越界，钳制到当前行数
  const safeConfigSegIndex = Math.min(activeConfigSegIndex, extraSegRows.length);
  const configTargetDose =
    safeConfigSegIndex === 0
      ? firstTargetDose
      : extraSegRows[safeConfigSegIndex - 1]?.targetDose || firstTargetDose;
  const setConfigTargetDose = (value: string) => {
    if (safeConfigSegIndex === 0) {
      setConfigTargetDoseState({ ruleId: configRule?.id ?? '', dose: value });
      return;
    }
    const id = extraSegRows[safeConfigSegIndex - 1]?.id;
    if (id) {
      setExtraSegRows((prev) =>
        prev.map((r) => (r.id === id ? { ...r, targetDose: value } : r))
      );
    }
  };
  const loadingRateResult = useMemo(
    () =>
      isTwoPhaseInfusion && loadingRule
        ? calculateInfusionRate({
            rule: loadingRule,
            dose: twoPhaseDraft.loading.dose,
            durationMinutes: twoPhaseDraft.loading.minutes,
            weightKg: patientWeightText,
            concentration: medForm.concentration,
          })
        : null,
    [isTwoPhaseInfusion, loadingRule, twoPhaseDraft.loading, medForm.concentration, patientWeightText]
  );
  const maintenanceRateResult = useMemo(
    () =>
      isTwoPhaseInfusion && maintenanceRule
        ? calculateInfusionRate({
            rule: maintenanceRule,
            dose: twoPhaseDraft.maintenance.dose,
            weightKg: patientWeightText,
            concentration: medForm.concentration,
          })
        : null,
    [isTwoPhaseInfusion, maintenanceRule, twoPhaseDraft.maintenance, medForm.concentration, patientWeightText]
  );
  // 换药（ruleId 变化）时不沿用上一次的草稿，直接落在该方案推荐起点
  const ruleMatches = !!activeRateRule && rateCalc.ruleId === activeRateRule.id;
  const rateCalcDose = ruleMatches ? rateCalc.dose : String(activeRateRule?.doseMin ?? 0.5);
  const rateCalcMinutes = ruleMatches
    ? rateCalc.minutes
    : activeRateRule?.durationRange
      ? String(activeRateRule.durationRange.min)
      : '10';
  const rateCalcWeight = rateCalc.weight || patientWeightText;
  const rateCalcResult = useMemo(() => {
    if (!activeRateRule || medForm.type !== 'continuous') return null;
    return calculateInfusionRate({
      rule: activeRateRule,
      dose: rateCalcDose,
      durationMinutes: rateCalcMinutes,
      weightKg: rateCalcWeight,
      concentration: medForm.concentration,
    });
  }, [
    activeRateRule,
    medForm.type,
    medForm.concentration,
    rateCalcDose,
    rateCalcMinutes,
    rateCalcWeight,
  ]);

  // 连续输注药按「剂量 × 体重 ÷ 浓度」自动算泵速并填入第一时段输注速度。
  // 只在计算输入 / 结果变化时写一次：医生手改速率不会触发这里的 signature，因而不会被覆盖。
  // 两阶段面板与统一配置换算卡各有自己的填入链路，此处跳过。
  const autoRateFillRef = useRef('');
  useEffect(() => {
    const rate = rateCalcResult?.rateMlH;
    if (
      medForm.type !== 'continuous' ||
      !activeRateRule ||
      isTwoPhaseInfusion ||
      isConfigContinuous ||
      !rateCalcResult?.ok ||
      rate === undefined
    ) {
      return;
    }
    const signature = [
      activeRateRule.id,
      rateCalcDose,
      rateCalcMinutes,
      rateCalcWeight,
      medForm.concentration,
      rate,
    ].join('|');
    if (autoRateFillRef.current === signature) return;
    autoRateFillRef.current = signature;
    const value = formatRate(rate);
    // oxlint-disable-next-line react/set-state-in-effect
    setMedForm((prev) => ({
      ...prev,
      doseText: ensureDoseUnit(value, '', 'continuous'),
    }));
  }, [
    medForm.type,
    medForm.concentration,
    activeRateRule,
    isTwoPhaseInfusion,
    isConfigContinuous,
    rateCalcResult,
    rateCalcDose,
    rateCalcMinutes,
    rateCalcWeight,
  ]);

  // 首量结束时间确定后，把第一个后续时段（术中维持）的开始时间同步为首量结束时间。
  // 解决「首量还在计时时先加了维持段、维持段只能用『首量开始+时长』占位」的问题：
  // 一旦首量封口，维持段就自动改从首量结束时刻开始，时间轴连续不重叠。
  // 维持段自身正在计时则不动；保持其时长，若原结束不晚于新起点则整体顺延。
  const syncMaintenanceStart = (firstEnd: number) => {
    setExtraSegRows((prev) =>
      prev.map((r, i) => {
        if (i !== 0 || r.running) return r;
        const curStart = parseMinute(r.startMin);
        const curEnd = parseMinute(r.endMin);
        if (curStart === firstEnd) return r;
        const span =
          curStart !== null && curEnd !== null && curEnd > curStart ? curEnd - curStart : 1;
        const endMin = curEnd !== null && curEnd > firstEnd ? curEnd : firstEnd + span;
        return { ...r, startMin: firstEnd, endMin };
      })
    );
  };

  // 两行式面板：首量结束时间 = 开始时间（选药时同步的系统时刻）+ 输注时长。
  // 但结束框只在点首量「确定」时才填入；编辑时长/开始时间时先清空，维持起点则立即跟着重算。
  const calculateAutoLoadingEnd = (startRaw: number | string, minutesRaw: string) => {
    const start = parseMinute(startRaw);
    const minutes = Number(minutesRaw);
    if (start === null || !Number.isInteger(minutes) || minutes <= 0) return null;
    return Math.min(MAX_MINUTES, start + minutes);
  };
  const syncPendingLoadingEnd = (startRaw: number | string, minutesRaw: string) => {
    const end = calculateAutoLoadingEnd(startRaw, minutesRaw);
    setMedForm((prev) => ({ ...prev, endMin: '' }));
    if (end !== null) syncMaintenanceStart(end);
  };

  // 维持开始时间直接派生自「首量开始 + 输注时长」，不依赖 extraSegRows 的同步时机，
  // 避免某些入口（历史回填 / 画线补药名）下出现空白或旧值。
  const maintenanceAutoStartMin = isTwoPhaseInfusion
    ? calculateAutoLoadingEnd(medForm.startMin, twoPhaseDraft.loading.minutes)
    : null;
  // 维持段一旦提交（运行中或已封口），开始时间固定在记录里，不再随首量字段变化漂移
  const maintRow = extraSegRows[0];
  const maintCommitted = maintRow?.running === true || Boolean(maintRow?.doseText);
  const maintenanceStartText = maintCommitted
    ? String(maintRow?.startMin ?? '')
    : maintenanceAutoStartMin !== null
      ? String(maintenanceAutoStartMin)
      : String(maintRow?.startMin ?? '');

  // 运行中点击「结束时间」框：自动填入系统当前时刻（相对记录起点的整数分钟）。
  // 结束须晚于开始，故至少取 start+1，且不超过时间轴上限。
  const fillMaintenanceEndFromClock = () => {
    const start = parseMinute(maintenanceStartText);
    if (start === null) return;
    const now = Math.ceil(elapsedMinuteFromClock(data.timeline.startTime));
    const at = Math.min(MAX_MINUTES, Math.max(start + 1, now));
    setExtraSegRows((prev) =>
      prev.map((r, i) => (i === 0 ? { ...r, endMin: String(at) } : r))
    );
  };

  // 实时计时：开始取点击时系统时刻相对 startTime 的分钟偏移，结束才封口。
  // start=true 只负责开始、false 只负责结束（两个按钮各自独立，避免重复点击误切换）。
  const setSegRunning = (index: number, start: boolean) => {
    const nowMin = elapsedMinuteFromClock(data.timeline.startTime);
    const startMin = Math.min(MAX_MINUTES - 1, Math.floor(nowMin));
    const isRunning =
      index === 0 ? firstSegRunning : extraSegRows[index - 1]?.running === true;
    if (isRunning === start) return; // 按钮状态与当前一致时不做任何改动
    const segStart =
      (index === 0 ? parseMinute(medForm.startMin) : parseMinute(extraSegRows[index - 1]?.startMin)) ??
      0;
    const at = start ? startMin : Math.max(segStart + 1, Math.ceil(nowMin));
    if (index === 0) {
      if (start) {
        setMedForm((prev) => ({ ...prev, startMin, endMin: '' }));
        setFirstSegStartedAt(Date.now());
      } else {
        setMedForm((prev) => ({ ...prev, endMin: at }));
        setFirstSegStartedAt(null);
        // 首量封口：术中维持段起点自动对齐到首量结束时间
        syncMaintenanceStart(at);
      }
      setFirstSegRunning(start);
    } else {
      setExtraSegRows((prev) =>
        prev.map((r, i) =>
          i === index - 1
            ? start
              ? { ...r, startMin, endMin: '', running: true, runningStartedAt: Date.now() }
              : { ...r, endMin: at, running: false, runningStartedAt: undefined }
            : r
        )
      );
    }
    onNotify(
      `第 ${index + 1} 时段已${start ? '开始' : '结束'}于 ${formatOffsetClock(data.timeline.startTime, at)}`
    );
    setRateSegError('');
  };

  // 运行中在「结束 (min)」框手动填结束时间：失焦 / 回车即封口，
  // 并把结束时间写回记录里正在运行的段，让时间轴泳道最右侧倒计时同步定格。
  // 非法值（空 / 非整数 / ≤ 开始）一律忽略、保持进行中并给出轻提示。
  const finishFirstSegManually = (raw: string) => {
    if (!firstSegRunning) return;
    const trimmed = raw.trim();
    if (!trimmed) return; // 未输入（仍显示「进行中」）：保持计时
    const end = parseMinute(trimmed);
    const start = parseMinute(medForm.startMin);
    if (end === null || start === null || end <= start) {
      setMedForm((prev) => ({ ...prev, endMin: '' }));
      onNotify(`结束时间须为大于开始（${start ?? '—'}）的整数分钟，已忽略，仍在计时中`);
      return;
    }
    setMedForm((prev) => ({ ...prev, endMin: end }));
    setFirstSegRunning(false);
    setFirstSegStartedAt(null);
    // 首量封口：面板里的术中维持段起点自动对齐到首量结束时间
    syncMaintenanceStart(end);
    const nameKey = (medForm.name || '').trim().replace(/\s*\(.*?\)\s*$/, '').toLowerCase();
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        medications: prev.timeline.medications.map((m) => {
          if (!isIntervalMed(m)) return m;
          const isTarget =
            m.id === selectedContMedId ||
            (m.name || '').trim().replace(/\s*\(.*?\)\s*$/, '').toLowerCase() === nameKey;
          if (!isTarget || !getMedSegments(m).some((s) => s.running)) return m;
          // 同步封口首量段，并把紧随其后的维持段起点对齐到首量结束时间
          const segs = getMedSegments(m);
          const next = segs.map((s, i) => {
            if (s.running)
              return { ...s, endMin: end, running: undefined, runningStartedAt: undefined };
            if (i > 0 && !s.running && s.startMin !== end) {
              const span = Math.max(1, s.endMin - s.startMin);
              return { ...s, startMin: end, endMin: Math.max(s.endMin, end + span) };
            }
            return s;
          });
          return withSegments(m, next);
        }),
      },
    }));
    onNotify(`第 1 时段已结束于 ${formatOffsetClock(data.timeline.startTime, end)}`);
  };

  // 新增一个时段行：开始 = 最后一段的结束，时长沿用最后一段；可带速率预填。
  // 配置换算卡：新时段继承第一时段目标剂量作为初始值，并转为当前编辑时段。
  const appendSegRow = (doseText = '') => {
    const mainStart = parseMinute(medForm.startMin);
    const mainEnd = parseMinute(medForm.endMin);
    const last = extraSegRows[extraSegRows.length - 1];
    const prevStart = last ? parseMinute(last.startMin) : mainStart;
    const prevEnd = last ? parseMinute(last.endMin) : mainEnd;
    const row = nextRateRange(prevStart ?? mainStart ?? 0, prevEnd ?? mainEnd ?? (prevStart ?? 0) + 10);
    const next = {
      ...row,
      doseText,
      oxygenConcentration: isOxygenInfusion ? medForm.oxygenConcentration : undefined,
      targetDose: isConfigContinuous ? firstTargetDose : undefined,
    };
    setExtraSegRows((prev) => [...prev, next]);
    if (isConfigContinuous) setActiveConfigSegIndex(extraSegRows.length + 1);
    setRateSegError('');
    return next.id;
  };

  // 删除第一时段：有后续时段时把下一段顶上来，否则清空第一时段
  const handleDeleteFirstSeg = () => {
    const [next, ...rest] = extraSegRows;
    setMedForm((prev) =>
      next
        ? {
            ...prev,
            startMin: next.startMin,
            endMin: next.endMin,
            doseText: next.doseText,
            oxygenConcentration: next.oxygenConcentration ?? '',
          }
        : { ...prev, startMin: '', endMin: '', doseText: '', oxygenConcentration: '' }
    );
    setFirstSegRunning(next?.running === true);
    setExtraSegRows(rest);
    // 配置换算卡：下一段顶上后，其目标剂量成为新的第一时段剂量
    if (next && isConfigContinuous) {
      setConfigTargetDoseState({
        ruleId: configRule?.id ?? '',
        dose: next.targetDose || firstTargetDose,
      });
    }
    setActiveConfigSegIndex(0);
    setRateSegError('');
  };

  // 两行式面板的「确定」：只提交本行到记录，另一行继续保持草稿。
  // 首量结束留空表示仍在泵注：写入 running 段供时间轴倒计时，填结束或再次确定即封口。
  const commitTwoPhaseSegment = (kind: 'loading' | 'maintenance') => {
    if (!isTwoPhaseInfusion) return;
    const isLoading = kind === 'loading';
    const name = (medForm.name || '').trim();
    if (!name) {
      onNotify('请填写药品名称', 'error');
      return;
    }
    const calcResult = isLoading ? loadingRateResult : maintenanceRateResult;
    if (!calcResult?.ok || calcResult.rateMlH === undefined) {
      onNotify(calcResult?.reason ?? '请完善剂量、体重与药物浓度', 'error');
      return;
    }
    const startMin = parseMinute(
      isLoading ? medForm.startMin : maintenanceStartText
    );
    if (startMin === null) {
      onNotify(`开始时间须为 0~${MAX_MINUTES} 的整数分钟`, 'error');
      return;
    }
    let endMin: number;
    let running = false;
    if (isLoading) {
      // 首量结束时间不再手填：由系统时刻同步来的开始时间 + 输注时长自动算出
      const autoEnd = calculateAutoLoadingEnd(startMin, twoPhaseDraft.loading.minutes);
      if (autoEnd === null) {
        onNotify('输注时长须为大于 0 的整数分钟', 'error');
        return;
      }
      endMin = autoEnd;
    } else {
      const endRaw = String(extraSegRows[0]?.endMin ?? '').trim();
      if (!endRaw) {
        // 维持只填开始时间：点确定即进入实时泵注，横线自动延长到当前时刻，结束时间待结束再填
        running = true;
        endMin = Math.min(MAX_MINUTES, startMin + 1);
      } else {
        const parsedEnd = parseMinute(endRaw);
        if (parsedEnd === null || parsedEnd <= startMin) {
          onNotify(`结束时间须为大于开始（${startMin}）的整数分钟`, 'error');
          return;
        }
        endMin = parsedEnd;
      }
    }
    const rateText = `${formatRate(calcResult.rateMlH)}${rateSegUnit ? ` ${rateSegUnit}` : ''}`;
    const seg = {
      startMin,
      endMin,
      doseText: rateText,
      running,
      // 首量：锚点仅供倒计时；维持：开始时写锚点让线段按真实秒数延长，封口后清除
      runningStartedAt:
        isLoading
          ? Date.now()
          : running
            ? (extraSegRows[0]?.runningStartedAt ?? Date.now())
            : undefined,
    };

    // 本地草稿同步：首量写入自动结束时间并对齐维持起点；维持行只更新自身速率与时间
    if (isLoading) {
      setMedForm((prev) => ({
        ...prev,
        doseText: rateText,
        endMin: String(endMin),
      }));
      setFirstSegRunning(false);
      setFirstSegStartedAt(seg.runningStartedAt ?? null);
      setLoadingCommitted(true);
      syncMaintenanceStart(endMin);
    } else {
      setExtraSegRows((prev) =>
        prev.map((r, i) =>
          i === 0
            ? {
                ...r,
                doseText: rateText,
                startMin: String(startMin),
                // 开始时结束框留空（保持「点击填入结束时间」），封口后写入分钟
                endMin: running ? '' : String(endMin),
                running,
                runningStartedAt: running ? (seg.runningStartedAt ?? Date.now()) : undefined,
              }
            : r
        )
      );
    }

    // 同一药名的持续泵注合并到同一条记录：首量更新第 1 段、维持更新第 2 段
    const normalizeMedName = (n: string) =>
      (n || '').trim().replace(/\s*\(.*?\)\s*$/, '').toLowerCase();
    const targetId =
      pendingSegmentTarget?.kind === 'med' ? pendingSegmentTarget.id : selectedContMedId;
    // 优先按药名合并：selectedContMedId 初始指向别的药，不能因为 id 命中就把它改名并吞并旧时段
    const existingByName = data.timeline.medications.find(
      (m) => isIntervalMed(m) && normalizeMedName(m.name) === normalizeMedName(name)
    );
    const existingById =
      pendingSegmentTarget?.kind === 'med'
        ? data.timeline.medications.find((m) => m.id === targetId && isIntervalMed(m))
        : undefined;
    const existing = existingByName ?? existingById;
    const recordId = existing?.id ?? `med-${Date.now()}`;
    if (!existing) setSelectedContMedId(recordId);
    onChange((prev) => {
      const list = prev.timeline.medications;
      const idx = list.findIndex((m) => m.id === recordId && isIntervalMed(m));
      const segs = idx >= 0 ? [...getMedSegments(list[idx])] : [];
      if (isLoading) {
        if (segs.length === 0) segs.push(seg);
        else segs[0] = { ...segs[0], ...seg };
        // 首量封口时把紧随其后的维持段起点对齐到首量结束，保持原时长
        if (!running) {
          for (let i = 1; i < segs.length; i += 1) {
            const s = segs[i];
            if (s.running || s.startMin === endMin) continue;
            const span = Math.max(1, s.endMin - s.startMin);
            segs[i] = { ...s, startMin: endMin, endMin: Math.max(s.endMin, endMin + span) };
          }
        }
      } else if (segs.length === 0) {
        segs.push(seg);
      } else if (segs.length === 1) {
        segs.push(seg);
      } else {
        segs[1] = { ...segs[1], ...seg };
      }
      segs.sort((a, b) => a.startMin - b.startMin);
      if (idx >= 0 && isIntervalMed(list[idx])) {
        return {
          ...prev,
          timeline: {
            ...prev.timeline,
            medications: list.map((m, i) =>
              i === idx && isIntervalMed(m)
                ? withSegments(
                    {
                      ...m,
                      name,
                      concentration: (medForm.concentration || '').trim() || m.concentration,
                      doseText: isLoading ? rateText : m.doseText,
                    },
                    segs
                  )
                : m
            ),
          },
        };
      }
      const newItem: ContinuousMedication = {
        id: recordId,
        name,
        concentration: (medForm.concentration || '').trim(),
        doseText: rateText,
        type: 'continuous',
        segments: segs,
        startMin: segs[0].startMin,
        endMin: Math.max(...segs.map((s) => s.endMin)),
      };
      return {
        ...prev,
        timeline: { ...prev.timeline, medications: [...list, newItem] },
      };
    });
    setPendingSegmentTarget(null);
    setMedError('');
    setRateSegError('');
    onNotify(
      running
        ? `维持已开始于 ${startMin} min，泵速 ${formatRate(calcResult.rateMlH)} ml/h；输注结束时点击「结束时间」填入系统时刻，再按确定`
        : `${isLoading ? '首量' : '维持'}已确定：${startMin}–${endMin} min，泵速 ${formatRate(calcResult.rateMlH)} ml/h`
    );
  };

  useEffect(() => {
    if (continuousMeds.length > 0 && !continuousMeds.some((m) => m.id === selectedContMedId)) {
      setSelectedContMedId(continuousMeds[0].id);
    }
  }, [continuousMeds, selectedContMedId]);


  const bolusMedications = useMemo(() => {
    const list = Array.isArray(data.timeline?.medications) ? data.timeline.medications : [];
    const sorted = list
      .filter(isBolusMed)
      .sort((a, b) => (Number(a.atMin) || 0) - (Number(b.atMin) || 0));
    // 同一给药时间(atMin)的多种药物共用一个治疗序号（类似麻醉诱导：一个序号 + 备注逐条记录）
    const acc = sorted.reduce(
      (state, m) => {
        const atMin = Number(m.atMin) || 0;
        if (state.lastMin === null || atMin !== state.lastMin) {
          state.seq += 1;
          state.lastMin = atMin;
        }
        state.out.push({ ...m, seqNo: state.seq });
        return state;
      },
      {
        seq: 0,
        lastMin: null as number | null,
        out: [] as Array<(typeof sorted)[number] & { seqNo: number }>,
      }
    );
    return acc.out;
  }, [data.timeline?.medications]);

  const { ws: curWs, we: curWe } = pageWindow(curPage);

  const updateMeta = (field: keyof Page1Data['meta'], val: string) => {
    onChange((prev) => ({ ...prev, meta: { ...prev.meta, [field]: val } }));
  };

  const updatePatient = <K extends keyof Page1Data['patient']>(
    field: K,
    val: Page1Data['patient'][K]
  ) => {
    onChange((prev) => ({ ...prev, patient: { ...prev.patient, [field]: val } }));
  };
  const updateFooter = (field: keyof Page1Data['footer'], val: string) => {
    onChange((prev) => ({ ...prev, footer: { ...prev.footer, [field]: val } }));
  };

  // 勾选/取消术前特殊情况选项：按当前勾选生成标准文本并写入 specialNotes。
  const togglePreopOption = (key: string) => {
    const next = preopSelectedKeys.includes(key)
      ? preopSelectedKeys.filter((k) => k !== key)
      : [...preopSelectedKeys, key];
    setPreopSelectedKeys(next);
    updatePatient('specialNotes', buildPreopSpecialText(next));
  };

  // 患者信息行 / 页眉信息：回车保存当前项并跳到下一个输入框
  // 顺序：科别 → 病区 → 床号 → 病历号 → 姓名 → 性别 → 年龄 → 身高 → 体重（日期由系统生成、不可修改，不参与跳转）
  const PATIENT_ENTER_FIELDS = [
    'department',
    'ward',
    'bedNo',
    'medicalRecordNo',
    'name',
    'gender',
    'age',
    'heightCm',
    'weightKg',
  ] as const;
  type PatientEnterField = (typeof PATIENT_ENTER_FIELDS)[number];
  const patientFieldRefs = useRef<Partial<Record<PatientEnterField, HTMLInputElement | null>>>({});
  const handlePatientFieldEnter = (
    field: PatientEnterField,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key !== 'Enter') return;
    // 中文输入法组字时的回车是确认候选词，不当作保存跳转
    if (e.nativeEvent.isComposing) return;
    e.preventDefault();
    // 年龄回车归一（45 → 45岁、28d → 28天 等）；其他字段随输入写入记录并自动保存
    if (field === 'age') {
      const normalized = normalizeAgeText(e.currentTarget.value);
      if (normalized !== e.currentTarget.value) updatePatient('age', normalized);
    }
    const next = PATIENT_ENTER_FIELDS[PATIENT_ENTER_FIELDS.indexOf(field) + 1];
    if (!next) {
      e.currentTarget.blur();
      return;
    }
    const el = patientFieldRefs.current[next];
    if (el) {
      el.focus();
      el.select?.();
    }
  };
  // 术前诊断回车：保存并跳到「拟施手术」（中文输入法组字中的回车不触发）
  const plannedSurgeryRef = useRef<HTMLInputElement | null>(null);
  const handlePreopDiagnosisEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const el = plannedSurgeryRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  };

  // 人员姓名录入格：统一 autocomplete 行为，便于一行内排布多个姓名
  const renderStaffInput = (
    field: keyof Page1Data['footer'],
    role: StaffRole,
    inputRef: React.RefObject<HTMLInputElement | null>,
    nextRef: React.RefObject<HTMLInputElement | null> | null,
    excludeNames: string[] = []
  ) => (
    <StaffAutocompleteInput
      value={data.footer[field]}
      onChange={(val) => updateFooter(field, val)}
      role={role}
      staffList={staffLibrary}
      showAllOnFocus
      excludeNames={excludeNames}
      inputRef={inputRef}
      onAfterSelect={nextRef ? () => focusInputSoon(nextRef.current) : undefined}
      className="w-12 shrink-0 border-b border-slate-700 ml-1 px-0.5 text-center bg-transparent focus:outline-none focus:border-teal-600"
    />
  );

  // 空白推注占位（药名与剂量都未填）只在「用药」面板待确认期间保留；
  // 一旦切走标签、改选其它记录或页面里残留了旧占位，就自动从 medications 移除，
  // 避免占着治疗序号、出现在「未统计」里。
  useEffect(() => {
    const keepId =
      activeTab === 'meds' && pendingSegmentTarget?.kind === 'bolus'
        ? pendingSegmentTarget.id
        : null;
    const meds = data.timeline?.medications || [];
    const staleIds = meds
      .filter(
        (m) =>
          isBolusMed(m) &&
          m.id !== keepId &&
          !String(m.name ?? '').trim() &&
          !String(m.doseText ?? '').trim()
      )
      .map((m) => m.id);
    if (staleIds.length === 0) return;
    const stale = new Set(staleIds);
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        medications: (prev.timeline.medications || []).filter((m) => !stale.has(m.id)),
      },
    }));
    setPendingSegmentTarget((prev) =>
      prev && prev.kind === 'bolus' && stale.has(prev.id) ? null : prev
    );
  }, [activeTab, pendingSegmentTarget, data.timeline?.medications, onChange]);

  // 点击时间轴「治疗序号」行：在点击分钟附近找一个尚无推注记录的分钟，
  // 插入一条空白 bolus 占位（按 atMin 分组会立即派生出新的治疗序号），
  // 同时跳到用药面板让用户补录药名与剂量；确认时更新该占位而不是再新增。
  const handleTreatmentSeqClick = (snappedMin: number) => {
    onOpenDrawer?.();
    const usedMins = new Set(
      (data.timeline?.medications || [])
        .filter(isBolusMed)
        .map((m) => Number(m.atMin) || 0)
    );
    let atMin = Math.max(0, Math.min(MAX_MINUTES, Math.round(snappedMin)));
    for (let step = 0; step <= MAX_MINUTES && usedMins.has(atMin); step += 1) {
      const forward = snappedMin + step;
      const backward = snappedMin - step;
      if (forward <= MAX_MINUTES && !usedMins.has(forward)) {
        atMin = forward;
        break;
      }
      if (backward >= 0 && !usedMins.has(backward)) {
        atMin = backward;
        break;
      }
    }
    const newId = `med-seq-${Date.now()}`;
    const placeholder: BolusMedication = {
      id: newId,
      name: '',
      concentration: '',
      type: 'bolus',
      atMin,
      doseText: '',
      route: 'i.v.',
    };
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        medications: [...prev.timeline.medications, placeholder],
      },
    }));
    setActiveTab('meds');
    setPendingSegmentTarget({ kind: 'bolus', id: newId });
    setSelectedMedDrug(null);
    setMedForm((prev) => ({
      ...prev,
      name: '',
      concentration: '',
      type: 'bolus',
      atMin,
      doseText: '',
    }));
    setMedError('');
    setRateSegError('');
    focusInputRefSoon(() => medNameRef.current, true);
  };

  // 点击已存在的治疗序号圈：不新增记录，直接跳到用药面板并定位该时刻的推注记录。
  // 同一时刻可能有多条推注（多条共用同一序号），回填该时刻第一条并选中，
  // 便于查看 / 修改；表内「确认」时通过 pendingSegmentTarget 更新该条而不是重复新增。
  const handleExistingSeqClick = (atMin: number) => {
    onOpenDrawer?.();
    const target = (data.timeline?.medications || [])
      .filter(isBolusMed)
      .find((m) => (Number(m.atMin) || 0) === atMin);
    setActiveTab('meds');
    setSelectedMedDrug(null);
    if (target) {
      const preset = drugLibrary.find((d) => d.name === target.name);
      setSelectedMedDrug(preset ?? null);
      setMedForm((prev) => ({
        ...prev,
        name: target.name,
        concentration: target.concentration ?? preset?.defaultConcentration ?? '',
        type: 'bolus',
        atMin,
        doseText: target.doseText ?? '',
        route: target.route ?? prev.route,
      }));
      setPendingSegmentTarget({ kind: 'bolus', id: target.id });
      focusInputRefSoon(() => medDoseRef.current, true);
    } else {
      // 兜底：理论上序号由推注记录派生，此处仅防数据异常
      setMedForm((prev) => ({ ...prev, type: 'bolus', atMin }));
      setPendingSegmentTarget(null);
      focusInputRefSoon(() => medNameRef.current, true);
    }
    setMedError('');
    setRateSegError('');
  };

  // 拖拽治疗序号圈：把 fromMin 时刻的全部推注记录整体移到 toMin。
  // 序号按 atMin 分组派生，整体搬迁后新落点即成为该序号的新时刻；若目标时刻已有序号则自然合并。
  const handleMoveTreatmentSeq = (fromMin: number, toMin: number) => {
    if (fromMin === toMin) return;
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        medications: (prev.timeline.medications || []).map((m) =>
          isBolusMed(m) && (Number(m.atMin) || 0) === fromMin
            ? { ...m, atMin: toMin }
            : m
        ),
      },
    }));
  };

  // 写入去重 + 清洗：未标记的中间 5/10min 点旧值清空；手动填写（manualInterval）与有效记录点保留。
  const withDedupe = (list: VitalPoint[]) => normalizeIntervalVitals(dedupeVitals(list));

  // 给单条体征点补上当前分钟应展示/回填的 15min 组数值：
  // 有效记录点沿用最近一次记录，中间 5/10min 点（以及首次记录之前）清空为空。
  const decorateVitalPoint = (
    point: VitalPoint,
    sourceVitals: VitalPoint[] = data.timeline.vitals
  ): VitalPoint => ({
    ...point,
    ...resolveIntervalVitalsAt(
      sourceVitals,
      point.min,
      firstVitalIntervalMinute(sourceVitals),
      extMin
    ),
  });

  // 某分钟 15min 组应回填进表单的七项草稿值（有效记录点沿用/显示数值，其余留空）。
  const intervalFormValues = (
    minute: number,
    sourceVitals: VitalPoint[] = data.timeline.vitals
  ): Partial<VitalFormState> => {
    const vals = resolveIntervalVitalsAt(
      sourceVitals,
      minute,
      firstVitalIntervalMinute(sourceVitals),
      extMin
    );
    const out: Partial<VitalFormState> = {};
    VITAL_INTERVAL_KEYS.forEach((k) => {
      out[k] = vals[k] === null ? '' : String(vals[k]);
    });
    return out;
  };

  // 15min 组（SPO2/ETCO2/BIS/潮气量/气道压/PEEP/体温）在中间 5/10min 点默认显示空白，
  // 不再只读：鼠标点击仍可手动填写并保存；这七项不参与回车顺序，回车直接按「添加」保存。
  const intervalInputClass =
    'mt-1 w-full rounded-lg border border-slate-300 px-1.5 py-1.5 focus:outline-none focus:border-teal-600';
  // 15min 组六项压成一排：标签允许折行、固定高度贴底对齐，保证六列输入框顶边齐平。
  const intervalLabelClass =
    'flex h-7 items-end text-[10px] leading-tight text-slate-600';

  // 某分钟是否已有自主呼吸事件：体征面板的「呼吸」输入框与该事件双向同步。
  const spontaneousEventAt = (min: number) =>
    (data.timeline.events || []).find(
      (ev) => Number(ev.min) === min && ev.type === 'spontaneous_breathing'
    );
  const respRateAt = (min: number): number | string => spontaneousEventAt(min)?.respRate ?? '';
  const listHasVitalData = (v?: VitalPoint) =>
    !!v &&
    [
      v.sbp, v.dbp, v.map, v.hr, v.spo2, v.etco2, v.bis,
      v.tidalVolume, v.airwayPressure, v.peep, v.temp,
    ].some((x) => x !== null && x !== undefined);

  // 按时间点把画布已存数据（含自动补记点）回填到体征录入表单，与「已描记时间点」点击同一口径。
  const buildVitalFormAt = (
    min: number,
    sourceVitals: VitalPoint[] = data.timeline.vitals
  ): VitalFormState => {
    const existing = dedupeVitals(sourceVitals).find((v) => v.min === min);
    const vent = (data.timeline.ventilations || []).find((it) =>
      ventCoversVitalMin(it, min)
    );
    return withFirstRecordDefaults(
      {
        ...(existing
          ? vitalToForm(decorateVitalPoint(existing, sourceVitals))
          : blankVitalFormAt(min, Boolean(vent))),
        respRate: respRateAt(min),
        mechanicalVent: Boolean(vent) || Boolean(existing?.mechanicalVent),
      },
      min,
      sourceVitals
    );
  };

  // 把单个字段写入指定分钟的采样点；不存在则新建。按 min 合并，
  // 不改写同刻其他体征，保证点击「收缩压」只多一个 v 标记。
  // 三项体征与机械通气完全解耦：新建采样点的 mechanicalVent 一律 false，
  // 绝不继承面板勾选状态，避免落个体征就带出机械通气标记。
  const writeVitalField = (
    rawMin: number,
    field: keyof VitalFormState,
    value: number | null
  ) => {
    // 数据层兜底：任何写入都吸附到 5min 网格线，不允许生成空格中间的采样点。
    const min = snapVitalMinute(rawMin);
    onChange((prev) => {
      const current =
        prev.timeline.vitals.find((v) => v.min === min) ?? emptyVitalPoint(min, false);
      let entry = mergeVitalField(current, field, value);
      // 补上心率后立刻按新心率重算该 MAP 反推点的 SBP/DBP，画布符号随之移动。
      if (field === 'hr') {
        const recalced = applyHrToMapDerivedPoint(prev.timeline.vitals, min, value);
        if (recalced) entry = recalced;
      }
      // 15min 组在中间 5/10min 点被手动输入：打上 manualInterval 标记，刷新后保留该值。
      if (
        (VITAL_INTERVAL_KEYS as readonly string[]).includes(field) &&
        prev.timeline.vitals.length > 0
      ) {
        const anchor = firstVitalIntervalMinute(prev.timeline.vitals);
        if (anchor !== null && !isVitalIntervalDue(min, anchor)) {
          entry = { ...entry, manualInterval: true };
        }
      }
      return {
        ...prev,
        timeline: {
          ...prev.timeline,
          vitals: withDedupe(
            [...prev.timeline.vitals.filter((v) => v.min !== min), entry].sort((a, b) => a.min - b.min)
          ),
        },
      };
    });
  };

  // 校验单个数值字段（范围与提交校验同源），空值允许用于清除该标记。
  const isVitalFieldValueValid = (field: keyof VitalFormState, value: number | null, form: VitalFormState) => {
    if (value === null) return true;
    // 平均压是独立录入值：校验时按 MAP 反推模式处理，避免 validateVitalForm 用空的
    // 收缩/舒张压把它派生为 null 而误报「至少填写一项」，导致输入 MAP 永远不通过。
    const probe = {
      ...blankVitalFormAt(0, form.mechanicalVent),
      [field]: value,
      ...(field === 'map' ? { bpFromMap: true } : {}),
    };
    return validateVitalForm(probe).errors.length === 0;
  };

  const liveSyncVitalField = (field: keyof VitalFormState, form: VitalFormState) => {
    const min = parseMinute(form.min);
    if (min === null || vitalSyncMinRef.current !== min) return;
    if (field === 'respRate') {
      // 呼吸与体征分开存储：只同步已有自主呼吸事件的次数（画布高度实时重绘），
      // 没有事件时等提交体征表单再创建。
      const minVal = parseMinute(form.min);
      const rawRate = parseOptionalNumber(form.respRate);
      if (minVal === null || rawRate === null || Number.isNaN(rawRate)) return;
      if (rawRate < RESP_RATE_MIN || rawRate > RESP_RATE_MAX) return;
      const rate = Math.round(rawRate);
      onChange((prev) => {
        const target = (prev.timeline.events || []).find(
          (ev) => Number(ev.min) === minVal && ev.type === 'spontaneous_breathing'
        );
        if (!target || target.respRate === rate) return prev;
        return {
          ...prev,
          timeline: {
            ...prev.timeline,
            events: prev.timeline.events.map((ev) =>
              ev.id === target.id ? { ...ev, respRate: rate, autofilled: false } : ev
            ),
          },
        };
      });
      return;
    }
    if (field === 'mechanicalVent') {
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          vitals: prev.timeline.vitals.map((v) =>
            v.min === min ? { ...v, mechanicalVent: form.mechanicalVent } : v
          ),
        },
      }));
      return;
    }
    const num = parseOptionalNumber(form[field]);
    if (Number.isNaN(num) || !isVitalFieldValueValid(field, num, form)) return;
    writeVitalField(min, field, num);
  };

  // 记录时间固定为 5 的倍数：切换记录时间时，15min 组按新分钟重算——有效记录点回填沿用值，
  // 中间 5/10min 点清空留空；尚未首次记录（anchor=null）时保留草稿，允许在任何分钟建立首次记录。
  const applyVitalMinInput = (form: VitalFormState, minText: string): VitalFormState => {
    let next = { ...form, min: minText };
    const parsed = parseMinute(minText);
    const anchor = firstVitalIntervalMinute(data.timeline.vitals);
    if (parsed !== null && anchor !== null) {
      const snapped = snapVitalMinute(parsed);
      const existing = dedupeVitals(data.timeline.vitals).find((v) => v.min === snapped);
      if (existing || spontaneousEventAt(snapped)) {
        // 该时间点画布上已有数据（含自动补记）：整条回填到面板，保证与画布一致
        return { ...buildVitalFormAt(snapped), min: minText };
      }
      const vals = resolveIntervalVitalsAt(data.timeline.vitals, snapped, anchor, extMin);
      VITAL_INTERVAL_KEYS.forEach((k) => {
        const val = vals[k];
        next = { ...next, [k]: val === null ? '' : String(val) };
      });
    }
    return next;
  };

  // 面板数值改动：只更新表单草稿；若已锚定到某个采样点，则同步写回画布对应项。
  // 平均压不单独录入，由 `mergeVitalField` 写入收缩/舒张压时按公式自动派生。
  const updateVitalField = <K extends keyof VitalFormState>(field: K, value: VitalFormState[K]) => {
    let next = { ...vitalForm, [field]: value } as VitalFormState;
    // 手动改收缩压/舒张压后切回「血压录入」模式：平均压按公式实时派生、只读。
    if (field === 'sbp' || field === 'dbp') {
      const sbp = parseOptionalNumber(next.sbp);
      const dbp = parseOptionalNumber(next.dbp);
      const auto = derivedMap(Number.isNaN(sbp) ? null : sbp, Number.isNaN(dbp) ? null : dbp);
      next = { ...next, bpFromMap: false, map: auto === null ? '' : String(auto) };
    }
    // 心率补录后同步表单里的推算结果，保证面板与画布显示一致。
    if (field === 'hr' && next.bpFromMap === true && next.map !== '') {
      const min = parseMinute(next.min);
      const hr = parseOptionalNumber(value);
      if (min !== null && (hr === null || isVitalFieldValueValid('hr', hr, next))) {
        const recalced = applyHrToMapDerivedPoint(data.timeline.vitals, min, hr);
        if (recalced) {
          next = {
            ...next,
            sbp: String(recalced.sbp),
            dbp: String(recalced.dbp),
            map: String(recalced.map),
          };
        }
      }
    }
    if (field === 'min') {
      const raw = String(value);
      const parsed = parseMinute(raw);
      const snapped = parsed === null ? null : snapVitalMinute(parsed);
      const hasCanvasPoint =
        snapped !== null &&
        (dedupeVitals(data.timeline.vitals).some((v) => v.min === snapped) ||
          Boolean(spontaneousEventAt(snapped)));
      // 切到画布已有数据的时间点时锚定该分钟，后续在面板改动会实时写回画布
      vitalSyncMinRef.current = hasCanvasPoint ? snapped : null;
      setVitalForm(applyVitalMinInput(vitalForm, raw));
      return;
    }
    setVitalForm(next);
    liveSyncVitalField(field, next);
  };

  const VITAL_FORM_SYNC_KEYS = [
    'sbp', 'dbp', 'map', 'hr', 'spo2', 'etco2', 'bis',
    'tidalVolume', 'airwayPressure', 'peep', 'temp',
    'respRate', 'mechanicalVent', 'bpFromMap',
  ] as const;

  // 画布自动补记（含手工修正后重算、15min 组展示沿用、自主呼吸事件、机械通气频率）
  // 更新了当前锚定分钟的数值时，实时刷新录入面板表单。
  // 口径与 buildVitalFormAt 完全一致，不再要求该分钟必须是 autofilled 点：
  // 手工体征点上的自动 ETCO2/SPO2、独立变化的自主呼吸事件，以及展示层沿用值都能同步。
  // buildVitalFormAt / VITAL_FORM_SYNC_KEYS 为组件内每次重建的引用，
  // 不加入依赖；下方依赖数组覆盖其读取的全部数据源，保证刷新触发完整。
  // oxlint-disable react-hooks/exhaustive-deps
  const syncedAutoPointKey = useMemo(() => {
    const min = parseMinute(vitalForm.min);
    if (min === null) return '';
    const snapshot = buildVitalFormAt(min);
    // 显式纳入自主呼吸、通气频率与拔管时刻，确保这些独立数据源变化时也能触发面板同步
    const resp =
      (data.timeline.events || []).find(
        (ev) => Number(ev.min) === min && ev.type === 'spontaneous_breathing'
      )?.respRate ?? '';
    const ventFreq =
      (data.timeline.ventilations || []).find((it) => ventCoversVitalMin(it, min))
        ?.frequency ?? '';
    return [
      ...VITAL_FORM_SYNC_KEYS.map((k) => String(snapshot[k])),
      resp,
      ventFreq,
      extMin,
    ].join('|');
  }, [
    data.timeline.vitals,
    data.timeline.events,
    data.timeline.ventilations,
    vitalForm.min,
    extMin,
  ]);
  // oxlint-enable react-hooks/exhaustive-deps

  useEffect(() => {
    const min = parseMinute(vitalForm.min);
    if (!syncedAutoPointKey || min === null || vitalSyncMinRef.current !== min) return;
    // oxlint-disable-next-line react/set-state-in-effect
    setVitalForm((prev) => {
      const next = buildVitalFormAt(min);
      if (VITAL_FORM_SYNC_KEYS.every((k) => prev[k] === next[k])) return prev;
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncedAutoPointKey]);

  // 自动补记产生新时间点、且录入面板仍是初始默认草稿（用户尚未录入）时，
  // 自动定位到最新补记点并回填数值，避免面板停留在 0min 默认草稿。
  const autoVitalMaxMin = useMemo(() => {
    const mins = (data.timeline.vitals || [])
      .filter((v) => v.autofilled === true)
      .map((v) => v.min);
    return mins.length ? Math.max(...mins) : null;
  }, [data.timeline.vitals]);

  useEffect(() => {
    if (autoVitalMaxMin === null || vitalSyncMinRef.current !== null) return;
    if (!isInitialVitalFormDraft(vitalForm)) return;
    // oxlint-disable-next-line react/set-state-in-effect
    setVitalForm(buildVitalFormAt(autoVitalMaxMin));
    vitalSyncMinRef.current = autoVitalMaxMin;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoVitalMaxMin]);

  // 平均动脉压输入框：与画布落 MAP 同一口径，以首次三项齐全的基线反推收缩压/舒张压。
  // 心率取该分钟录入值，缺失时回退前一次心率、基线心率。
  // 录入中的空值/越界中间态（如逐位输入 100 时的「1」）只保留草稿、不切回血压模式、
  // 也不写画布；只在数值有效时才反推并同步，避免输入框一次只能输入一位。
  const updateMapField = (raw: string) => {
    const next = { ...vitalForm, map: raw } as VitalFormState;
    const rawMin = parseMinute(next.min);
    const mapValue = parseOptionalNumber(raw);
    if (raw.trim() === '') {
      // 清空平均压：切回血压模式并按现有收缩/舒张压重算只读值。
      const sbpNum = parseOptionalNumber(next.sbp);
      const dbpNum = parseOptionalNumber(next.dbp);
      const auto = derivedMap(Number.isNaN(sbpNum) ? null : sbpNum, Number.isNaN(dbpNum) ? null : dbpNum);
      setVitalForm({ ...next, bpFromMap: false, map: auto === null ? '' : String(auto) });
      setVitalErrors([]);
      if (rawMin !== null && vitalSyncMinRef.current === rawMin) {
        writeVitalField(rawMin, 'sbp', Number.isNaN(sbpNum) ? null : sbpNum);
      }
      return;
    }
    if (
      mapValue === null ||
      Number.isNaN(mapValue) ||
      !isVitalFieldValueValid('map', mapValue, next)
    ) {
      // 逐位输入中的临时越界值（如「100」的第一位「1」）：保留草稿、维持 MAP 模式，
      // 不写画布，等数值完整后再反推，保证可连续输入。
      setVitalForm(next);
      setVitalErrors([]);
      return;
    }
    if (rawMin === null) {
      setVitalForm(next);
      return;
    }
    const baseline = findBpBaseline(data.timeline.vitals);
    if (!baseline) {
      setVitalForm(next);
      onNotify('请先录入一条同时含收缩压、舒张压、心率的基线体征，再输入平均动脉压', 'error');
      return;
    }
    const existing =
      data.timeline.vitals.find((v) => v.min === rawMin) ?? emptyVitalPoint(rawMin, false);
    const hrAtMin = parseOptionalNumber(next.hr);
    const previousHr = findPreviousHr(data.timeline.vitals, rawMin);
    const hrForCalc =
      hrAtMin !== null && !Number.isNaN(hrAtMin) ? hrAtMin : previousHr ?? baseline.hr;
    const built = buildMapDerivedPoint(existing, mapValue, baseline, hrForCalc);
    if (!built) return;
    setVitalForm({
      ...next,
      sbp: String(built.point.sbp),
      dbp: String(built.point.dbp),
      map: String(built.point.map),
      bpFromMap: true,
    });
    setVitalErrors([]);
    if (vitalSyncMinRef.current === rawMin) {
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          vitals: withDedupe(
            [
              ...prev.timeline.vitals.filter((v) => v.min !== rawMin),
              built.point,
            ].sort((a, b) => a.min - b.min)
          ),
        },
      }));
    }
  };

  // 点只读的平均压框：切到「平均压录入」模式，以当前派生值为起点按基线反推收缩压/舒张压。
  const enterMapMode = () => {
    if (vitalForm.bpFromMap) return;
    const raw = vitalForm.map;
    const min = parseMinute(vitalForm.min);
    const mapValue = parseOptionalNumber(raw);
    if (mapValue === null || Number.isNaN(mapValue) || min === null) return;
    const baseline = findBpBaseline(data.timeline.vitals);
    if (!baseline) {
      onNotify('请先录入一条同时含收缩压、舒张压、心率的基线体征', 'error');
      return;
    }
    const existing =
      data.timeline.vitals.find((v) => v.min === min) ?? emptyVitalPoint(min, false);
    const hrAtMin = parseOptionalNumber(vitalForm.hr);
    const previousHr = findPreviousHr(data.timeline.vitals, min);
    const hrForCalc =
      hrAtMin !== null && !Number.isNaN(hrAtMin) ? hrAtMin : previousHr ?? baseline.hr;
    const built = buildMapDerivedPoint(existing, mapValue, baseline, hrForCalc);
    if (!built) return;
    setVitalForm({
      ...vitalForm,
      sbp: String(built.point.sbp),
      dbp: String(built.point.dbp),
      map: String(built.point.map),
      bpFromMap: true,
    });
    setVitalErrors([]);
    if (vitalSyncMinRef.current === min) {
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          vitals: withDedupe(
            [...prev.timeline.vitals.filter((v) => v.min !== min), built.point].sort(
              (a, b) => a.min - b.min
            )
          ),
        },
      }));
    }
  };

  // 点只读的收缩压/舒张压框：切回「血压录入」模式，平均压按公式实时派生、转为只读。
  const enterBpMode = () => {
    if (!vitalForm.bpFromMap) return;
    const sbp = parseOptionalNumber(vitalForm.sbp);
    const dbp = parseOptionalNumber(vitalForm.dbp);
    const auto = derivedMap(Number.isNaN(sbp) ? null : sbp, Number.isNaN(dbp) ? null : dbp);
    setVitalForm({
      ...vitalForm,
      bpFromMap: false,
      map: auto === null ? '' : String(auto),
    });
    setVitalErrors([]);
    const min = parseMinute(vitalForm.min);
    if (min !== null && vitalSyncMinRef.current === min) {
      writeVitalField(min, 'sbp', Number.isNaN(sbp) ? null : sbp);
    }
  };

  // 画布图例选中标记后在曲线区点击落点：min 由 x 反推、数值由 y 反推。
  // 与 writeVitalField 共用同一合并口径写入 timeline.vitals，并把合并后的整条记录回填面板，
  // 保证画布符号/折线与录入面板（含派生平均压、同刻其他体征、15min 沿用值）始终一致。
  const handlePlaceVitalMarker = ({
    kind,
    min,
    value,
  }: {
    kind: VitalMarkerKey;
    min: number;
    value: number;
  }) => {
    const snappedMin = snapVitalMinute(min);
    if (kind === 'map') {
      // 平均动脉压画笔：以首次录入的 SBP/DBP/HR 为基线，反推并标记收缩压/舒张压。
      const baseline = findBpBaseline(data.timeline.vitals);
      if (!baseline) {
        onNotify('请先录入一条同时含收缩压、舒张压、心率的基线体征，再落平均动脉压', 'error');
        return;
      }
      const existing =
        data.timeline.vitals.find((v) => v.min === snappedMin) ??
        emptyVitalPoint(snappedMin, false);
      const hrAtMin = parseOptionalNumber(existing.hr);
      const previousHr = findPreviousHr(data.timeline.vitals, snappedMin);
      const hrForCalc =
        hrAtMin !== null && !Number.isNaN(hrAtMin) ? hrAtMin : previousHr ?? baseline.hr;
      const built = buildMapDerivedPoint(existing, value, baseline, hrForCalc);
      if (!built) return;
      const hrSource =
        hrAtMin !== null && !Number.isNaN(hrAtMin)
          ? `该分钟心率 ${hrAtMin}`
          : previousHr !== null
            ? `前一次心率 ${previousHr}`
            : `基线心率 ${baseline.hr}`;
      onChange((prev) => {
        const current =
          prev.timeline.vitals.find((v) => v.min === snappedMin) ??
          emptyVitalPoint(snappedMin, false);
        const point: VitalPoint = {
          ...current,
          sbp: built.point.sbp,
          dbp: built.point.dbp,
          map: built.point.map,
          bpFromMap: true,
          autofilled: false,
        };
        return {
          ...prev,
          timeline: {
            ...prev.timeline,
            vitals: withDedupe(
              [...prev.timeline.vitals.filter((v) => v.min !== snappedMin), point].sort(
                (a, b) => a.min - b.min
              )
            ),
          },
        };
      });
      const plannedVitals = withDedupe(
        [...data.timeline.vitals.filter((v) => v.min !== snappedMin), built.point].sort(
          (a, b) => a.min - b.min
        )
      );
      setVitalForm(
        withFirstRecordDefaults(
          {
            ...vitalToForm(decorateVitalPoint(built.point, plannedVitals)),
            respRate: respRateAt(snappedMin),
          },
          snappedMin,
          data.timeline.vitals
        )
      );
      setVitalErrors([]);
      vitalSyncMinRef.current = snappedMin;
      setActiveTab('vitals');
      onOpenDrawer?.();
      onNotify(
        `已按 MAP ${built.point.map} 推算并标记 SBP ${built.estimate.sbp} / DBP ${built.estimate.dbp}（${built.estimate.note}，${hrSource}）`
      );
      return;
    }
    // 按 writeVitalField 同一口径合并：只改落点这一项，保留同刻其他体征；
    // 平均压由收缩/舒张压自动派生，给 MAP 反推点补录心率时同步重算 SBP/DBP。
    const buildPlacedEntry = (vitals: VitalPoint[]): VitalPoint => {
      const current =
        vitals.find((v) => v.min === snappedMin) ?? emptyVitalPoint(snappedMin, false);
      let entry = mergeVitalField(current, kind, value);
      if (kind === 'hr') {
        const recalced = applyHrToMapDerivedPoint(vitals, snappedMin, value);
        if (recalced) entry = recalced;
      }
      if ((VITAL_INTERVAL_KEYS as readonly string[]).includes(kind) && vitals.length > 0) {
        const anchor = firstVitalIntervalMinute(vitals);
        if (anchor !== null && !isVitalIntervalDue(snappedMin, anchor)) {
          entry = { ...entry, manualInterval: true };
        }
      }
      return entry;
    };
    const plannedEntry = buildPlacedEntry(data.timeline.vitals);
    const plannedVitals = withDedupe(
      [...data.timeline.vitals.filter((v) => v.min !== snappedMin), plannedEntry].sort(
        (a, b) => a.min - b.min
      )
    );
    onChange((prev) => {
      const entry = buildPlacedEntry(prev.timeline.vitals);
      return {
        ...prev,
        timeline: {
          ...prev.timeline,
          vitals: withDedupe(
            [...prev.timeline.vitals.filter((v) => v.min !== snappedMin), entry].sort(
              (a, b) => a.min - b.min
            )
          ),
        },
      };
    });
    setVitalForm(
      withFirstRecordDefaults(
        {
          ...vitalToForm(decorateVitalPoint(plannedEntry, plannedVitals)),
          respRate: respRateAt(snappedMin),
        },
        snappedMin,
        data.timeline.vitals
      )
    );
    setVitalErrors([]);
    vitalSyncMinRef.current = snappedMin;
    setActiveTab('vitals');
    onOpenDrawer?.();
    if (kind === 'hr' && data.timeline.vitals.find((v) => v.min === snappedMin)?.bpFromMap) {
      onNotify(`已按心率 ${value} 重新推算 SBP ${plannedEntry.sbp} / DBP ${plannedEntry.dbp}`);
    }
  };

  // 画布机械通气落点后回填体征面板：记录时间定位到通气覆盖分钟（区间取内部采样锚点），
  // 保留该分钟已有体征，切到体征面板并展开抽屉；呼吸框由通气标记只读显示通气频率 f。
  const syncVitalFormToVent = (vent: VentilationInterval) => {
    const min = ventilationAnchorMinute(vent);
    const existingVital = data.timeline.vitals.find((v) => v.min === min);
    setVitalForm(
      withFirstRecordDefaults(
        {
          ...(existingVital
            ? vitalToForm(decorateVitalPoint(existingVital, data.timeline.vitals))
            : blankVitalFormAt(min, false)),
          respRate: respRateAt(min),
        },
        min,
        data.timeline.vitals
      )
    );
    setVitalErrors([]);
    vitalSyncMinRef.current = min;
    setActiveTab('vitals');
    onOpenDrawer?.();
  };

  // 画布图例选中事件标记后点击：按 x 吸附分钟，自主呼吸按 y 反推呼吸次数，写入 timeline.events；
  // 机械通气写入独立通气区间。两者都把落点回填体征面板，保证画布图标与录入面板同步。
  const handlePlaceEventMarker = ({
    key,
    min,
    respRate,
    value,
  }: {
    key: EventLegendKey;
    min: number;
    respRate?: number;
    value?: number;
  }): boolean => {
    if (key === 'vent') {
      // 机械通气独立于生命体征采样点：只写通气区间与频率 f，并同步回填体征面板
      // （记录时间定位到该分钟，呼吸框显示 f 且只读）。同分钟的自主呼吸由通气图标替代。
      const frequency = Math.max(
        RESP_RATE_MIN,
        Math.min(RESP_RATE_MAX, Math.round(value ?? 12))
      );
      const id = `vent-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const vent: VentilationInterval = { id, startMin: min, endMin: min, frequency };
      onChange((prev) => {
        const list = (prev.timeline.ventilations || []).filter(
          (v) => !(v.startMin <= min && v.endMin >= min)
        );
        return {
          ...prev,
          timeline: {
            ...prev.timeline,
            ventilations: [...list, vent].sort((a, b) => a.startMin - b.startMin),
            events: (prev.timeline.events || []).filter(
              (ev) =>
                !(ev.type === 'spontaneous_breathing' && Number(ev.min) === min)
            ),
          },
        };
      });
      syncVitalFormToVent(vent);
      onNotify?.(`已记录机械通气 f=${frequency} 次/分（${min} min）`);
      return true;
    }
    const type = key;
    if (
      type === 'spontaneous_breathing' &&
      (data.timeline.ventilations || []).some((v) => ventCoversVitalMin(v, min))
    ) {
      onNotify?.(`${min} min 处于机械通气时段，同一时刻只能保留一个呼吸标记`, 'error');
      return false;
    }
    const orderError = validateEventPlacement(data.timeline.events, { min, type });
    if (orderError) {
      onNotify(orderError, 'error');
      return false;
    }
    const id = `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const rateValue = respRate ?? 16;
    onChange((prev) => {
      if (validateEventPlacement(prev.timeline.events, { min, type })) return prev;
      const old = prev.timeline.events.find(
        (ev) => Number(ev.min) === min && ev.type === type
      );
      if (old) {
        // 同刻同类型已存在：只更新自主呼吸的高度（呼吸次数），不重复添加。
        if (type === 'spontaneous_breathing' && old.respRate !== rateValue) {
          return {
            ...prev,
            timeline: {
              ...prev.timeline,
              events: prev.timeline.events.map((ev) =>
                ev.id === old.id ? { ...ev, respRate: rateValue, autofilled: false } : ev
              ),
            },
          };
        }
        return prev;
      }
      return {
        ...prev,
        timeline: {
          ...prev.timeline,
          events: [
            ...prev.timeline.events,
            {
              id,
              min,
              type,
              note: '',
              ...(type === 'spontaneous_breathing' ? { respRate: rateValue } : {}),
            },
          ].sort((a, b) => a.min - b.min),
        },
      };
    });
    setEventForm({ type, min, note: '', respRate: rateValue });
    if (type === 'spontaneous_breathing') {
      // 自主呼吸的「呼吸」次数输入在体征面板脉搏之后：落点后切到体征面板并回填次数，
      // 修改输入框即可实时改画布高度（与体征数值一起提交）。
      const existingVital = data.timeline.vitals.find((v) => v.min === min);
      setVitalForm(
        withFirstRecordDefaults(
          {
            ...(existingVital
              ? vitalToForm(decorateVitalPoint(existingVital))
              : { ...blankVitalFormAt(min, false), ...intervalFormValues(min) }),
            respRate: rateValue,
          },
          min,
          data.timeline.vitals
        )
      );
      setVitalErrors([]);
      // 始终锚定该分钟：即使该刻还没有血压/脉搏点，之后在面板改「呼吸」也能实时同步画布高度。
      vitalSyncMinRef.current = min;
      setPendingEventId(null);
      setActiveTab('vitals');
      onOpenDrawer?.();
      return true;
    }
    setPendingEventId(null);
    setActiveTab('events');
    onOpenDrawer?.();
    return true;
  };

  // 机械通气拖拽画线：记录独立通气区间（起止分钟 + 通气频率 f），并同步回填体征面板。
  const handlePlaceVentRange = ({
    startMin,
    endMin,
    frequency,
  }: {
    startMin: number;
    endMin: number;
    frequency: number;
  }): boolean => {
    const from = Math.max(0, Math.min(MAX_MINUTES, Math.min(startMin, endMin)));
    const to = Math.max(0, Math.min(MAX_MINUTES, Math.max(startMin, endMin)));
    const f = Math.max(RESP_RATE_MIN, Math.min(RESP_RATE_MAX, Math.round(frequency)));
    // 一个时间轴只能有一种呼吸：自主呼吸与机械通气区间严格闭区间互斥（含起止分钟）。
    if (
      (data.timeline.events || []).some(
        (ev) =>
          ev.type === 'spontaneous_breathing' &&
          ev.autofilled !== true &&
          Number(ev.min) >= from &&
          Number(ev.min) <= to
      )
    ) {
      onNotify?.('该时间段已有自主呼吸标记，区间不能重叠', 'error');
      return false;
    }
    const id = `vent-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const vent: VentilationInterval = { id, startMin: from, endMin: to, frequency: f };
    onChange((prev) => {
      const list = (prev.timeline.ventilations || []).filter(
        (v) => v.endMin < from || v.startMin > to
      );
      return {
        ...prev,
        timeline: {
          ...prev.timeline,
          ventilations: [...list, vent].sort((a, b) => a.startMin - b.startMin),
          events: pruneAutofilledBreathsInRange(prev.timeline.events || [], from, to),
        },
      };
    });
    syncVitalFormToVent(vent);
    onNotify?.(`已记录机械通气 f=${f} 次/分（${from}–${to} min）`);
    return true;
  };

  // 拖动已有机械通气线两端拉长/缩短：只改通气区间起止分钟，通气频率 f 不变，
  // 与生命体征采样点完全解耦。
  const handleResizeVentRange = ({
    id,
    startMin,
    endMin,
  }: {
    id: string;
    startMin: number;
    endMin: number;
  }): boolean => {
    const from = Math.max(0, Math.min(MAX_MINUTES, Math.min(startMin, endMin)));
    const to = Math.max(0, Math.min(MAX_MINUTES, Math.max(startMin, endMin)));
    const target = (data.timeline.ventilations || []).find((v) => v.id === id);
    if (!target) return false;
    // 同一时间段只容许一条机械通气标记：与任何其他区间重叠都拒绝调整。
    const conflict = (data.timeline.ventilations || []).some(
      (v) => v.id !== id && v.startMin <= to && v.endMin >= from
    );
    if (conflict) {
      onNotify?.('该时间段已有机械通气标记，区间不能重叠', 'error');
      return false;
    }
    // 一个时间轴只能有一种呼吸：自主呼吸与机械通气区间严格闭区间互斥（含起止分钟）。
    const breathConflict = (data.timeline.events || []).some(
      (ev) =>
        ev.type === 'spontaneous_breathing' &&
        ev.autofilled !== true &&
        Number(ev.min) >= from &&
        Number(ev.min) <= to
    );
    if (breathConflict) {
      onNotify?.('该时间段已有自主呼吸标记，区间不能重叠', 'error');
      return false;
    }
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        ventilations: (prev.timeline.ventilations || [])
          .map((v) => (v.id === id ? { ...v, startMin: from, endMin: to } : v))
          .sort((a, b) => a.startMin - b.startMin),
        events: pruneAutofilledBreathsInRange(prev.timeline.events || [], from, to),
      },
    }));
    onNotify?.(`已调整机械通气 f=${target.frequency} 次/分（${from}–${to} min）`);
    return true;
  };

  // 上下拖动已有机械通气线：只改通气频率 f，区间起止不变，与其他体征无关。
  const handleMoveVentFrequency = ({
    id,
    frequency,
  }: {
    id: string;
    frequency: number;
  }): boolean => {
    const f = Math.max(RESP_RATE_MIN, Math.min(RESP_RATE_MAX, Math.round(frequency)));
    const target = (data.timeline.ventilations || []).find((v) => v.id === id);
    if (!target) return false;
    if (target.frequency === f) return true;
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        ventilations: (prev.timeline.ventilations || []).map((v) =>
          v.id === id ? { ...v, frequency: f } : v
        ),
      },
    }));
    onNotify?.(`已调整机械通气 f=${f} 次/分`);
    return true;
  };

  // 删除机械通气区间：只移除 timeline.ventilations 中对应条目，不回滚其他记录。
  const handleDeleteVentRange = ({ id }: { id: string }): boolean => {
    const target = (data.timeline.ventilations || []).find((v) => v.id === id);
    if (!target) return false;
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        ventilations: (prev.timeline.ventilations || []).filter((v) => v.id !== id),
      },
    }));
    onNotify?.(
      `已删除机械通气 f=${target.frequency} 次/分（${target.startMin}–${target.endMin} min）`
    );
    return true;
  };

  // 加速模式：连续落点期间不逐点写面板，释放画笔时一次性提交、只同步一次表单与提示。
  const handleCommitVitalMarkers = (rawPlacements: VitalMarkerPlacement[]) => {
    if (!rawPlacements.length) return;
    // 加速模式批量提交同样吸附到 5min 网格线，与单次落点口径一致。
    const placements = rawPlacements.map((p) => ({ ...p, min: snapVitalMinute(p.min) }));
    const baseline = findBpBaseline(data.timeline.vitals);
    const preview = withDedupe(applyVitalPlacements(data.timeline.vitals, placements, baseline));
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        vitals: withDedupe(applyVitalPlacements(prev.timeline.vitals, placements, baseline)),
      },
    }));
    const last = placements[placements.length - 1];
    const entry = preview.find((v) => v.min === last.min);
    setVitalForm({
      ...(entry
        ? vitalToForm(decorateVitalPoint(entry, preview))
        : vitalToForm({ min: last.min, ...resolveIntervalVitalsAt(preview, last.min, firstVitalIntervalMinute(preview), extMin) })),
      respRate: respRateAt(last.min),
    });
    setVitalErrors([]);
    vitalSyncMinRef.current = last.min;
    setActiveTab('vitals');
    onOpenDrawer?.();
  };

  // 拖动画布上已描记的 v/^/●：时间点锁定不变，只沿纵向改数值。
  // 写入与面板回填共用同一个合并结果，保证「折线/符号」与「体征数据」永远不会脱节；
  // 拖动 v/^/● 只改被拖这一项；平均压由合并后的收缩/舒张压自动派生，面板只回填该字段、不带出同刻其他体征。
  const handleMoveVitalSymbol = ({
    kind,
    fromMin,
    toMin,
    value,
  }: {
    kind: VitalMarkerKey;
    fromMin: number;
    toMin: number;
    value: number;
  }) => {
    const src = data.timeline.vitals.find((v) => v.min === fromMin);
    if (!src) return;
    // 同分钟同数值直接忽略，避免无意义写入。
    if (fromMin === toMin && Number(src[kind] ?? null) === value) return;

    // 拖动已描记的平均动脉压：按同一基线重新推算收缩压/舒张压，时间点与同刻其他体征保持不动。
    if (kind === 'map') {
      const baseline = findBpBaseline(data.timeline.vitals);
      if (!baseline) {
        onNotify('缺少含收缩压、舒张压、心率的基线体征，无法重新推算', 'error');
        return;
      }
      const hrAtMin = parseOptionalNumber(src.hr);
      const previousHr = findPreviousHr(data.timeline.vitals, fromMin);
      const hrForCalc =
        hrAtMin !== null && !Number.isNaN(hrAtMin) ? hrAtMin : previousHr ?? baseline.hr;
      const built = buildMapDerivedPoint(src, value, baseline, hrForCalc);
      if (!built) return;
      const updated = built.point;
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          vitals: withDedupe(
            prev.timeline.vitals
              .map((v) => (v.min === fromMin ? updated : v))
              .sort((a, b) => a.min - b.min)
          ),
        },
      }));
      setVitalForm({ ...vitalToForm(updated), respRate: respRateAt(fromMin) });
      setVitalErrors([]);
      vitalSyncMinRef.current = fromMin;
      setActiveTab('vitals');
      onOpenDrawer?.();
      onNotify(
        `已按 MAP ${updated.map} 重新推算 SBP ${built.estimate.sbp} / DBP ${built.estimate.dbp}`
      );
      return;
    }

    // 同分钟（时间锁定）：原地覆盖该字段，绝不能再生成第二条同分钟记录。
    if (fromMin === toMin) {
      let updated = mergeVitalField(src, kind, value);
      // 拖动心率符号等同于补录心率：MAP 反推点按新心率重算 SBP/DBP。
      if (kind === 'hr') {
        const recalced = applyHrToMapDerivedPoint(data.timeline.vitals, fromMin, value);
        if (recalced) updated = recalced;
      }
      const plannedVitals = withDedupe(
        data.timeline.vitals
          .map((v) => (v.min === fromMin ? updated : v))
          .sort((a, b) => a.min - b.min)
      );
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          vitals: withDedupe(
            prev.timeline.vitals
              .map((v) => (v.min === fromMin ? updated : v))
              .sort((a, b) => a.min - b.min)
          ),
        },
      }));
      // 拖拽是修改已录入记录的单个体征：用合并后的整条记录回填面板，
      // 保留同刻其他体征（不能用 onlyVitalField 清空其余字段）。
      setVitalForm({
        ...vitalToForm(decorateVitalPoint(updated, plannedVitals)),
        respRate: respRateAt(toMin),
      });
      setVitalErrors([]);
      vitalSyncMinRef.current = toMin;
      setActiveTab('vitals');
      onOpenDrawer?.();
      return;
    }

    // 跨分钟：原分钟只清空被拖动的一项，其他体征保留，全空则删点；目标分钟按同刻合并口径写入。
    // 与机械通气解耦：目标分钟新建点的 mechanicalVent 一律 false，不继承源点状态；
    // 若目标已有点则保留其自身机械通气状态（那是该点独立数据，不属于本次拖拽）。
    // 源点被拖走的字段置空后，平均压也按剩余收缩压/舒张压重新派生（缺一项则清空）
    let cleared = withDerivedMap({ ...src, [kind]: null } as VitalPoint);
    // 从 MAP 反推点拖走心率：源点按前一次心率重算，保持独立平均压。
    if (kind === 'hr' && src.bpFromMap === true) {
      const recalced = applyHrToMapDerivedPoint(data.timeline.vitals, fromMin, null);
      if (recalced) cleared = recalced;
    }
    const base =
      data.timeline.vitals.find((v) => v.min === toMin) ?? emptyVitalPoint(toMin, false);
    let target = mergeVitalField(base, kind, value);
    if (kind === 'hr') {
      const recalced = applyHrToMapDerivedPoint(data.timeline.vitals, toMin, value);
      if (recalced) target = recalced;
    }
    const vitalKeys = [
      'sbp', 'dbp', 'map', 'hr', 'spo2', 'etco2', 'bis',
      'tidalVolume', 'airwayPressure', 'peep', 'temp',
    ] as const;
    const srcEmpty = vitalKeys.every((k) => cleared[k] === null || cleared[k] === undefined);
    onChange((prev) => {
      const next = prev.timeline.vitals.filter((v) => v.min !== fromMin && v.min !== toMin);
      if (!srcEmpty) next.push(cleared);
      next.push(target);
      next.sort((a, b) => a.min - b.min);
      return { ...prev, timeline: { ...prev.timeline, vitals: withDedupe(next) } };
    });

    // 跨分钟拖拽后回填「目标分钟合并后的整条记录」：保留目标点原有体征 + 被拖入的这一项，
    // 不再用 onlyVitalField 把其余字段清空；15min 组按目标分钟规则展示（有效点沿用、中间点留空）。
    const plannedList = data.timeline.vitals.filter((v) => v.min !== fromMin && v.min !== toMin);
    if (!srcEmpty) plannedList.push(cleared);
    plannedList.push(target);
    const plannedVitals = withDedupe(plannedList.sort((a, b) => a.min - b.min));
    setVitalForm({
      ...vitalToForm(
        decorateVitalPoint(plannedVitals.find((v) => v.min === toMin) ?? target, plannedVitals)
      ),
      respRate: respRateAt(toMin),
    });
    setVitalErrors([]);
    vitalSyncMinRef.current = toMin;
    setActiveTab('vitals');
    onOpenDrawer?.();
  };

  // 点击画布上已描记的 v/^/●：定位到该分钟并把该采样点回填进体征表单。
  const handleVitalSymbolClick = ({
    min,
  }: {
    kind: VitalMarkerKey;
    min: number;
  }) => {
    const existing = data.timeline.vitals.find((v) => v.min === min);
    setVitalForm(
      existing
        ? { ...vitalToForm(decorateVitalPoint(existing)), respRate: respRateAt(min) }
        : (prev) =>
            withFirstRecordDefaults(
              {
                ...vitalToForm({ min, ...resolveIntervalVitalsAt(data.timeline.vitals, min, intervalAnchor, extMin) }),
                mechanicalVent: prev.mechanicalVent,
                respRate: respRateAt(min),
              },
              min,
              data.timeline.vitals
            )
    );
    vitalSyncMinRef.current = min;
    setVitalErrors([]);
    setActiveTab('vitals');
    onOpenDrawer?.();
  };

  const handleGridClickMinute = (snappedMin: number) => {
    const existing = data.timeline.vitals.find((v) => v.min === snappedMin);
    setVitalForm(
      existing
        ? { ...vitalToForm(decorateVitalPoint(existing)), respRate: respRateAt(snappedMin) }
        : (prev) =>
            withFirstRecordDefaults(
              {
                ...vitalToForm({
                  min: snappedMin,
                  ...resolveIntervalVitalsAt(data.timeline.vitals, snappedMin, intervalAnchor, extMin),
                }),
                // 其余 15min 组仍不预填，显示沿用值 / 中间点留空；SPO2 在首次记录时由默认值带出。
                sbp: VITAL_DEFAULTS.sbp,
                dbp: VITAL_DEFAULTS.dbp,
                hr: VITAL_DEFAULTS.hr,
                mechanicalVent: prev.mechanicalVent,
                respRate: respRateAt(snappedMin),
              },
              snappedMin,
              data.timeline.vitals
            )
    );
    // 只有已存在的采样点才建立实时同步锚点；新时间点需点击标记或提交后才落点。
    vitalSyncMinRef.current = existing ? snappedMin : null;
    setVitalErrors([]);
    setActiveTab('vitals');
  };

  const handleSyncStartTimeToNow = () => {
    const now = nowClockHM();
    onChange((prev) => ({
      ...prev,
      timeline: { ...prev.timeline, startTime: now },
    }));
    onNotify(`开始时间已同步为系统时间 ${now}`);
  };

  // 体征保存核心逻辑（不依赖事件对象）：表单提交按钮与「回车录入」共用同一条保存路径。
  // advanceAfterSave=true（点击/回车完成该时间点录入）：保存成功后记录时间自动 +5min 并更新输入框；
  // 中间字段回车仍传 false，保持同一时间点逐项连续录入不跳走。
  const saveVitalNow = (advanceAfterSave = false): boolean => {
    // 记录时间按分钟保存（不再吸附到 5 的倍数）：直接按输入分钟校验落盘
    const form = vitalForm;
    const { errors, entry: validatedEntry } = validateVitalForm(form);
    if (errors.length > 0) {
      setVitalErrors(errors);
      onNotify(errors[0], 'error');
      return false;
    }
    setVitalErrors([]);

    // 15min 组落盘规则：有效记录点（anchor 起每 15min）沿用前值；中间 5/10min 默认空白，
    // 但鼠标点击后手动填写的数值照常落盘（作为该分钟自己的记录）。
    // 有效记录点上与「沿用值」相同的字段不落盘（保持空值），展示时继续动态沿用，
    // 这样回到较早的有效记录点修改数值后，后面未手改的有效记录点仍显示最新「前一次记录」。
    const anchorBefore = firstVitalIntervalMinute(data.timeline.vitals);
    let entry: VitalPoint = validatedEntry;
    if (anchorBefore !== null && isVitalIntervalDue(validatedEntry.min, anchorBefore)) {
      const carriedBefore = resolveIntervalVitalsAt(
        data.timeline.vitals.filter((v) => v.min < validatedEntry.min),
        validatedEntry.min,
        anchorBefore,
        extMin
      );
      const nextEntry: VitalPoint = { ...entry };
      VITAL_INTERVAL_KEYS.forEach((k) => {
        const v = nextEntry[k];
        if (
          v !== null &&
          v !== undefined &&
          carriedBefore[k] !== null &&
          Number(v) === Number(carriedBefore[k])
        ) {
          nextEntry[k] = null;
        }
      });
      entry = nextEntry;
    } else if (
      anchorBefore !== null &&
      !isVitalIntervalDue(validatedEntry.min, anchorBefore)
    ) {
      // 中间 5/10min 点：默认空白，但鼠标点击手动填入的七项值照常保存，
      // 并标记 manualInterval 让该分钟自有记录持久化、刷新后仍显示。
      const hasManualInterval = VITAL_INTERVAL_KEYS.some(
        (k) => entry[k] !== null && entry[k] !== undefined
      );
      if (hasManualInterval) entry = { ...entry, manualInterval: true };
    }

    const validatedHasData = [
      validatedEntry.sbp, validatedEntry.dbp, validatedEntry.map, validatedEntry.hr,
      validatedEntry.spo2, validatedEntry.etco2, validatedEntry.bis,
      validatedEntry.tidalVolume, validatedEntry.airwayPressure, validatedEntry.peep,
      validatedEntry.temp,
    ].some((x) => x !== null && x !== undefined);
    const hasVitalData = [
      entry.sbp, entry.dbp, entry.map, entry.hr, entry.spo2, entry.etco2, entry.bis,
      entry.tidalVolume, entry.airwayPressure, entry.peep, entry.temp,
    ].some((x) => x !== null && x !== undefined);
    // 机械通气覆盖分钟由通气标记提供呼吸频率，不再另写自主呼吸事件；
    // 一个时间轴只能有一种呼吸，区间起止分钟同样由通气占用，不再写入自主呼吸。
    const inVentPeriod = (data.timeline.ventilations || []).some((v) =>
      ventCoversVitalMin(v, entry.min)
    );
    const respRaw = parseOptionalNumber(vitalForm.respRate);
    const respRate =
      inVentPeriod || respRaw === null || Number.isNaN(respRaw)
        ? null
        : Math.max(RESP_RATE_MIN, Math.min(RESP_RATE_MAX, Math.round(respRaw)));

    onChange((prev) => {
      let timeline = prev.timeline;
      if (hasVitalData) {
        const existing = prev.timeline.vitals.find((v) => v.min === entry.min);
        const mergedEntry: VitalPoint = {
          ...entry,
          ...(entry.mechanicalVent && typeof existing?.ventValue === 'number'
            ? { ventValue: existing.ventValue }
            : {}),
          // 保存手工血压/心率时若 ETCO2 / SPO2 留空，保留该分钟已自动补记的值，避免被清空
          ...(entry.etco2 === null && existing?.etco2Auto === true
            ? { etco2: existing.etco2, etco2Auto: true }
            : {}),
          ...(entry.spo2 === null && existing?.spo2Auto === true
            ? { spo2: existing.spo2, spo2Auto: true }
            : {}),
        };
        const filtered = timeline.vitals.filter((v) => v.min !== entry.min);
        timeline = {
          ...timeline,
          vitals: withDedupe([...filtered, mergedEntry].sort((a, b) => a.min - b.min)),
        };
      }
      if (respRate !== null) {
        // 呼吸与体征分开存储：写入/更新该分钟的自主呼吸事件，不把呼吸塞进体征点字段。
        const existingEvent = (timeline.events || []).find(
          (ev) => Number(ev.min) === entry.min && ev.type === 'spontaneous_breathing'
        );
        const events = existingEvent
          ? timeline.events.map((ev) =>
              ev.id === existingEvent.id ? { ...ev, respRate, autofilled: false } : ev
            )
          : [
              ...(timeline.events || []),
              {
                id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                min: entry.min,
                type: 'spontaneous_breathing' as const,
                note: '',
                respRate,
              },
            ].sort((a, b) => a.min - b.min);
        timeline = { ...timeline, events };
      }
      if (timeline === prev.timeline) return prev;
      return { ...prev, timeline };
    });
    if (hasVitalData) vitalSyncMinRef.current = entry.min;
    if (advanceAfterSave) {
      // 15min 组按新时间点重算：中间 5/10min 记录点清空留空；到 15min 有效记录点时回填前一次记录的数值。
      const plannedVitals = withDedupe(
        hasVitalData
          ? [...data.timeline.vitals.filter((v) => v.min !== entry.min), entry].sort(
              (a, b) => a.min - b.min
            )
          : data.timeline.vitals
      );
      // 点击「添加」后记录时间固定按 5min 推进（如 45→50→55），不再因非 5 倍数分钟
      // 或与上一记录点相差 1 分钟而切换到 1min 步长。手动输入框的 Shift+1 精度不受影响。
      const nextMin = Math.min(MAX_MINUTES, entry.min + STEP_MIN);
      const nextInterval = resolveIntervalVitalsAt(
        plannedVitals,
        nextMin,
        firstVitalIntervalMinute(plannedVitals),
        extMin
      );
      setVitalForm((prev) => {
        const next: VitalFormState = { ...prev, min: nextMin };
        VITAL_INTERVAL_KEYS.forEach((k) => {
          const val = nextInterval[k];
          next[k] = val === null ? '' : String(val);
        });
        return next;
      });
      vitalSyncMinRef.current = null;
    }
    onNotify(
      hasVitalData || validatedHasData
        ? `已保存 ${entry.min} min 生命体征`
        : `已保存 ${entry.min} min 呼吸 ${respRate ?? ''} 次/分`
    );
    return true;
  };

  // 提交（点击按钮 / 按钮或记录时间框回车）：保存后记录时间 +5min 并更新，
  // 焦点落到收缩压输入框（全选原值便于直接键入下一时间点数值）。
  const handleSaveVital = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = saveVitalNow(true);
    if (!ok) return;
    const sbpEl = vitalInputRefs.current.sbp;
    sbpEl?.focus();
    sbpEl?.select?.();
  };

  // 回车顺序与首排五项显示顺序一致：收缩压 → 舒张压 → 平均动脉压 → 脉搏 → 呼吸；
  // 呼吸之后不再跳进 15min 组七项输入框，直接按「添加」保存并推进记录时间。
  // 15min 组七项只能用鼠标点击进入，在其中按回车同样直接按「添加」保存。
  const VITAL_ENTER_FIELDS = ['sbp', 'dbp', 'map', 'hr', 'respRate'] as const;
  type VitalEnterField =
    | (typeof VITAL_ENTER_FIELDS)[number]
    | (typeof VITAL_INTERVAL_KEYS)[number];

  const handleVitalEnter = (field: VitalEnterField) =>
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const isIntervalField = (VITAL_INTERVAL_KEYS as readonly string[]).includes(field);
      if (field === 'respRate' || isIntervalField) {
        // 等同点击「添加 / 更新该时间点体征」：保存后记录时间 +5min，焦点回到收缩压。
        saveVitalNow(true);
        const sbpEl = vitalInputRefs.current.sbp;
        sbpEl?.focus();
        sbpEl?.select?.();
        return;
      }
      // 先落盘当前表单，再移动焦点；校验失败（saveVitalNow 内已提示）时同样跳转，
      // 让光标继续往下走，用户可稍后回到出错项修正。
      saveVitalNow(false);
      const idx = VITAL_ENTER_FIELDS.indexOf(
        field as (typeof VITAL_ENTER_FIELDS)[number]
      );
      const next = VITAL_ENTER_FIELDS[(idx + 1) % VITAL_ENTER_FIELDS.length];
      vitalInputRefs.current[next]?.focus();
      vitalInputRefs.current[next]?.select?.();
    };

  const handleDeleteVital = (minVal: number) => {
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        vitals: prev.timeline.vitals.filter((v) => v.min !== minVal),
        // 自主呼吸归属体征记录：删除体征记录时连同该分钟的自主呼吸事件一起移除。
        events: (prev.timeline.events || []).filter(
          (ev) => !(ev.type === 'spontaneous_breathing' && Number(ev.min) === minVal)
        ),
      },
    }));
    if (vitalSyncMinRef.current === minVal) vitalSyncMinRef.current = null;
    onNotify(`已移除 ${minVal} min 监测点`);
  };

  const handleSelectPresetDrug = (drug: DrugPreset) => {
    setSelectedMedDrug(drug);
    setMedError('');
    // 换到另一种持续泵注药：回到第 1 时段并用新药下限剂量，让配置卡按新体重/配置
    // 重算的泵速填入当前可见时段，避免速度停在旧值或写进别的时段。
    // 两阶段方案（右美托咪定）有自己的两行式面板，不在这里重置其维持行。
    const newConfigRule = findInfusionConfigRule(drug.name);
    const drugRateRules = findInfusionRateRules(drug.name);
    const nextIsTwoPhase =
      drugRateRules.some((r) => r.kind === 'loading') &&
      drugRateRules.some((r) => r.kind === 'maintenance');
    // 用「时段草稿所属规则」而非当前 configRule 判断：药名联想输入时 configRule
    // 已随输入变化，若拿它比较会误以为没有换药，旧时段和旧剂量就会串到新药上。
    if (newConfigRule && newConfigRule.id !== configTargetDoseState.ruleId && !nextIsTwoPhase) {
      setActiveConfigSegIndex(0);
      // 换药后上一药的时段不能带到新记录，否则新增时段会接着旧药的时间与编号
      setExtraSegRows([]);
      setConfigTargetDoseState({
        ruleId: newConfigRule.id,
        dose: String(newConfigRule.doseMin ?? ''),
      });
    }
    // 所有持续泵注药（含右美托咪定等首量药）：在药名框选中即把「开始 (min)」同步为系统当前时刻，
    // 免去手填或再点「开始」按钮；结束时间留空等待录入，避免出现「止早于起」的非法区间。
    // 注意：画线带出药名走 handleSegmentDrawn、点线段回填走 handleSegmentClick，
    // 两条路径都不走这里，各自保留画线/历史时间，不受影响。
    // 画线后从药库补药名时仍保留画线时间，不用系统时刻覆盖这段的起点。
    // 换药时把计算卡草稿回落到新规则的推荐起点，体重重新取患者信息（不沿用上一药的临时值）
    if (drugRateRules.length > 0) {
      const nextRule = drugRateRules[0];
      setRateCalc({
        ruleId: nextRule.id,
        kind: nextRule.kind,
        dose: String(nextRule.doseMin),
        minutes: nextRule.durationRange ? String(nextRule.durationRange.min) : '10',
        weight: '',
      });
    }
    const hasLoadingRegimen = drugRateRules.some(
      (r) => r.kind === 'loading' && Boolean(r.durationRange)
    );
    const isContinuousPreset = drug.defaultType === 'continuous';
    const fromDrawnSegment = pendingSegmentTarget?.kind === 'med';
    const autoStartMin =
      !fromDrawnSegment && (hasLoadingRegimen || isContinuousPreset)
        ? String(
            Math.max(
              0,
              Math.min(MAX_MINUTES - 1, Math.floor(elapsedMinuteFromClock(data.timeline.startTime)))
            )
          )
        : null;
    if (hasLoadingRegimen) {
      setFirstSegRunning(false);
      setFirstSegStartedAt(null);
      setLoadingCommitted(false);
    }
    // 两阶段方案：新建录入时自动备好「维持」一行，起点接首量自动结束时间。
    // 首量结束 = 选药时同步的系统时刻 + 方案默认输注时长，不再手填。
    // 点线段回填的是历史记录，其药名不会变化，不会被这里重置。
    const isTwoPhaseRegimen =
      hasLoadingRegimen && drugRateRules.some((r) => r.kind === 'maintenance');
    const loadingRuleForSelection = drugRateRules.find((r) => r.kind === 'loading');
    const autoLoadingMinutes = loadingRuleForSelection?.durationRange?.min ?? 10;
    const autoStartValue = autoStartMin !== null ? parseMinute(autoStartMin) : null;
    const autoEndMinForSelection =
      isTwoPhaseRegimen && autoStartValue !== null
        ? String(Math.min(MAX_MINUTES, autoStartValue + autoLoadingMinutes))
        : null;
    if (isTwoPhaseRegimen && medForm.name !== drug.name) {
      const loadingStart = parseMinute(autoStartMin ?? medForm.startMin) ?? 0;
      // 画线补药名保留画线时间；新建选药时维持起点先按「系统时刻 + 默认时长」预置，
      // 首量结束框仍留空，等点「确定」才真正填入
      const loadingEnd =
        autoStartMin !== null
          ? parseMinute(autoEndMinForSelection ?? '')
          : parseMinute(medForm.endMin);
      const maintenanceStart =
        loadingEnd !== null && loadingEnd > loadingStart
          ? loadingEnd
          : Math.min(MAX_MINUTES, loadingStart + autoLoadingMinutes);
      setExtraSegRows([
        {
          id: `seg-maint-${Date.now()}`,
          startMin: maintenanceStart,
          // 维持只填开始时间：结束框留空，点确定开始实时泵注，结束时点击该框填系统时刻
          endMin: '',
          doseText: '',
        },
      ]);
      const maintenanceRuleForDrug = drugRateRules.find((r) => r.kind === 'maintenance');
      setTwoPhaseDraft({
        loading: {
          dose: String(loadingRuleForSelection?.doseMin ?? 0.5),
          minutes: String(autoLoadingMinutes),
        },
        maintenance: {
          dose: String(maintenanceRuleForDrug?.doseMin ?? 0.2),
          minutes: '',
        },
      });
    }
    setMedForm((prev) => {
      // 时间轴画线拖拽描记的都是连续输注：画线待录入期间从药库选药，
      // 给药方式保持「持续泵注」，不被药库默认方式（很多药是 bolus）改回单次用药。
      // 吸入药（七氟烷/氧气吸入）例外，必须保持 inhalation 才能用 % / L/min 单位。
      const fromDrawnSegment = pendingSegmentTarget?.kind === 'med';
      const keepContinuous =
        fromDrawnSegment && prev.type === 'continuous' && drug.defaultType !== 'inhalation';
      const presetDose = doseTextFromPreset(drug);
      // 按体重系数配药的药物（血管活性药）浓度由配置卡算出，不用药库预填值；
      // 其余持续泵注药保留药库浓度，供配置卡折算配置药量（10mg/ml × 50mL = 500mg）。
      const clearConcentration = newConfigRule?.weightFactor50 !== undefined;
      return {
        ...prev,
        name: drug.name,
        concentration: clearConcentration ? '' : drug.defaultConcentration,
        type: keepContinuous ? 'continuous' : drug.defaultType,
        // 持续泵注按泵速 ml/h 记录：丢掉药库默认剂量里的 mg/μg 单位
        doseText: keepContinuous ? retypeDoseText(presetDose, 'continuous') : presetDose,
        route: drug.defaultRoute,
        // 持续泵注药选中时同步系统当前时刻到开始框；结束框统一留空，
        // 两阶段方案只有点首量「确定」时才填入自动算出的结束时间
        ...(autoStartMin !== null ? { startMin: autoStartMin, endMin: '' } : {}),
      };
    });
  };

  const handleSelectFluidPreset = (drug: DrugPreset) => {
    setSelectedFluidDrug(drug);
    setFluidForm((prev) => ({
      ...prev,
      name: drug.name,
      category: prev.category || 'infusion',
      doseText: drug.defaultDose || prev.doseText,
    }));
  };

  const handleUpdateInductionDrug = (
    drugId: string,
    field: 'name' | 'concentration' | 'doseText',
    val: string
  ) => {
    if (field === 'name') {
      setSelectedInductionDrugs((prev) => {
        if (!prev[drugId]) return prev;
        const next = { ...prev };
        delete next[drugId];
        return next;
      });
    }
    setMedForm((prev) => ({
      ...prev,
      inductionDrugs: prev.inductionDrugs.map((d) =>
        d.id === drugId ? { ...d, [field]: val } : d
      ),
    }));
  };

  const handleSelectInductionPresetDrug = (drugId: string, preset: DrugPreset) => {
    setSelectedInductionDrugs((prev) => ({ ...prev, [drugId]: preset }));
    setMedError('');
    setMedForm((prev) => ({
      ...prev,
      inductionDrugs: prev.inductionDrugs.map((d) =>
        d.id === drugId
          ? {
              ...d,
              name: preset.name,
              concentration: preset.defaultConcentration,
              doseText: doseTextFromPreset(preset),
            }
          : d
      ),
    }));
  };

  const handleAddInductionDrug = () => {
    setMedError('');
    setMedForm((prev) => ({
      ...prev,
      inductionDrugs: [
        ...prev.inductionDrugs,
        {
          id: `ind-${Date.now()}-${prev.inductionDrugs.length}`,
          name: '',
          concentration: '',
          doseText: '',
        },
      ],
    }));
  };

  const handleRemoveInductionDrug = (drugId: string) => {
    setSelectedInductionDrugs((prev) => {
      if (!prev[drugId]) return prev;
      const next = { ...prev };
      delete next[drugId];
      return next;
    });
    setMedForm((prev) => {
      if (prev.inductionDrugs.length <= 1) return prev;
      return {
        ...prev,
        inductionDrugs: prev.inductionDrugs.filter((d) => d.id !== drugId),
      };
    });
  };

  // 绿色「确认」提交时把时段列表（第一时段 + 额外行）全部写入 segments
  const buildSegmentsForSave = ():
    | {
        segs: {
          startMin: number;
          endMin: number;
          doseText: string;
          oxygenConcentration?: string;
          targetDose?: string;
          running?: boolean;
          runningStartedAt?: number;
        }[];
      }
    | { error: string } => {
    const rows = [
      {
        startMin: medForm.startMin,
        endMin: medForm.endMin,
        doseText: medForm.doseText,
        oxygenConcentration: medForm.oxygenConcentration,
        targetDose: firstTargetDose,
        running: firstSegRunning,
        runningStartedAt: firstSegStartedAt ?? undefined,
      },
      ...extraSegRows,
    ];
    const segs: {
      startMin: number;
      endMin: number;
      doseText: string;
      oxygenConcentration?: string;
      targetDose?: string;
      running?: boolean;
      runningStartedAt?: number;
    }[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const startMin = parseMinute(row.startMin);
      // 运行中的时段结束时间未定：保存时写入当前分钟作占位，渲染与再次编辑都按 running 处理
      const nowMin = Math.ceil(elapsedMinuteFromClock(data.timeline.startTime));
      const endMin = row.running
        ? startMin === null
          ? null
          : Math.max(startMin + 1, nowMin)
        : parseMinute(row.endMin);
      if (startMin === null || endMin === null || endMin <= startMin) {
        return {
          error: row.running
            ? `第 ${i + 1} 时段的开始时间无效，请重新开始计时`
            : `第 ${i + 1} 时段须为 0~${MAX_MINUTES} 的整数分钟，且止晚于起`,
        };
      }
      const raw = String(row.doseText ?? '').trim();
      if (!raw) return { error: `请填写第 ${i + 1} 时段的速率` };
      const doseText = ensureDoseUnit(raw, undefined, undefined, rateSegUnit);
      if (!doseText) return { error: `第 ${i + 1} 时段的速率无效` };
      // 每个时段保存自己的目标剂量；未命中配置换算卡规则的药不带该字段
      segs.push({
        startMin,
        endMin,
        doseText,
        oxygenConcentration: isOxygenInfusion
          ? ensureDoseUnit(row.oxygenConcentration ?? '', undefined, undefined, '%') || undefined
          : undefined,
        targetDose: isConfigContinuous
          ? (row.targetDose || firstTargetDose).trim()
          : undefined,
        running: row.running || undefined,
        runningStartedAt: row.running ? (row.runningStartedAt ?? Date.now()) : undefined,
      });
    }
    return { segs: segs.sort((a, b) => a.startMin - b.startMin) };
  };

  const handleAddMed = (e: React.FormEvent) => {
    e.preventDefault();

    if (medForm.type === 'induction') {
      const atMin = parseMinute(medForm.atMin);
      if (atMin === null) {
        setMedError(`给药时间须为 0~${MAX_MINUTES} 的整数分钟`);
        return;
      }

      const validDrugs = medForm.inductionDrugs
        .map((d) => ({
          name: d.name.trim(),
          concentration: d.concentration.trim(),
          doseText: d.doseText.trim(),
        }))
        .filter((d) => d.name || d.doseText);

      if (validDrugs.length === 0) {
        setMedError('请至少填写一种诱导药物及剂量');
        return;
      }

      if (validDrugs.some((d) => !d.name || !d.doseText)) {
        setMedError('每种诱导药物均需填写名称与具体剂量');
        return;
      }

      const inductionItem: MedicationWithInduction = {
        id: `med-ind-${Date.now()}`,
        name: '麻醉诱导',
        concentration: '',
        type: 'bolus',
        doseText: validDrugs.map((d) => `${d.name} ${d.doseText}`).join('；'),
        atMin,
        route: (medForm.inductionRoute || 'i.v.').trim(),
        isInduction: true,
        inductionItems: validDrugs,
      };

      setMedError('');
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          medications: [...prev.timeline.medications, inductionItem],
        },
      }));
      onNotify(`已添加麻醉诱导（${validDrugs.length} 种药物共用 1 个序号）`);
      return;
    }

    const name = medForm.name.trim();
    if (!name) {
      setMedError('请填写药品名称');
      return;
    }
    // 七氟烷的「药物浓度」位口径是新鲜气体流量（L/min），只接受可解析的正数。
    // 历史/手输可能带入区间浓度（如 1%~3%）等非数值，确认时拦截，从源头阻止脏数据落库，
    // 避免汇总因解析不出流量而长期报「未填流量」。空值允许保存（尚未录入的场景）。
    if (isFreshGasFlowMed && medForm.concentration.trim() !== '') {
      if (parseFreshFlowMlMin(medForm.concentration) === null) {
        setMedError(
          '七氟烷「新鲜气体流量」只能填数值（单位 L/min，如 5），不能填区间浓度（如 1%~3%）'
        );
        return;
      }
    }
    // 写入记录时补上界面上显示的固定单位，避免记录里只有数值（如「25」而非「25 ml/h」）。
    const doseText = ensureDoseUnit(
      String(medForm.doseText ?? '').trim(),
      medForm.concentration,
      medForm.type,
      medDoseUnit
    );
    const segsResult = isTimedMedType(medForm.type) ? buildSegmentsForSave() : null;
    if (segsResult && 'error' in segsResult) {
      setRateSegError(segsResult.error);
      setMedError(segsResult.error);
      return;
    }
    // 提交后若仍有计时中的时段，保留面板的运行态：按钮继续显示「结束」，
    // 无需先点时间轴线段回填才能停止计时。
    const keepRunningDraft =
      firstSegRunning || extraSegRows.some((r) => r.running === true);
    // 时间轴刚画出的线段：在面板里补充数据后更新这条记录，而不是重复新增
    if (isTimedMedType(medForm.type) && pendingSegmentTarget?.kind === 'med') {
      const targetId = pendingSegmentTarget.id;
      const finalSegs = segsResult && 'segs' in segsResult ? segsResult.segs : [];
      setMedError('');
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          medications: prev.timeline.medications.map((m) => {
            if (m.id !== targetId || !isIntervalMed(m)) return m;
            return withSegments(
              {
                ...m,
                name,
                concentration: (medForm.concentration || '').trim(),
                doseText,
                oxygenConcentration: isOxygenInfusion
                  ? medForm.oxygenConcentration
                  : m.oxygenConcentration,
                targetDose: isConfigContinuous ? firstTargetDose.trim() : undefined,
              },
              finalSegs
            );
          }),
        },
      }));
      setPendingSegmentTarget(null);
      setRateSegError('');
      // 配置换算卡的药确认后保留已录入的时段行：用户常需继续在同一条记录上追加下一段，
      // 清空后「添加时段」会误从第 2 段重新开始，编号与起止时间都会倒退。
      if (!keepRunningDraft && !isConfigContinuous) {
        setExtraSegRows([]);
        setFirstSegRunning(false);
      }
      onNotify('已补充用药数据');
      return;
    }
    const newId = `med-${Date.now()}`;
    const base = {
      id: newId,
      name,
      concentration: (medForm.concentration || '').trim(),
      doseText,
      oxygenConcentration: isOxygenInfusion ? medForm.oxygenConcentration : undefined,
      // 记录级保留第一时段剂量（兼容老显示与泳道标签）；每段剂量以 segments[].targetDose 为准
      targetDose: isConfigContinuous ? firstTargetDose.trim() : undefined,
    };

    let newItem: MedicationItem;
    if (isTimedMedType(medForm.type)) {
      // Stepwise：时段列表即真值，startMin/endMin 仅作兼容字段同步。
      // 实时计时中的时段结束留空，因此校验以 buildSegmentsForSave 的结果为准。
      const builtSegs = segsResult && 'segs' in segsResult ? segsResult.segs : null;
      let allSegs: {
        startMin: number;
        endMin: number;
        doseText: string;
        oxygenConcentration?: string;
        targetDose?: string;
        running?: boolean;
      }[];
      if (builtSegs) {
        allSegs = builtSegs;
      } else {
        const startMin = parseMinute(medForm.startMin);
        const endMin = parseMinute(medForm.endMin);
        if (startMin === null || endMin === null) {
          setMedError(`开始 / 结束须为 0~${MAX_MINUTES} 的整数分钟`);
          return;
        }
        if (endMin <= startMin) {
          setMedError('结束时间必须晚于开始时间');
          return;
        }
        allSegs = [
          {
            startMin,
            endMin,
            doseText,
            oxygenConcentration: isOxygenInfusion ? medForm.oxygenConcentration : undefined,
          },
        ];
      }
      newItem = {
        ...base,
        type: medForm.type === 'inhalation' ? 'inhalation' : 'continuous',
        segments: allSegs,
        startMin: allSegs[0].startMin,
        endMin: Math.max(...allSegs.map((s) => s.endMin)),
      };
    } else {
      const atMin = parseMinute(medForm.atMin);
      if (atMin === null) {
        setMedError(`给药时间须为 0~${MAX_MINUTES} 的整数分钟`);
        return;
      }
      // Point：单次推注
      newItem = { ...base, type: 'bolus', atMin, route: (medForm.route || '').trim() };
    }
    setMedError('');

    // 治疗序号行新建的空白 bolus 占位：确认时把数据填回该条，而不是再新增一个序号
    if (pendingSegmentTarget?.kind === 'bolus' && isBolusMed(newItem)) {
      const targetId = pendingSegmentTarget.id;
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          medications: prev.timeline.medications.map((m) =>
            m.id === targetId && isBolusMed(m) ? { ...newItem, id: targetId } : m
          ),
        },
      }));
      setPendingSegmentTarget(null);
      onNotify('已补充治疗序号用药');
      return;
    }

    // 同一药名的持续泵注合并到已有记录：多次「确认」不新开行，
    // 时间轴与下方记录列表都只显示一条，所有时段归入该条的 segments。
    const normalizeMedName = (n: string) =>
      (n || '').trim().replace(/\s*\(.*?\)\s*$/, '').toLowerCase();
    const mergeWith =
      isTimedMedType(medForm.type) && isIntervalMed(newItem)
        ? data.timeline.medications.find(
            (m) => isIntervalMed(m) && normalizeMedName(m.name) === normalizeMedName(name)
          )
        : undefined;

    onChange((prev) => {
      if (mergeWith) {
        const idx = prev.timeline.medications.findIndex((m) => m.id === mergeWith.id);
        if (idx >= 0 && isIntervalMed(prev.timeline.medications[idx])) {
          // 同起点同速率视为同一时段：用新数据覆盖旧数据（含 running→已结束），
          // 运行中时段的 endMin 只是占位，不能参与去重，否则每次确认都会多出一段。
          const segs = [...getMedSegments(prev.timeline.medications[idx])];
          for (const ns of getMedSegments(newItem)) {
            const hit = segs.findIndex(
              (s) =>
                s.startMin === ns.startMin &&
                (s.doseText === ns.doseText || !!s.running || !!ns.running)
            );
            if (hit >= 0) {
              segs[hit] = { ...segs[hit], ...ns, targetDose: ns.targetDose ?? segs[hit].targetDose };
            } else {
              segs.push(ns);
            }
          }
          segs.sort((a, b) => a.startMin - b.startMin);
          const medications = prev.timeline.medications.map((m, i) =>
            i === idx && isIntervalMed(m)
              ? withSegments(
                  {
                    ...m,
                    name,
                    concentration: (medForm.concentration || '').trim() || m.concentration,
                    oxygenConcentration: isOxygenInfusion
                      ? medForm.oxygenConcentration
                      : m.oxygenConcentration,
                    targetDose: isConfigContinuous ? configTargetDose.trim() : m.targetDose,
                  },
                  segs
                )
              : m
          );
          return { ...prev, timeline: { ...prev.timeline, medications } };
        }
      }
      return {
        ...prev,
        timeline: { ...prev.timeline, medications: [...prev.timeline.medications, newItem] },
      };
    });
    if (isTimedMedType(medForm.type)) setSelectedContMedId(mergeWith?.id ?? newId);
    setRateSegError('');
    // 配置换算卡的药保留时段草稿，便于接着追加第 3、第 4 段；其他药确认后仍清空表单。
    if (!keepRunningDraft && !isConfigContinuous) {
      setExtraSegRows([]);
      setFirstSegRunning(false);
    }
    onNotify('已添加用药记录');
  };

  const handleAddFluid = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fluidForm.name.trim()) {
      onNotify('请填写液体、血液或血浆名称', 'error');
      return;
    }
    const startMin = parseMinute(fluidForm.startMin);
    const endMin = parseMinute(fluidForm.endMin);
    if (startMin === null || endMin === null || endMin <= startMin) {
      onNotify(`起止须为 0~${MAX_MINUTES} 的整数分钟，且止晚于起`, 'error');
      return;
    }
    // 时间轴刚画出的线段：补充剂量后更新这条记录
    if (pendingSegmentTarget?.kind === 'fluid') {
      const targetId = pendingSegmentTarget.id;
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          fluids: prev.timeline.fluids.map((f) =>
            f.id === targetId
              ? {
                  ...f,
                  name: fluidForm.name.trim(),
                  category: fluidForm.category,
                  startMin,
                  endMin,
                  doseText: ensureDoseUnit(fluidForm.doseText.trim(), undefined, undefined, 'ml'),
                }
              : f
          ),
        },
      }));
      setPendingSegmentTarget(null);
      onNotify('已补充液体数据');
      return;
    }
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        fluids: [
          ...prev.timeline.fluids,
          {
            id: `fld-${Date.now()}`,
            name: fluidForm.name.trim(),
            category: fluidForm.category,
            startMin,
            endMin,
            doseText: fluidForm.doseText.trim(),
          },
        ],
      },
    }));
    const labelMap: Record<string, string> = {
      infusion: '输液',
      transfusion: '输血',
      plasma: '血浆',
    };
    onNotify(`已添加${labelMap[fluidForm.category] || '液体'}记录`);
  };

  const handleAddOutput = (e: React.FormEvent) => {
    e.preventDefault();
    if (!outputForm.valueText.trim()) {
      onNotify('请填写出量数值', 'error');
      return;
    }
    const atMin = parseMinute(outputForm.atMin);
    if (atMin === null) {
      onNotify(`时间须为 0~${MAX_MINUTES} 的整数分钟`, 'error');
      return;
    }
    const rawValue = outputForm.valueText.trim();
    // 编辑态：从画布「出血量/尿量」跳转回填，提交时更新原记录而非新增，避免重复出量。
    if (editingOutput) {
      let nextValueText = rawValue;
      if (editingOutput.partIndex != null) {
        const parts = editingOutput.originalValueText.split('/').map((s) => s.trim());
        parts[editingOutput.partIndex] = rawValue;
        nextValueText = parts.join(' / ');
      }
      onChange((prev) => ({
        ...prev,
        timeline: {
          ...prev.timeline,
          outputs: prev.timeline.outputs.map((o) =>
            o.id === editingOutput.id ? { ...o, valueText: nextValueText, atMin } : o
          ),
        },
      }));
      setEditingOutput(null);
      onNotify(`已更新${editingOutput.label}记录：${rawValue}（${atMin} min）`);
      return;
    }
    onChange((prev) => ({
      ...prev,
      timeline: {
        ...prev.timeline,
        outputs: [
          ...prev.timeline.outputs,
          {
            id: `out-${Date.now()}`,
            atMin,
            label: outputForm.label.trim() || '出量',
            valueText: rawValue,
          },
        ],
      },
    }));
    onNotify('已添加出量记录');
  };

  const handleAddEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const rawMinVal = parseMinute(eventForm.min);
    if (rawMinVal === null) {
      onNotify(`时间须为 0~${MAX_MINUTES} 的整数分钟`, 'error');
      return;
    }
    // 自主呼吸统一落到 5 分钟整点（0/5/10/15…），与画布落点/拖拽吸附一致；其余事件允许任意分钟。
    const minVal =
      eventForm.type === 'spontaneous_breathing'
        ? Math.round(rawMinVal / STEP_MIN) * STEP_MIN
        : rawMinVal;
    const noteText = eventForm.note.trim();
    const respNum = Math.max(
      RESP_RATE_MIN,
      Math.min(RESP_RATE_MAX, Math.round(Number(eventForm.respRate) || 16))
    );
    const updated = {
      min: minVal,
      type: eventForm.type,
      note: noteText,
      ...(eventForm.type === 'spontaneous_breathing' ? { respRate: respNum } : {}),
    };
    if (
      eventForm.type === 'spontaneous_breathing' &&
      (data.timeline.ventilations || []).some(
        (v) => v.startMin <= minVal && v.endMin <= minVal
      )
    ) {
      onNotify(`${minVal} min 处于机械通气时段，同一时刻只能保留一个呼吸标记`, 'error');
      return;
    }
    const candidate = { min: minVal, type: eventForm.type };
    const orderError = validateEventPlacement(
      data.timeline.events,
      candidate,
      pendingEventId ?? undefined
    );
    if (orderError) {
      onNotify(orderError, 'error');
      return;
    }
    onChange((prev) => {
      if (
        validateEventPlacement(
          prev.timeline.events,
          candidate,
          pendingEventId ?? undefined
        )
      ) {
        return prev;
      }
      return {
        ...prev,
        timeline: {
          ...prev.timeline,
          events: pendingEventId
            ? prev.timeline.events
                .map((ev) => (ev.id === pendingEventId ? { ...ev, ...updated } : ev))
                .sort((a, b) => a.min - b.min)
            : [
                ...prev.timeline.events,
                { id: `ev-${Date.now()}`, ...updated },
              ].sort((a, b) => a.min - b.min),
        },
      };
    });
    setPendingEventId(null);
  };

  // 点击时间轴「操作标记」行空白处：跳到事件面板，带入点击分钟并聚焦时间框补录
  const handleOpMarkClick = (snappedMin: number) => {
    onOpenDrawer?.();
    setActiveTab('events');
    setPendingEventId(null);
    // 新增模式：清空上次回填的备注、恢复默认类型，避免误以为仍在编辑旧事件
    setEventForm({
      type: 'intubation',
      min: Math.max(0, Math.min(MAX_MINUTES, Math.round(snappedMin))),
      note: '',
      respRate: 16,
    });
    focusInputRefSoon(() => eventMinRef.current, true);
  };

  // 点击已存在的操作标记：跳到事件面板并回填该时刻第一个事件，确认时更新它
  const handleExistingOpClick = (min: number, id?: string) => {
    onOpenDrawer?.();
    const events = data.timeline?.events || [];
    const target =
      (id ? events.find((ev) => ev.id === id) : undefined) ??
      events.find((ev) => Number(ev.min) === min);
    if (target?.type === 'spontaneous_breathing') {
      // 自主呼吸次数已移到体征面板「呼吸」：点击事件回体征面板编辑，不留在标记页。
      const targetMin = Number(target.min);
      const existingVital = data.timeline.vitals.find((v) => v.min === targetMin);
      setVitalForm(
        withFirstRecordDefaults(
          {
            ...(existingVital ? vitalToForm(existingVital) : blankVitalFormAt(targetMin, false)),
            respRate: target.respRate ?? VITAL_DEFAULTS.respRate,
          },
          targetMin,
          data.timeline.vitals
        )
      );
      setVitalErrors([]);
      vitalSyncMinRef.current = listHasVitalData(existingVital) ? targetMin : null;
      setActiveTab('vitals');
      setPendingEventId(null);
      return;
    }
    setActiveTab('events');
    if (target) {
      const known = Object.prototype.hasOwnProperty.call(EVENT_SYMBOLS, target.type)
        ? (target.type as StandardEventType)
        : 'intubation';
      setEventForm({
        type: known,
        min: target.min,
        note: target.note ?? '',
        respRate: target.respRate ?? 16,
      });
      setPendingEventId(target.id);
      focusInputRefSoon(() => eventNoteRef.current, false);
    } else {
      setEventForm((prev) => ({ ...prev, min }));
      setPendingEventId(null);
      focusInputRefSoon(() => eventMinRef.current, true);
    }
  };

  // 拖拽操作标记：按 id 只移动被拖的那一条事件；自主呼吸时间锁定，仅更新呼吸次数。
  const handleMoveOp = (
    fromMin: number,
    toMin: number,
    payload?: { id?: string; respRate?: number }
  ): boolean => {
    const target = (data.timeline?.events || []).find((ev) =>
      payload?.id ? ev.id === payload.id : Number(ev.min) === fromMin
    );
    if (!target) return false;
    const rate = payload?.respRate;
    if (fromMin === toMin && rate == null) return true;
    if (
      target.type === 'spontaneous_breathing' &&
      (data.timeline.ventilations || []).some((v) => ventCoversVitalMin(v, toMin))
    ) {
      onNotify(`${toMin} min 处于机械通气时段，同一时刻只能保留一个呼吸标记`, 'error');
      return false;
    }
    const moved = (events: typeof data.timeline.events) =>
      events
        .map((ev) => {
          if (ev.id !== target.id) return ev;
          return {
            ...ev,
            min: toMin,
            ...(ev.type === 'spontaneous_breathing' && rate != null
              ? { respRate: rate, autofilled: false }
              : {}),
          };
        })
        .sort((a, b) => a.min - b.min);
    // 同分钟同类型不产生第二条；自主呼吸纵向拖只更新次数，不算重复。
    const duplicate = (data.timeline?.events || []).some(
      (ev) => ev.id !== target.id && Number(ev.min) === toMin && ev.type === target.type
    );
    if (duplicate) {
      onNotify(`${toMin} min 已有同类标记，未重复添加`, 'error');
      return false;
    }
    const orderError = validateEventOrder(moved(data.timeline.events));
    if (orderError) {
      onNotify(orderError, 'error');
      return false;
    }
    onChange((prev) => {
      const current = prev.timeline.events.find((ev) => ev.id === target.id);
      if (!current) return prev;
      if (
        prev.timeline.events.some(
          (ev) => ev.id !== target.id && Number(ev.min) === toMin && ev.type === current.type
        )
      ) {
        return prev;
      }
      const next = moved(prev.timeline.events);
      if (validateEventOrder(next)) return prev;
      // 拖动拔管标注改变拔管时刻后，立即按新时刻重算自动补记：
      // 机械通气线终点收敛到新拔管时刻、拔管后恢复自主呼吸描记，ETCO2/SPO2 同步收敛。
      const mergedTimeline = { ...prev.timeline, events: next };
      const patch = autofillVitalGridByClock(
        mergedTimeline,
        elapsedMinuteFromClock(prev.timeline.startTime)
      );
      return {
        ...prev,
        timeline: patch
          ? {
              ...mergedTimeline,
              vitals: patch.vitals,
              events: patch.events,
              ventilations: patch.ventilations,
            }
          : mergedTimeline,
      };
    });
    // 自主呼吸纵向拖动改呼吸次数后，若面板正锚定该分钟，同步刷新呼吸输入框。
    if (
      target.type === 'spontaneous_breathing' &&
      rate != null &&
      vitalSyncMinRef.current === fromMin
    ) {
      setVitalForm((prev) => ({ ...prev, respRate: String(rate) }));
    }
    return true;
  };

  // 点击备注栏治疗序号 / 用药行：不再弹就地编辑框，直接打开录入面板并切到「用药」，
  // 按 medId 精确定位该条推注记录并回填表单，方便在面板里直接查看 / 修改。
  const handleRemarkSeqClick = (edit: {
    medId: string;
    drugIndex?: number;
    name: string;
    doseText: string;
    route: string;
  }) => {
    onOpenDrawer?.();
    setActiveTab('meds');
    setMedError('');
    setRateSegError('');
    setSelectedMedDrug(null);
    const med = (data.timeline?.medications || []).find((m) => m.id === edit.medId);
    if (!med || !isBolusMed(med)) {
      setPendingSegmentTarget(null);
      return;
    }
    const atMin = Number(med.atMin) || 0;
    const withInduction = med as MedicationWithInduction;
    if (
      edit.drugIndex != null &&
      withInduction.isInduction &&
      Array.isArray(withInduction.inductionItems)
    ) {
      // 麻醉诱导明细行：整组诱导药物回填到明细草稿，可直接在面板里改对应药名 / 剂量。
      // 诱导记录由明细草稿新增，不走 bolus 占位更新，避免覆盖 inductionItems 结构。
      setMedForm((prev) => ({
        ...prev,
        type: 'induction' as const,
        atMin,
        route: edit.route || prev.route,
        inductionRoute: edit.route || prev.inductionRoute,
        inductionDrugs: withInduction.inductionItems!.map((d, i) => ({
          id: `ind-remark-${i}-${Date.now()}`,
          name: d.name ?? '',
          concentration: d.concentration ?? '',
          doseText: d.doseText ?? '',
        })),
      }));
      setPendingSegmentTarget(null);
      return;
    }
    // 普通单次推注：与点击已存在治疗序号圈一致，回填该记录并设为更新目标
    const preset = drugLibrary.find((d) => d.name === med.name);
    setSelectedMedDrug(preset ?? null);
    setMedForm((prev) => ({
      ...prev,
      name: med.name,
      concentration: med.concentration ?? preset?.defaultConcentration ?? '',
      type: 'bolus',
      atMin,
      doseText: med.doseText ?? '',
      route: med.route ?? prev.route,
    }));
    setPendingSegmentTarget({ kind: 'bolus', id: med.id });
    focusInputRefSoon(() => medDoseRef.current, true);
  };

  // 点击画布出量数值（出血量/尿量）：打开录入面板-出入量，回填该条记录的时间与数值并进入编辑态。
  // 不弹就地浮层；提交时 handleAddOutput 按 editingOutput 更新原记录而非新增。
  const handleOutputJump = (payload: {
    label: '出血量' | '尿量';
    id: string;
    atMin: number;
    segmentValue: string;
    partIndex: number | null;
    originalValueText: string;
  }) => {
    onOpenDrawer?.();
    setActiveTab('fluids');
    setOutputForm({
      atMin: payload.atMin,
      label: payload.label,
      valueText: payload.segmentValue,
    });
    setEditingOutput({
      label: payload.label,
      id: payload.id,
      partIndex: payload.partIndex,
      originalValueText: payload.originalValueText,
    });
    focusInputRefSoon(() => outputValueRef.current, true);
    onNotify(`已定位到${payload.label}记录，修改数值后点「更新${payload.label}」保存`);
  };

  // 点击出量区行标签或整行空白：打开录入面板-出入量，出量项目预设为对应项目，
  // 观察时间取画布点击位置换算出的分钟（与数值点击回填记录时间一致），不进入编辑态。
  const handleOutputLabelClick = (label: '出血量' | '尿量', atMin: number) => {
    onOpenDrawer?.();
    setActiveTab('fluids');
    setEditingOutput(null);
    setOutputForm((prev) => ({ ...prev, label, atMin }));
    focusInputRefSoon(() => outputValueRef.current, true);
    onNotify(`已跳转到出入量-${label}录入（${atMin} min）`);
  };

  const renderSheet = (pi: number) => {
    const isActive = pi === curPage && !printAll;

    return (
      <div
        key={`p1-sheet-${pi}`}
        className="record-sheet relative bg-white text-black ml-auto mr-auto xl:ml-[calc((100vw-1440px)/2)] xl:mr-0 xl:max-w-[820px] 2xl:ml-[calc((100vw-1600px)/2)] 2xl:max-w-[980px] min-w-[820px] max-w-[980px] p-4 sm:p-6 select-none sm:select-auto"
      >
        <div className="print-frame">
        <div className="relative flex items-center justify-center mb-1">
          <div className="text-center leading-tight">
            <input
              type="text"
              value={data.meta.hospitalName}
              onChange={(e) => updateMeta('hospitalName', e.target.value)}
              className="text-base sm:text-lg font-bold tracking-[0.18em] text-center bg-transparent border-b border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none w-56"
            />
            <div className="text-xs sm:text-sm font-bold tracking-[0.25em]">麻醉记录</div>
          </div>
          <div className="absolute right-0 bottom-0 text-xs text-slate-700">
            页码: 第 {pi + 1} 页/共 {totalCombinedPages} 页
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 text-[11px] sm:text-xs mb-1 px-0.5">
          <div className="flex items-center gap-1">
            <span className="font-medium">科别:</span>
            <input
              type="text"
              ref={(el) => { patientFieldRefs.current.department = el; }}
              value={data.meta.department}
              onChange={(e) => updateMeta('department', e.target.value)}
              onKeyDown={(e) => handlePatientFieldEnter('department', e)}
              autoComplete="off"
              className="w-28 border-b border-slate-600 bg-transparent focus:border-teal-600 focus:outline-none px-1 text-center"
            />
          </div>
          <div className="flex items-center gap-1">
            <span className="font-medium">病区:</span>
            <input
              type="text"
              ref={(el) => { patientFieldRefs.current.ward = el; }}
              value={data.meta.ward}
              onChange={(e) => updateMeta('ward', e.target.value)}
              onKeyDown={(e) => handlePatientFieldEnter('ward', e)}
              autoComplete="off"
              className="w-28 border-b border-slate-600 bg-transparent focus:border-teal-600 focus:outline-none px-1 text-center"
            />
          </div>
          <div className="flex items-center gap-1">
            <span className="font-medium">床号:</span>
            <input
              type="text"
              ref={(el) => { patientFieldRefs.current.bedNo = el; }}
              value={data.meta.bedNo}
              onChange={(e) => updateMeta('bedNo', e.target.value)}
              onKeyDown={(e) => handlePatientFieldEnter('bedNo', e)}
              autoComplete="off"
              className="w-16 border-b border-slate-600 bg-transparent focus:border-teal-600 focus:outline-none px-1 text-center"
            />
          </div>
          <div className="flex items-center gap-1">
            <span className="font-medium">病历号:</span>
            <input
              type="text"
              ref={(el) => { patientFieldRefs.current.medicalRecordNo = el; }}
              value={data.meta.medicalRecordNo}
              onChange={(e) => updateMeta('medicalRecordNo', e.target.value)}
              onKeyDown={(e) => handlePatientFieldEnter('medicalRecordNo', e)}
              autoComplete="off"
              className="w-32 border-b border-slate-600 bg-transparent focus:border-teal-600 focus:outline-none px-1 text-center"
            />
          </div>
        </div>

        <div className="print-flat-sides border-[1.5px] border-slate-900 text-[11px] sm:text-[11.5px] leading-tight">
          <div className="print-patient-row flex flex-wrap items-center gap-x-1 gap-y-1 px-1 py-1 border-b border-slate-800">
            <span className="inline-flex items-center">
              姓名
              <input
                type="text"
                ref={(el) => { patientFieldRefs.current.name = el; }}
                value={data.patient.name}
                onChange={(e) => updatePatient('name', e.target.value)}
                onKeyDown={(e) => handlePatientFieldEnter('name', e)}
                // 关闭浏览器自动填充 / 历史姓名下拉（Chrome 对普通 text 忽略 autocomplete=off，沿用人员栏的 new-password 写法）
                autoComplete="new-password"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="w-14 border-b border-slate-700 mx-0.5 px-0.5 text-center bg-transparent focus:outline-none focus:border-teal-600"
              />
            </span>
            <span className="inline-flex items-center">
              性别
              <input
                type="text"
                ref={(el) => { patientFieldRefs.current.gender = el; }}
                value={data.patient.gender}
                onChange={(e) => updatePatient('gender', e.target.value)}
                onKeyDown={(e) => handlePatientFieldEnter('gender', e)}
                autoComplete="new-password"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                className="w-8 border-b border-slate-700 mx-0.5 px-0.5 text-center bg-transparent focus:outline-none focus:border-teal-600"
              />
            </span>
            <span className="inline-flex items-center">
              年龄
              <input
                type="text"
                data-age-input="true"
                ref={(el) => { patientFieldRefs.current.age = el; }}
                value={data.patient.age}
                onChange={(e) => updatePatient('age', e.target.value)}
                onKeyDown={(e) => handlePatientFieldEnter('age', e)}
                autoComplete="new-password"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                onBlur={(e) => {
                  const normalized = normalizeAgeText(e.target.value);
                  if (normalized !== e.target.value) updatePatient('age', normalized);
                }}
                placeholder="如 45 / 28d"
                title="只填数字默认按岁（45 → 45岁）；新生儿精确到天（28d → 28天），婴儿精确到月（6m → 6月），幼儿及学龄前精确到几岁几月（3y4m → 3岁4月）；回车或失焦自动转换"
                className="w-16 border-b border-slate-700 mx-0.5 px-0.5 text-center bg-transparent focus:outline-none focus:border-teal-600"
              />
            </span>
            <span className="inline-flex items-center">
              身高
              <input
                type="number"
                ref={(el) => { patientFieldRefs.current.heightCm = el; }}
                value={data.patient.heightCm}
                onChange={(e) => updatePatient('heightCm', e.target.value)}
                onKeyDown={(e) => handlePatientFieldEnter('heightCm', e)}
                autoComplete="off"
                className="w-10 border-b border-slate-700 mx-0.5 px-0.5 text-center bg-transparent focus:outline-none focus:border-teal-600"
              />
              cm
            </span>
            <span className="inline-flex items-center">
              体重
              <input
                type="number"
                ref={(el) => { patientFieldRefs.current.weightKg = el; }}
                value={data.patient.weightKg}
                onChange={(e) => updatePatient('weightKg', e.target.value)}
                onKeyDown={(e) => handlePatientFieldEnter('weightKg', e)}
                autoComplete="off"
                className="w-10 border-b border-slate-700 mx-0.5 px-0.5 text-center bg-transparent focus:outline-none focus:border-teal-600"
              />
              kg
            </span>
              <span className="inline-flex items-center">
                BMI
                <input
                  type="text"
                  readOnly
                  value={bmiValue}
                  className="w-10 border-b border-slate-700 mx-0.5 px-0.5 text-center bg-transparent text-slate-900 font-medium focus:outline-none"
                />
              </span>
            <span className="inline-flex items-center ml-auto whitespace-nowrap" title="日期由系统自动生成，不可修改">
              日期
              <input
                type="text"
                readOnly
                tabIndex={-1}
                value={data.patient.dateYear}
                aria-label="日期（年）"
                className="w-10 border-b border-slate-700 mx-0.5 text-center bg-transparent text-slate-900 font-medium focus:outline-none cursor-default"
              />
              年
              <input
                type="text"
                readOnly
                tabIndex={-1}
                value={data.patient.dateMonth}
                aria-label="日期（月）"
                className="w-6 border-b border-slate-700 mx-0.5 text-center bg-transparent text-slate-900 font-medium focus:outline-none cursor-default"
              />
              月
              <input
                type="text"
                readOnly
                tabIndex={-1}
                value={data.patient.dateDay}
                aria-label="日期（日）"
                className="w-6 border-b border-slate-700 mx-0.5 text-center bg-transparent text-slate-900 font-medium focus:outline-none cursor-default"
              />
              日
            </span>
          </div>

          <div className="grid grid-cols-12">
            <div className="col-span-6 border-r border-slate-800">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-2 py-0.5">
                <span className="inline-flex items-center">
                  ASA 分级
                  <select
                    data-asa-select="true"
                    value={data.patient.asaGrade}
                    onChange={(e) => updatePatient('asaGrade', e.target.value)}
                    className="w-11 border-b border-slate-700 mx-1 text-center bg-transparent focus:outline-none focus:border-teal-600 cursor-pointer"
                  >
                    {asaGradeOptions(data.patient.isEmergency).map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </span>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.patient.isEmergency}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        patient: {
                          ...prev.patient,
                          isEmergency: e.target.checked,
                          isElective: e.target.checked ? false : prev.patient.isElective,
                          asaGrade: applyAsaEmergency(prev.patient.asaGrade, e.target.checked),
                        },
                      }))
                    }
                    className="accent-slate-900"
                  />
                  <span>急诊</span>
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={data.patient.isElective}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        patient: {
                          ...prev.patient,
                          isElective: e.target.checked,
                          isEmergency: e.target.checked ? false : prev.patient.isEmergency,
                          asaGrade: e.target.checked
                            ? applyAsaEmergency(prev.patient.asaGrade, false)
                            : prev.patient.asaGrade,
                        },
                      }))
                    }
                    className="accent-slate-900"
                  />
                  <span>择期</span>
                </label>
                <span className="inline-flex items-center gap-1.5">
                  <span>术前禁食</span>
                  <label className="inline-flex items-center gap-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={data.patient.fastingYes}
                      onChange={(e) =>
                        onChange((prev) => ({
                          ...prev,
                          patient: {
                            ...prev.patient,
                            fastingYes: e.target.checked,
                            fastingNo: e.target.checked ? false : prev.patient.fastingNo,
                          },
                        }))
                      }
                      className="accent-slate-900"
                    />
                    <span>是</span>
                  </label>
                  <label className="inline-flex items-center gap-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={data.patient.fastingNo}
                      onChange={(e) =>
                        onChange((prev) => ({
                          ...prev,
                          patient: {
                            ...prev.patient,
                            fastingNo: e.target.checked,
                            fastingYes: e.target.checked ? false : prev.patient.fastingYes,
                          },
                        }))
                      }
                      className="accent-slate-900"
                    />
                    <span>否</span>
                  </label>
                </span>
              </div>

              <div className="flex items-center px-2 py-0.5">
                <span className="shrink-0">术前诊断</span>
                <input
                  type="text"
                  value={data.patient.preopDiagnosis}
                  onChange={(e) => updatePatient('preopDiagnosis', e.target.value)}
                  onKeyDown={handlePreopDiagnosisEnter}
                  className="flex-1 border-b border-slate-700 ml-1.5 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="flex items-center px-2 py-0.5">
                <span className="shrink-0">拟施手术</span>
                <input
                  type="text"
                  ref={plannedSurgeryRef}
                  value={data.patient.plannedSurgery}
                  onChange={(e) => updatePatient('plannedSurgery', e.target.value)}
                  className="flex-1 border-b border-slate-700 ml-1.5 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="flex items-center gap-3 px-2 py-0.5">
                <div className="flex items-center flex-1 min-w-0">
                  <span className="shrink-0">麻醉前用药</span>
                  <input
                    type="text"
                    value={data.patient.premedication}
                    onChange={(e) => {
                      const val = e.target.value;
                      updatePatient('premedication', val);
                      const trimmed = val.trim();
                      if (!trimmed || trimmed === '无') {
                        updatePatient('premedicationDose', '');
                      }
                    }}
                    placeholder="无"
                    autoComplete="off"
                    className="w-full min-w-0 border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                  />
                  {data.patient.premedication.trim() &&
                    data.patient.premedication.trim() !== '无' && (
                      <input
                        type="text"
                        data-premed-dose="true"
                        value={data.patient.premedicationDose}
                        onChange={(e) => updatePatient('premedicationDose', e.target.value)}
                        aria-label="麻醉前用药剂量"
                        title="麻醉前用药剂量"
                        placeholder="剂量"
                        autoComplete="off"
                        className="w-16 shrink-0 border-b border-slate-700 ml-1 px-1 text-center bg-transparent focus:outline-none focus:border-teal-600"
                      />
                    )}
                </div>
                <div className="flex items-center flex-1">
                  <span className="shrink-0">手术体位</span>
                  <select
                    data-surgical-position="true"
                    value={
                      SURGICAL_POSITIONS.includes(data.patient.surgicalPosition)
                        ? data.patient.surgicalPosition
                        : data.patient.surgicalPosition || SURGICAL_POSITIONS[0]
                    }
                    onChange={(e) => updatePatient('surgicalPosition', e.target.value)}
                    className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600 cursor-pointer"
                  >
                    {SURGICAL_POSITIONS.map((pos) => (
                      <option key={pos} value={pos}>
                        {pos}
                      </option>
                    ))}
                    {data.patient.surgicalPosition &&
                      !SURGICAL_POSITIONS.includes(data.patient.surgicalPosition) && (
                        <option value={data.patient.surgicalPosition}>
                          {data.patient.surgicalPosition}
                        </option>
                      )}
                  </select>
                </div>
              </div>
            </div>

            <div className="col-span-6 p-1.5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <span className="text-[11px] font-medium text-slate-800">术前特殊情况:</span>
                <button
                  type="button"
                  onClick={() => setPreopTemplateOpen((v) => !v)}
                  className="no-print rounded border border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="按常见术前特殊情况勾选，自动生成标准描述"
                >
                  {preopTemplateOpen ? '收起选项' : `选择模板（${preopSelectedKeys.length}）`}
                </button>
              </div>
              {preopTemplateOpen && (
                <div className="no-print rounded-md border border-slate-200 bg-slate-50 p-1.5 mb-1">
                  <div className="grid grid-cols-3 gap-x-1 gap-y-0.5 text-[10px] text-slate-700">
                    {PREOP_SPECIAL_OPTIONS.map((o) => (
                      <label key={o.key} className="flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={preopSelectedKeys.includes(o.key)}
                          onChange={() => togglePreopOption(o.key)}
                          className="accent-slate-900"
                        />
                        <span className="truncate" title={o.text}>
                          {o.label}
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-[9px] text-slate-400">
                      勾选后自动生成描述，可直接在下方文本框修改
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPreopSelectedKeys([]);
                        updatePatient('specialNotes', '');
                      }}
                      className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-white cursor-pointer"
                    >
                      清空
                    </button>
                  </div>
                </div>
              )}
              <textarea
                value={data.patient.specialNotes}
                onChange={(e) => updatePatient('specialNotes', e.target.value)}
                placeholder="填写术前特殊情况、困难气道评估、过敏史等..."
                className="w-full flex-1 min-h-[56px] resize-none bg-transparent text-[11px] leading-snug focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="no-print border-x-[1.5px] border-b border-slate-900 bg-slate-50/70 flex items-center gap-2 px-2 py-1 text-[11px] text-slate-600">
          <label className="inline-flex items-center gap-1.5">
            <span className="font-medium text-slate-700">开始时间</span>
            <input
              type="time"
              value={data.timeline.startTime}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  timeline: { ...prev.timeline, startTime: e.target.value },
                }))
              }
              className="border border-slate-300 rounded px-1 py-0 text-[11px] bg-white"
            />
            <button
              type="button"
              onClick={handleSyncStartTimeToNow}
              title="同步为系统当前时间"
              className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] text-slate-600 hover:border-teal-500 hover:text-teal-700"
            >
              <Clock size={11} />
              现在
            </button>
          </label>
          <span className="text-slate-500">标尺上的实际时刻按此时间推算</span>
        </div>

        <TimelineChart
          pageIndex={pi}
          startTime={data.timeline.startTime}
          timeline={data.timeline}
          bolusMedications={bolusMedications}
          isActivePage={isActive}
          onGridClickMinute={handleGridClickMinute}
          onUpdateMedications={(nextMedications) => {
            onChange((prev) => ({
              ...prev,
              timeline: { ...prev.timeline, medications: nextMedications },
            }));
          }}
          onUpdateFluids={(nextFluids) => {
            onChange((prev) => ({
              ...prev,
              timeline: { ...prev.timeline, fluids: nextFluids },
            }));
          }}
          onUpdateCustomMonitors={(nextCustomMonitors) => {
            onChange((prev) => ({
              ...prev,
              timeline: { ...prev.timeline, customMonitors: nextCustomMonitors },
            }));
          }}
          onNotify={onNotify}
          onSegmentDrawn={handleSegmentDrawn}
          onSegmentClick={handleSegmentClick}
          onRangePreview={handleRangePreview}
          onTreatmentSeqClick={handleTreatmentSeqClick}
          onExistingSeqClick={handleExistingSeqClick}
          onMoveTreatmentSeq={handleMoveTreatmentSeq}
          onOpMarkClick={handleOpMarkClick}
          onExistingOpClick={handleExistingOpClick}
          onMoveOp={handleMoveOp}
          onRemarkSeqClick={handleRemarkSeqClick}
          onOutputJump={handleOutputJump}
          onOutputLabelClick={handleOutputLabelClick}
          onPlaceVitalMarker={handlePlaceVitalMarker}
          onPlaceEventMarker={handlePlaceEventMarker}
          onPlaceVentRange={handlePlaceVentRange}
          onResizeVentRange={handleResizeVentRange}
          onMoveVentFrequency={handleMoveVentFrequency}
          onDeleteVentRange={handleDeleteVentRange}
          onCommitVitalMarkers={handleCommitVitalMarkers}
          onVitalSymbolClick={handleVitalSymbolClick}
          onMoveVitalSymbol={handleMoveVitalSymbol}
        />

        <SummaryBar
          timeline={data.timeline}
          weightKg={data.patient.weightKg}
          drugList={drugLibrary}
          freshGasFlowText={
            isSevoflurane(medForm.name) ? medForm.concentration : undefined
          }
        />

        <div className="print-flat-sides border-[1.5px] border-slate-900 text-xs sm:text-[12.5px]">
          <div className="grid grid-cols-12 border-b border-slate-800 px-2 py-1.5 gap-2">
            <div className="col-span-6 flex items-center">
              <span className="shrink-0 font-medium">手术方式</span>
              <input
                type="text"
                value={data.footer.actualSurgery}
                onChange={(e) => updateFooter('actualSurgery', e.target.value)}
                className="flex-1 border-b border-slate-700 ml-1.5 px-1 bg-transparent focus:outline-none focus:border-teal-600"
              />
            </div>
            <div className="col-span-6 flex items-center">
              <span className="shrink-0 font-medium">麻醉方式</span>
              <input
                type="text"
                value={data.footer.anesthesiaMethod}
                onChange={(e) => updateFooter('anesthesiaMethod', e.target.value)}
                className="flex-1 border-b border-slate-700 ml-1.5 px-1 bg-transparent focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="print-staff-block px-2 py-2 space-y-1.5">
            <div className="print-staff-row flex items-center justify-between gap-1.5 whitespace-nowrap">
              <div className="print-staff-group flex items-center gap-1">
                <span className="shrink-0">手术医师</span>
                {renderStaffInput('surgeon', 'surgeon', surgeonRef, surgeon2Ref, [data.footer.surgeon2, data.footer.surgeon3].filter(Boolean))}
                {renderStaffInput('surgeon2', 'surgeon', surgeon2Ref, surgeon3Ref, [data.footer.surgeon, data.footer.surgeon3].filter(Boolean))}
                {renderStaffInput('surgeon3', 'surgeon', surgeon3Ref, anesthesiologistRef, [data.footer.surgeon, data.footer.surgeon2].filter(Boolean))}
              </div>
              <div className="print-staff-group flex items-center gap-1">
                <span className="shrink-0">麻醉医师</span>
                {renderStaffInput('anesthesiologist', 'anesthesiologist', anesthesiologistRef, anesthesiologist2Ref, [data.footer.anesthesiologist2].filter(Boolean))}
                {renderStaffInput('anesthesiologist2', 'anesthesiologist', anesthesiologist2Ref, anesthesiaNurseRef, [data.footer.anesthesiologist].filter(Boolean))}
              </div>
              <div className="print-staff-group flex items-center gap-1">
                <span className="shrink-0">麻醉护士</span>
                {renderStaffInput('anesthesiaNurse', 'anesthesiaNurse', anesthesiaNurseRef, scrubNurseRef)}
              </div>
              <div className="print-staff-group flex items-center gap-1">
                <span className="shrink-0">器械护士</span>
                {renderStaffInput('scrubNurse', 'orNurse', scrubNurseRef, circulatingNurseRef, [data.footer.circulatingNurse].filter(Boolean))}
              </div>
              <div className="print-staff-group flex items-center gap-1">
                <span className="shrink-0">巡回护士</span>
                {renderStaffInput('circulatingNurse', 'orNurse', circulatingNurseRef, null, [data.footer.scrubNurse].filter(Boolean))}
              </div>
            </div>

            <div className="no-print flex items-center justify-end gap-2 pt-0.5 text-[11px] text-slate-500">
              <span>支持输入拼音首字母或姓名自动联想</span>
              <button
                type="button"
                onClick={() => openStaffModalWithRole('anesthesiologist')}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-teal-700 hover:bg-teal-50 cursor-pointer"
              >
                <Users className="h-3 w-3" />
                维护人员库 ({staffLibrary.length})
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-5 items-start">
      <div className="mr-[636px] overflow-x-auto space-y-6 xl:mr-0 print:mr-0">
        {(printAll ? Array.from({ length: pageCount }, (_, i) => i) : [curPage]).map((pi) =>
          renderSheet(pi)
        )}
      </div>

      {drawerOpen && !printAll && (
        <aside
          onMouseOver={(e) => {
            const el = e.target as HTMLElement;
            const tag = el.tagName;
            if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
            // 药名联想框不参与悬停自动聚焦：否则画布跳转后面板一出现/鼠标掠过就会弹出药品库
            if (el.closest('[data-drug-autocomplete]')) return;
            if (document.activeElement === el) return;
            if (el.hasAttribute('disabled') || el.hasAttribute('readonly')) return;
            const skipTypes = ['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'hidden'];
            if (tag === 'INPUT' && skipTypes.includes((el as HTMLInputElement).type)) return;
            el.focus();
          }}
          className="no-print fixed right-4 top-24 z-40 w-[600px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-7rem)] overflow-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-4 shadow-xl space-y-4 xl:left-[calc(50%+151px)] xl:right-auto 2xl:left-[calc(50%+231px)]"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <span className="text-sm font-bold text-slate-800">录入面板</span>
            <span className="text-[11px] text-slate-500">
              本页 {curWs}~{curWe} min
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium">
            {(
              [
                ['vitals', '体征', Activity],
                ['meds', '用药', Syringe],
                ['fluids', '出入量', Droplets],
                ['events', '标记', Flag],
              ] as const
            ).map(([tabKey, label, Icon]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`py-1.5 rounded-md flex items-center justify-center gap-1 cursor-pointer transition ${
                  activeTab === tabKey
                    ? 'bg-white text-teal-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'vitals' && (
            <div className="space-y-3">
              <form onSubmit={handleSaveVital} noValidate className="space-y-2.5 text-xs">
                {vitalForm.bpFromMap ? (
                  <div className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-1.5 text-[11px] leading-relaxed text-teal-800">
                    本次平均动脉压 {vitalForm.map} mmHg 为录入值，收缩压 / 舒张压按内置公式反推且只读；
                    未录心率时按前一次心率推算，补录后自动重算并调整画布位置。
                    点击收缩压或舒张压框可切回血压录入模式。
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] leading-relaxed text-slate-600">
                    平均动脉压由收缩压 / 舒张压实时计算（(SBP + 2×DBP) / 3），只读；
                    点击平均动脉压框可切换为直接录入平均压并反推血压。
                  </div>
                )}
                {/* 第一排：记录时间 + 收缩压 / 舒张压 / 平均动脉压（输入后反推收缩/舒张压）+ 常规监测四项（每 5min 自动记录） */}
                <div className="grid grid-cols-[1.25fr_repeat(6,minmax(0,1fr))] gap-1.5">
                  <label className="block">
                    <span className="text-[10px] text-slate-600 whitespace-nowrap">记录时间</span>
                    <input
                      type="number"
                      min={0}
                      max={MAX_MINUTES}
                      step={shiftHeld ? 1 : 5}
                      value={vitalForm.min}
                      onChange={(e) => updateVitalField('min', e.target.value)}
                      onBlur={(e) => {
                        // 记录时间按分钟保存：失焦时只钳制为 0~MAX 的整数，不吸附到 5 的倍数
                        const raw = e.target.value.trim();
                        if (raw === '') return;
                        const n = Number(raw);
                        if (!Number.isFinite(n)) return;
                        const clamped = Math.max(0, Math.min(MAX_MINUTES, Math.round(n)));
                        if (String(clamped) !== raw) updateVitalField('min', String(clamped));
                      }}
                      aria-label="记录时间"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-1.5 py-1.5 focus:outline-none focus:border-teal-600"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 whitespace-nowrap">收缩压</span>
                    <input
                      type="number"
                      min={20}
                      max={BP_VALUE_MAX}
                      step={shiftHeld ? 1 : 5}
                      ref={(el) => { vitalInputRefs.current.sbp = el; }}
                      value={vitalForm.sbp}
                      readOnly={vitalForm.bpFromMap === true}
                      onClick={enterBpMode}
                      onChange={(e) => updateVitalField('sbp', e.target.value)}
                      onKeyDown={handleVitalEnter('sbp')}
                      aria-label="收缩压"
                      className={
                        'mt-1 w-full rounded-lg border px-1.5 py-1.5 focus:outline-none ' +
                        (vitalForm.bpFromMap === true
                          ? 'border-slate-200 bg-slate-50 text-slate-700 cursor-pointer focus:border-teal-600'
                          : 'border-slate-300 focus:border-teal-600')
                      }
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 whitespace-nowrap">舒张压</span>
                    <input
                      type="number"
                      min={20}
                      max={BP_VALUE_MAX}
                      step={shiftHeld ? 1 : 5}
                      ref={(el) => { vitalInputRefs.current.dbp = el; }}
                      value={vitalForm.dbp}
                      readOnly={vitalForm.bpFromMap === true}
                      onClick={enterBpMode}
                      onChange={(e) => updateVitalField('dbp', e.target.value)}
                      onKeyDown={handleVitalEnter('dbp')}
                      className={
                        'mt-1 w-full rounded-lg border px-1.5 py-1.5 focus:outline-none ' +
                        (vitalForm.bpFromMap === true
                          ? 'border-slate-200 bg-slate-50 text-slate-700 cursor-pointer focus:border-teal-600'
                          : 'border-slate-300 focus:border-teal-600')
                      }
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 whitespace-nowrap">平均动脉压</span>
                    <input
                      type="number"
                      min={20}
                      max={BP_VALUE_MAX}
                      step={shiftHeld ? 1 : 5}
                      ref={(el) => { vitalInputRefs.current.map = el; }}
                      value={vitalForm.map}
                      readOnly={!vitalForm.bpFromMap}
                      onClick={enterMapMode}
                      onChange={(e) => updateMapField(e.target.value)}
                      onKeyDown={handleVitalEnter('map')}
                      title={
                        vitalForm.bpFromMap
                          ? '录入平均动脉压后自动反推收缩压/舒张压（只读）'
                          : '由收缩压/舒张压按公式实时计算（只读）；点击可切换为平均压录入'
                      }
                      aria-label="平均动脉压"
                      className={
                        'mt-1 w-full rounded-lg border px-1.5 py-1.5 focus:outline-none ' +
                        (vitalForm.bpFromMap
                          ? 'border-teal-400 bg-teal-50 text-teal-800 focus:border-teal-600'
                          : 'border-slate-200 bg-slate-50 text-slate-700 cursor-pointer focus:border-teal-600')
                      }
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 whitespace-nowrap">脉搏</span>
                    <input
                      type="number"
                      min={20}
                      max={BP_VALUE_MAX}
                      step={shiftHeld ? 1 : 5}
                      ref={(el) => { vitalInputRefs.current.hr = el; }}
                      value={vitalForm.hr}
                      onChange={(e) => updateVitalField('hr', e.target.value)}
                      onKeyDown={handleVitalEnter('hr')}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-1.5 py-1.5 focus:outline-none focus:border-teal-600"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 whitespace-nowrap">
                      呼吸
                      {activeVentAtVitalMin && (
                        <span className="ml-1 text-[9px] text-teal-700 font-medium">机械通气</span>
                      )}
                    </span>
                    <input
                      type="number"
                      min={RESP_RATE_MIN}
                      max={RESP_RATE_MAX}
                      step={1}
                      ref={(el) => { vitalInputRefs.current.respRate = el; }}
                      value={
                        activeVentAtVitalMin
                          ? String(activeVentAtVitalMin.frequency)
                          : vitalForm.respRate
                      }
                      readOnly={Boolean(activeVentAtVitalMin)}
                      onChange={(e) => updateVitalField('respRate', e.target.value)}
                      onKeyDown={handleVitalEnter('respRate')}
                      onBlur={(e) => {
                        // 机械通气频率为派生展示值，不参与自主呼吸取整与回填
                        if (activeVentAtVitalMin) return;
                        const raw = e.target.value;
                        if (raw === '') return;
                        const n = Math.round(Number(raw));
                        if (!Number.isFinite(n)) return;
                        const rate = Math.max(RESP_RATE_MIN, Math.min(RESP_RATE_MAX, n));
                        if (String(rate) !== raw) updateVitalField('respRate', String(rate));
                      }}
                      aria-label="呼吸"
                      title={
                        activeVentAtVitalMin
                          ? `${activeVentAtVitalMin.startMin}–${activeVentAtVitalMin.endMin} min 机械通气，呼吸频率由通气标记提供，不可手动修改`
                          : undefined
                      }
                      className={
                        'mt-1 w-full rounded-lg border px-1.5 py-1.5 focus:outline-none ' +
                        (activeVentAtVitalMin
                          ? 'border-teal-400 bg-teal-50 text-teal-800 cursor-not-allowed [appearance:textfield]'
                          : 'border-slate-300 focus:border-teal-600')
                      }
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-600 whitespace-nowrap">SPO<span className="text-[0.7em] align-sub leading-none">2</span>(%)</span>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      step={1}
                      ref={(el) => { vitalInputRefs.current.spo2 = el; }}
                      value={vitalForm.spo2}
                      onChange={(e) => updateVitalField('spo2', e.target.value)}
                      onKeyDown={handleVitalEnter('spo2')}
                      aria-label="SPO2"
                      className={intervalInputClass}
                    />
                  </label>
                </div>

                {/* 第二排：插管后每 15min 自动记录一组的呼吸/镇静/体温项（六项压成一排） */}
                <div className="grid grid-cols-6 gap-1.5">
                  <label className="block">
                    <span className={intervalLabelClass}>ETCO<span className="text-[0.7em] align-sub leading-none">2</span>(mmHg)</span>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      step={1}
                      ref={(el) => { vitalInputRefs.current.etco2 = el; }}
                      value={vitalForm.etco2}
                      onChange={(e) => updateVitalField('etco2', e.target.value)}
                      onKeyDown={handleVitalEnter('etco2')}
                      aria-label="ETCO2"
                      className={intervalInputClass}
                    />
                  </label>
                  <label className="block">
                    <span className={intervalLabelClass}>麻醉深度监测(BIS)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      ref={(el) => { vitalInputRefs.current.bis = el; }}
                      value={vitalForm.bis}
                      onChange={(e) => updateVitalField('bis', e.target.value)}
                      onKeyDown={handleVitalEnter('bis')}
                      aria-label="麻醉深度监测(BIS)"
                      className={intervalInputClass}
                    />
                  </label>
                  <label className="block">
                    <span className={intervalLabelClass}>潮气量(ml)</span>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      step={25}
                      ref={(el) => { vitalInputRefs.current.tidalVolume = el; }}
                      value={vitalForm.tidalVolume}
                      onChange={(e) => updateVitalField('tidalVolume', e.target.value)}
                      onKeyDown={handleVitalEnter('tidalVolume')}
                      aria-label="潮气量"
                      className={intervalInputClass}
                    />
                  </label>
                  <label className="block">
                    <span className={intervalLabelClass}>气道压(cmH<span className="text-[0.7em] align-sub leading-none">2</span>O)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      
                      ref={(el) => { vitalInputRefs.current.airwayPressure = el; }}
                      value={vitalForm.airwayPressure}
                      onChange={(e) => updateVitalField('airwayPressure', e.target.value)}
                      onKeyDown={handleVitalEnter('airwayPressure')}
                      aria-label="气道压"
                      className={intervalInputClass}
                    />
                  </label>
                  <label className="block">
                    <span className={intervalLabelClass}>PEEP(cmH<span className="text-[0.7em] align-sub leading-none">2</span>O)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      
                      ref={(el) => { vitalInputRefs.current.peep = el; }}
                      value={vitalForm.peep}
                      onChange={(e) => updateVitalField('peep', e.target.value)}
                      onKeyDown={handleVitalEnter('peep')}
                      aria-label="PEEP"
                      className={intervalInputClass}
                    />
                  </label>
                  <label className="block">
                    <span className={intervalLabelClass}>体温(℃)</span>
                    <input
                      type="number"
                      min={12}
                      max={40}
                      step={0.5}
                      ref={(el) => { vitalInputRefs.current.temp = el; }}
                      value={vitalForm.temp}
                      onChange={(e) => updateVitalField('temp', e.target.value)}
                      onKeyDown={handleVitalEnter('temp')}
                      aria-label="体温"
                      className={intervalInputClass}
                    />
                  </label>
                </div>

                {/* 自定义监测行（PEEP 下方两行空白监测行）：名称与画布同步，数值写入当前记录时间 */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-600">
                      自定义监测项目（PEEP 下方两行）
                    </span>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">
                      写入时间：
                      {(() => {
                        const p = parseMinute(vitalForm.min);
                        return p === null ? '—' : `${snapVitalMinute(p)} min`;
                      })()}
                    </span>
                  </div>
                  {[0, 1].map((slot) => (
                    <div
                      key={slot}
                      className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)_auto] items-center gap-1"
                    >
                      <input
                        type="text"
                        value={customMonitors[slot]?.name ?? ''}
                        onChange={(e) => updateCustomMonitorName(slot, e.target.value)}
                        placeholder={`项目${slot + 1}名称`}
                        aria-label={`自定义监测项目${slot + 1}名称`}
                        className="w-full rounded-md border border-slate-300 px-1.5 py-1 text-[11px] focus:outline-none focus:border-teal-600"
                      />
                      <input
                        type="text"
                        value={customValueDrafts[slot]}
                        onChange={(e) =>
                          setCustomValueDrafts(
                            (prev) =>
                              prev.map((v, i) =>
                                i === slot ? e.target.value : v
                              ) as [string, string]
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            writeCustomMonitorValue(slot);
                          }
                        }}
                        placeholder="数值"
                        aria-label={`自定义监测项目${slot + 1}数值`}
                        className="w-full rounded-md border border-slate-300 px-1.5 py-1 text-[11px] focus:outline-none focus:border-teal-600"
                      />
                      <button
                        type="button"
                        onClick={() => writeCustomMonitorValue(slot)}
                        className="rounded-md bg-teal-600 hover:bg-teal-700 px-2 py-1 text-[11px] font-medium text-white cursor-pointer"
                      >
                        写入
                      </button>
                    </div>
                  ))}
                  <p className="text-[10px] text-slate-400 leading-snug">
                    也可直接在画布左侧空白行点击输入名称、点击行内格子输入数值；数值留空写入可清除该时间点。
                  </p>
                </div>

                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <Plus className="w-4 h-4" />
                  添加 / 更新该时间点体征
                </button>
                {vitalErrors.length > 0 && (
                  <ul
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700 space-y-0.5"
                  >
                    {vitalErrors.map((msg) => (
                      <li key={msg}>{msg}</li>
                    ))}
                  </ul>
                )}
              </form>

              <div className="border-t border-slate-100 pt-2.5">
                <div className="text-xs font-semibold text-slate-700 mb-1.5">
                  已描记时间点 ({vitalRecordList.length})
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                  {vitalRecordList.map(({ key, min, vital: v, respRate, vent }) => (
                    <div
                      key={key}
                      className="flex items-center justify-between text-[11px] bg-slate-50 border border-slate-200/80 rounded-md px-2 py-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (vent) {
                            // 机械通气：与画布落点同一回填口径，呼吸框由通气标记提供 f（只读）
                            syncVitalFormToVent(vent);
                          } else {
                            setVitalForm(
                              withFirstRecordDefaults(
                                {
                                  ...(v ? vitalToForm(v) : blankVitalFormAt(min, false)),
                                  respRate: respRateAt(min),
                                },
                                min,
                                data.timeline.vitals
                              )
                            );
                            vitalSyncMinRef.current = min;
                          }
                          setVitalErrors([]);
                          if (!inWindow(min, curWs, curWe)) {
                            onGoToPage(Math.min(pageCount - 1, Math.floor(min / PAGE_MINUTES)));
                          }
                        }}
                        className="text-left hover:text-teal-700 font-mono cursor-pointer"
                      >
                        <strong className="text-slate-900">{min}m</strong> (
                        {formatOffsetClock(data.timeline.startTime, min)})
                        {v
                          ? ` · BP ${v.sbp ?? '-'}/${v.dbp ?? '-'} · HR ${v.hr ?? '-'}${intervalVitalSummary(v)}`
                          : ''}
                        {respRate != null ? ` · 呼吸 ${respRate} 次/分` : ''}
                        {vent
                          ? ` · 机械通气 f=${vent.frequency} 次/分（${
                              vent.startMin === vent.endMin
                                ? `${vent.startMin} min`
                                : `${vent.startMin}–${vent.endMin} min`
                            }）`
                          : ''}
                      </button>
                      {(vent || storedVitalMins.has(min) || respRate != null) && (
                        <button
                          type="button"
                          onClick={() =>
                            vent ? handleDeleteVentRange({ id: vent.id }) : handleDeleteVital(min)
                          }
                          className="text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer"
                          title={vent ? '删除该机械通气标记' : '删除该点'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'meds' && (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200/80 px-2.5 py-1.5 text-[11px]">
                <span className="text-slate-600">
                  常用药库：<strong>{drugLibrary.length}</strong> 项
                  {customDrugs.length > 0 ? `（含自定义 ${customDrugs.length} 项）` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => setDrugLibraryOpen(true)}
                  className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                >
                  <Pill className="w-3.5 h-3.5" />
                  管理药库
                </button>
              </div>

              <form onSubmit={handleAddMed} className="space-y-2.5">
                {/* 第一行：药品名称 / 药物浓度 / 给药方式，标签后紧跟输入框。
                    麻醉诱导时前两格留空，但「给药方式」下拉必须始终可见，否则无法切回其他类型。 */}
                <div
                  className={`grid gap-2 items-end ${hideMedConcentration ? 'grid-cols-2' : 'grid-cols-3'}`}
                >
                  {medForm.type === 'induction' ? (
                    <>
                      <div />
                      {!hideMedConcentration && <div />}
                    </>
                  ) : (
                    <>
                      <label className="flex items-center gap-1.5">
                        <span className="w-14 shrink-0 text-slate-600">药品名称</span>
                        <div className="flex min-w-0 flex-1 items-center rounded-lg border border-slate-300 focus-within:border-teal-600">
                          <DrugAutocompleteInput
                            inputRef={medNameRef}
                            value={medForm.name}
                            onChange={(val) => {
                              // 直接输入药名时也要按药库识别吸入药（七氟烷 / 氧气吸入），
                              // 自动把给药方式切到「吸入」，避免停留在持续泵注导致单位/标签错误。
                              // 药名与药库完全匹配时同步默认浓度：新加入的按体重算泵速规则
                              // 依赖浓度，手输药名不能沿用上一味药的浓度算出错误泵速。
                              const matchedPreset = drugLibrary.find(
                                (d) =>
                                  d.name.trim().toLowerCase() === val.trim().toLowerCase() &&
                                  d.defaultConcentration
                              );
                              setMedForm((prev) => ({
                                ...prev,
                                name: val,
                                ...(matchedPreset
                                  ? { concentration: matchedPreset.defaultConcentration }
                                  : {}),
                                ...(isInhalationRouteDrug(val)
                                  ? { type: 'inhalation' as const, route: '吸入' }
                                  : {}),
                              }));
                              setSelectedMedDrug(null);
                            }}
                            onSelectDrug={handleSelectPresetDrug}
                            onAfterSelect={() => focusInputSoon(medDoseRef.current, true)}
                            drugs={drugLibrary}
                            scope="medication"
                            suppressAutoOpenSignal={medNameSuppressSignal}
                            showAllOnFocus
                            placeholder="药名 / 首字母 / 商品名"
                            className="w-full min-w-0 rounded-none border-0 px-2 py-1.5 outline-none focus:border-0"
                          />
                        </div>
                      </label>
                      {!hideMedConcentration && (
                        <div>
                          <label className="flex items-center gap-1.5">
                            <span
                              className={`shrink-0 text-slate-600 ${isFreshGasFlowMed ? 'w-20' : 'w-14'}`}
                            >
                              {isFreshGasFlowMed ? '新鲜气体流量' : '药物浓度'}
                            </span>
                            {isFreshGasFlowMed ? (
                              <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-slate-300 focus-within:border-teal-600">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    // 只显示合法 L/min 流量的数值部分。历史脏数据（如区间浓度 1%~3%）
                                    // 不再被 splitDoseText 截成「1」造成「已填流量」的假象，而是显示为空，
                                    // 逼用户重新输入数值，配合确认时的校验从源头阻止脏数据。
                                    parseFreshFlowMlMin(medForm.concentration) !== null
                                      ? splitDoseText(medForm.concentration).value
                                      : ''
                                  }
                                  onChange={(e) => {
                                    const nextValue = e.target.value.replace(/[^\d.]/g, '');
                                    const flowText = nextValue ? `${nextValue} L/min` : '';
                                    setMedForm((prev) => ({
                                      ...prev,
                                      concentration: flowText,
                                    }));
                                    // 新鲜气体流量是整单全局设定：边录边写入整单，随自动保存落库，
                                    // 刷新/换药名后汇总仍能从整单读到，不依赖易失的面板草稿。
                                    onChange((prev) => ({
                                      ...prev,
                                      timeline: { ...prev.timeline, freshGasFlowText: flowText },
                                    }));
                                  }}
                                  placeholder="如 5"
                                  title="新鲜气体流量，用于计算七氟烷液态消耗量（1mL 液态 ≈ 168mL 气态）"
                                  className="min-w-0 flex-1 px-2 py-1.5 text-[12px] outline-none"
                                />
                                <span
                                  title="单位固定为 L/min"
                                  className="shrink-0 select-none border-l border-slate-200 bg-slate-50 px-1.5 py-1.5 text-[10px] text-slate-500"
                                >
                                  L/min
                                </span>
                              </div>
                            ) : concentrationOptions.length > 0 ? (
                              <select
                                value={concentrationSelectValue}
                                onChange={(e) =>
                                  setMedForm((prev) => ({
                                    ...prev,
                                    concentration: e.target.value,
                                  }))
                                }
                                title="选择常用药物浓度，或显示配置卡算出的当前浓度"
                                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[12px] outline-none focus:border-teal-600"
                              >
                                {concentrationSelectOptions.map((option, idx) => (
                                  <option key={`${option}-${idx}`} value={option}>
                                    {option}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-slate-300 focus-within:border-teal-600">
                                <input
                                  type="text"
                                  readOnly
                                  value={concentrationDisplayValue}
                                  placeholder="—"
                                  title="药物浓度由药品或配置自动带出，不可手动修改"
                                  className="min-w-0 flex-1 cursor-default bg-slate-50/60 px-2 py-1.5 outline-none"
                                />
                                <span
                                  title="单位由药品带出，不可修改或删除"
                                  className="shrink-0 select-none border-l border-slate-200 bg-slate-50 px-1.5 py-1.5 text-[10px] text-slate-500"
                                >
                                  {medConcentrationUnit || '—'}
                                </span>
                              </div>
                            )}
                          </label>
                        </div>
                      )}
                    </>
                  )}
                  <label className="flex items-center gap-1.5">
                    <span className="w-14 shrink-0 text-slate-600">给药方式</span>
                    <select
                      value={usesInhalationAgent ? 'inhalation' : medForm.type}
                      onChange={(e) => {
                        const nextType = e.target.value as
                          | 'continuous'
                          | 'bolus'
                          | 'induction'
                          | 'inhalation';
                        setMedError('');
                        setMedForm((prev) => ({
                          ...prev,
                          type: nextType,
                          doseText: retypeDoseText(prev.doseText, nextType),
                        }));
                      }}
                      className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 bg-white focus:outline-none focus:border-teal-600"
                    >
                      <option value="continuous">持续泵注</option>
                      <option value="inhalation">吸入</option>
                      <option value="bolus">单次用药</option>
                      <option value="induction">麻醉诱导</option>
                    </select>
                  </label>
                </div>

                {/* 第二行仅单次用药保留：持续泵注/吸入的速率与起止时间已在下方「持续泵注时段」
                    统一录入，目标剂量移到配置换算卡，避免与时段区第一行完全重复。 */}
                {medForm.type === 'bolus' && (
                  <div className="grid grid-cols-3 gap-2 items-end">
                    <label className="flex items-center gap-1.5">
                      <span className="w-14 shrink-0 text-slate-600">用药剂量</span>
                      <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-slate-300 focus-within:border-teal-600">
                        <input
                          ref={medDoseRef}
                          type="text"
                          inputMode="decimal"
                          value={splitDoseText(medForm.doseText).value}
                          onChange={(e) => {
                            const unit = medDoseUnit;
                            const nextValue = e.target.value.replace(/[^\d.]/g, '');
                            setMedForm({
                              ...medForm,
                              doseText: `${nextValue}${unit ? ` ${unit}` : ''}`,
                            });
                          }}
                          placeholder="数值"
                          className="min-w-0 flex-1 px-2 py-1.5 outline-none"
                        />
                        <span
                          title="单位由给药方式与药品带出，不可修改或删除"
                          className="shrink-0 select-none border-l border-slate-200 bg-slate-50 px-1.5 py-1.5 text-[10px] text-slate-500"
                        >
                          {medDoseUnit || '—'}
                        </span>
                      </div>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span className="w-14 shrink-0 text-slate-600">给药时间</span>
                      <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-slate-300 focus-within:border-teal-600">
                        <input
                          type="number"
                          min={0}
                          max={MAX_MINUTES}
                          value={medForm.atMin}
                          onChange={(e) => setMedForm({ ...medForm, atMin: e.target.value })}
                          className="min-w-0 flex-1 px-2 py-1.5 outline-none"
                        />
                        <span className="shrink-0 select-none border-l border-slate-200 bg-slate-50 px-1.5 py-1.5 text-[10px] text-slate-500">min</span>
                      </div>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <span className="w-14 shrink-0 text-slate-600">用药途径</span>
                      <input
                        type="text"
                        value={medForm.route}
                        onChange={(e) => setMedForm({ ...medForm, route: e.target.value })}
                        placeholder="如：i.v."
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5"
                      />
                    </label>
                  </div>
                )}

                {/* 统一配置换算卡：全部持续泵注药共用（两阶段方案保持独立两行式面板） */}
                {medForm.type === 'continuous' && configRule && !isTwoPhaseInfusion && (
                  <InfusionConfigCalculator
                    key={configRule.id}
                    rule={configRule}
                    weightKg={patientWeightText}
                    concentration={medForm.concentration}
                    targetDose={configTargetDose}
                    onTargetDoseChange={setConfigTargetDose}
                    activeSegmentLabel={`第 ${safeConfigSegIndex + 1} 时段`}
                    onFillConcentration={(concentration) => {
                      // 有常用浓度候选的药（丙泊酚等）按候选单位写入，保持 mg/ml 展示与计算口径一致
                      setMedForm((prev) => ({
                        ...prev,
                        concentration: formatConcentration(
                          concentration,
                          optionUnit || 'μg/ml'
                        ),
                      }));
                    }}
                    onFillMainRate={(rate) => {
                      const value = formatRate(rate);
                      // 只重算当前编辑时段，不改写其他时段已确定的泵速
                      if (safeConfigSegIndex === 0) {
                        setMedForm((prev) => ({
                          ...prev,
                          doseText: ensureDoseUnit(value, '', 'continuous'),
                        }));
                      } else {
                        const id = extraSegRows[safeConfigSegIndex - 1]?.id;
                        if (id) {
                          setExtraSegRows((prev) =>
                            prev.map((r) =>
                              r.id === id
                                ? {
                                    ...r,
                                    doseText: `${value}${rateSegUnit ? ` ${rateSegUnit}` : ''}`,
                                  }
                                : r
                            )
                          );
                        }
                      }
                      // 自动填入不抢焦点：用户可能正在输入目标剂量
                    }}
                    onFillRate={(rate) => {
                      const value = formatRate(rate);
                      const id = appendSegRow(`${value}${rateSegUnit ? ` ${rateSegUnit}` : ''}`);
                      window.setTimeout(() => focusInputSoon(extraSegRefs.current[id], true), 0);
                    }}
                  />
                )}

                {medForm.type === 'induction' ? (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-700">
                        诱导药物明细（共 {medForm.inductionDrugs.length} 种，合并记入 1 个序号）
                      </span>
                      <button
                        type="button"
                        onClick={handleAddInductionDrug}
                        className="text-[11px] text-teal-700 hover:text-teal-800 font-medium cursor-pointer"
                      >
                        + 添加药物
                      </button>
                    </div>

                    <label className="block">
                      <span className="text-[11px] text-slate-600">给药途径</span>
                      <input
                        type="text"
                        value={medForm.inductionRoute}
                        onChange={(e) =>
                          setMedForm({ ...medForm, inductionRoute: e.target.value })
                        }
                        placeholder="i.v."
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </label>

                    <div className="space-y-1.5">
                      {medForm.inductionDrugs.map((drug, idx) => (
                        <div
                          key={drug.id}
                          className="rounded-md border border-slate-200 bg-white p-1.5"
                        >
                          <div className="grid grid-cols-12 gap-1.5 items-center">
                          <span className="col-span-1 text-[11px] font-mono text-slate-500 text-center">
                            {idx + 1}.
                          </span>
                          <div className="col-span-5">
                            <DrugAutocompleteInput
                              value={drug.name}
                              onChange={(val) =>
                                handleUpdateInductionDrug(drug.id, 'name', val)
                              }
                              onSelectDrug={(preset) =>
                                handleSelectInductionPresetDrug(drug.id, preset)
                              }
                              onAfterSelect={() =>
                                focusInputSoon(inductionDoseRefs.current[drug.id], true)
                              }
                              drugs={drugLibrary}
                              scope="medication"
                              placeholder="药名/首字母/商品名"
                              className="w-full rounded border border-slate-300 px-2 py-1 text-[11px] focus:outline-none focus:border-teal-600"
                            />
                          </div>
                          <div className="col-span-4 flex items-center rounded border border-slate-300 overflow-hidden">
                            <input
                              ref={(node) => {
                                inductionDoseRefs.current[drug.id] = node;
                              }}
                              type="text"
                              inputMode="decimal"
                              value={splitDoseText(drug.doseText).value}
                              onChange={(e) => {
                                const unit = splitDoseText(drug.doseText).unit;
                                const nextValue = e.target.value.replace(/[^\d.]/g, '');
                                handleUpdateInductionDrug(
                                  drug.id,
                                  'doseText',
                                  `${nextValue}${unit ? ` ${unit}` : ''}`
                                );
                              }}
                              onKeyDown={(e) => {
                                if (e.key !== 'Enter') return;
                                e.preventDefault();
                                const nextId = medForm.inductionDrugs[idx + 1]?.id;
                                if (nextId) {
                                  focusInputSoon(inductionDoseRefs.current[nextId], true);
                                } else {
                                  // 最后一个药品填完后回车，等同点击「确认」提交整条用药记录
                                  e.currentTarget.form?.requestSubmit();
                                }
                              }}
                              placeholder="剂量数值"
                              className="min-w-0 flex-1 px-2 py-1 text-[11px] outline-none"
                            />
                            <span
                              title="单位由药品固定，不可修改或删除"
                              className="shrink-0 bg-slate-50 border-l border-slate-200 px-1.5 py-1 text-[11px] text-slate-500 select-none"
                            >
                              {splitDoseText(drug.doseText).unit || '—'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveInductionDrug(drug.id)}
                            disabled={medForm.inductionDrugs.length <= 1}
                            title="移除该药物"
                            className="col-span-2 flex justify-center text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          </div>
                          <QuickDoseButtons
                            className="mt-1"
                            doses={selectedInductionDrugs[drug.id]?.commonDoses}
                            currentValue={drug.doseText}
                            onPick={(dose) =>
                              handleUpdateInductionDrug(drug.id, 'doseText', dose)
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : isTwoPhaseInfusion ? (
                  <div
                    className="space-y-2"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.preventDefault();
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 font-medium">用药方案</span>
                      <span className="text-right text-[10px] leading-tight text-slate-500">
                        首量 {loadingRule?.doseRangeText}，{loadingRule?.durationRange?.min}–{loadingRule?.durationRange?.max} 分钟；维持 {maintenanceRule?.doseRangeText}
                      </span>
                    </div>
                    {/* 首量行：剂量、时长、体重算泵速，起止时间独立提交。
                        点确定提交后整行转为灰色已提交态，但各输入仍保持可编辑，便于就地修正后再次确定 */}
                    <div
                      className={`overflow-x-auto rounded-lg border p-1.5 ${
                        loadingCommitted
                          ? 'border-slate-300 bg-slate-100/70'
                          : 'border-teal-200 bg-teal-50/60'
                      }`}
                    >
                      <div
                        className="grid min-w-[760px] items-end gap-1.5"
                        style={{ gridTemplateColumns: 'auto repeat(6, minmax(0, 1fr)) auto' }}
                      >
                        <span className="mb-0.5 shrink-0 rounded bg-teal-600 px-1.5 py-1 text-[10px] font-medium text-white">
                          首量
                        </span>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">剂量 ({loadingRule?.doseUnitText})</span>
                          <input
                            type="number"
                            min={0}
                            step="0.1"
                            value={twoPhaseDraft.loading.dose}
                            onChange={(e) =>
                              setTwoPhaseDraft((prev) => ({
                                ...prev,
                                loading: { ...prev.loading, dose: e.target.value },
                              }))
                            }
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1 py-1 text-[11px] outline-none"
                          />
                        </label>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">输注时长 (min)</span>
                          <input
                            type="number"
                            min={1}
                            value={twoPhaseDraft.loading.minutes}
                            onChange={(e) => {
                              const minutes = e.target.value;
                              setTwoPhaseDraft((prev) => ({
                                ...prev,
                                loading: { ...prev.loading, minutes },
                              }));
                              syncPendingLoadingEnd(medForm.startMin, minutes);
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1 py-1 text-[11px] outline-none"
                          />
                        </label>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">体重 (kg)</span>
                          <input
                            type="number"
                            readOnly
                            value={patientWeightText}
                            title="自动取自上方患者体重，请到患者信息处修改"
                            className="mt-0.5 w-full rounded border border-slate-300 bg-slate-50 px-1 py-1 text-[11px] text-slate-700 cursor-default outline-none"
                          />
                        </label>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">输注速度 (ml/h)</span>
                          <input
                            type="text"
                            readOnly
                            value={
                              loadingRateResult?.ok && loadingRateResult.rateMlH !== undefined
                                ? formatRate(loadingRateResult.rateMlH)
                                : ''
                            }
                            title="由剂量、输注时长、体重与药物浓度自动计算，不可手改"
                            className="mt-0.5 w-full rounded border border-slate-300 bg-slate-50 px-1 py-1 text-[11px] text-slate-700 cursor-default outline-none"
                          />
                        </label>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">开始时间 (min)</span>
                          <input
                            type="number"
                            min={0}
                            max={MAX_MINUTES}
                            value={medForm.startMin}
                            readOnly={firstSegRunning}
                            onChange={(e) => {
                              setMedForm((prev) => ({ ...prev, startMin: e.target.value }));
                              syncPendingLoadingEnd(e.target.value, twoPhaseDraft.loading.minutes);
                            }}
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1 py-1 text-[11px] outline-none"
                          />
                        </label>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">结束时间 (min)</span>
                          <input
                            type="text"
                            readOnly
                            value={medForm.endMin}
                            placeholder="确定后自动填入"
                            title="点首量「确定」后，按开始时间（系统时刻）+ 输注时长自动填入，无需手填"
                            className="mt-0.5 w-full rounded border border-slate-300 bg-slate-50 px-1 py-1 text-[11px] text-slate-700 cursor-default outline-none"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => commitTwoPhaseSegment('loading')}
                          className="mb-0.5 shrink-0 rounded bg-teal-600 px-2 py-1 text-[11px] font-medium text-white cursor-pointer hover:bg-teal-700"
                        >
                          确定
                        </button>
                      </div>
                    </div>
                    {/* 维持行：无输注时长，剂量与体重算泵速 */}
                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-1.5">
                      <div
                        className="grid min-w-[760px] items-end gap-1.5"
                        style={{ gridTemplateColumns: 'auto repeat(6, minmax(0, 1fr)) auto' }}
                      >
                        <span className="mb-0.5 shrink-0 rounded bg-teal-600 px-1.5 py-1 text-[10px] font-medium text-white">
                          维持
                        </span>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">剂量 ({maintenanceRule?.doseUnitText})</span>
                          <input
                            type="number"
                            min={0}
                            step="0.1"
                            value={twoPhaseDraft.maintenance.dose}
                            onChange={(e) =>
                              setTwoPhaseDraft((prev) => ({
                                ...prev,
                                maintenance: { ...prev.maintenance, dose: e.target.value },
                              }))
                            }
                            className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1 py-1 text-[11px] outline-none"
                          />
                        </label>
                        {/* 维持行没有输注时长，用空列占位，保证与首量行同列对齐 */}
                        <div aria-hidden="true" />
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">体重 (kg)</span>
                          <input
                            type="number"
                            readOnly
                            value={patientWeightText}
                            title="自动取自上方患者体重，请到患者信息处修改"
                            className="mt-0.5 w-full rounded border border-slate-300 bg-slate-50 px-1 py-1 text-[11px] text-slate-700 cursor-default outline-none"
                          />
                        </label>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">输注速度 (ml/h)</span>
                          <input
                            type="text"
                            readOnly
                            value={
                              maintenanceRateResult?.ok && maintenanceRateResult.rateMlH !== undefined
                                ? formatRate(maintenanceRateResult.rateMlH)
                                : ''
                            }
                            title="由剂量、体重与药物浓度自动计算，不可手改"
                            className="mt-0.5 w-full rounded border border-slate-300 bg-slate-50 px-1 py-1 text-[11px] text-slate-700 outline-none cursor-default"
                          />
                        </label>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">开始时间 (min)</span>
                          <input
                            type="text"
                            readOnly
                            value={maintenanceStartText}
                            title="由首量开始时间 + 输注时长自动计算，无需手填"
                            className="mt-0.5 w-full rounded border border-slate-300 bg-slate-50 px-1 py-1 text-[11px] text-slate-700 cursor-default outline-none"
                          />
                        </label>
                        <label className="block min-w-0">
                          <span className="whitespace-nowrap text-[9px] text-slate-600">结束时间 (min)</span>
                          <input
                            type="text"
                            readOnly
                            value={extraSegRows[0]?.endMin ?? ''}
                            placeholder={
                              extraSegRows[0]?.running === true
                                ? '点击填入结束时间'
                                : !extraSegRows[0]?.endMin
                                  ? '开始后点击填入'
                                  : ''
                            }
                            title={
                              extraSegRows[0]?.running === true
                                ? '输注结束时点击此框自动填入系统当前时刻，再按确定结束维持输液'
                                : '维持开始后，输注结束时点击此框填入系统时刻'
                            }
                            onClick={() => {
                              if (extraSegRows[0]?.running === true) fillMaintenanceEndFromClock();
                            }}
                            className={`mt-0.5 w-full rounded border px-1 py-1 text-[11px] outline-none ${
                              extraSegRows[0]?.running === true
                                ? 'border-teal-400 bg-teal-50 text-teal-800 cursor-pointer'
                                : 'border-slate-300 bg-white cursor-default'
                            }`}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => commitTwoPhaseSegment('maintenance')}
                          className="mb-0.5 shrink-0 rounded border border-teal-600 bg-teal-600 px-2 py-1 text-[10px] font-medium text-white cursor-pointer hover:bg-teal-700"
                        >
                          确定
                        </button>
                      </div>
                    </div>
                    {(!loadingRateResult?.ok || !maintenanceRateResult?.ok) && (
                      <div className="text-[10px] text-amber-700">
                        {!loadingRateResult?.ok && `首量：${loadingRateResult?.reason ?? '计算失败'}；`}
                        {!maintenanceRateResult?.ok && `维持：${maintenanceRateResult?.reason ?? '计算失败'}`}
                      </div>
                    )}
                  </div>
                ) : isTimedMedType(medForm.type) ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 font-medium">持续泵注时段</span>
                      {/* 配置换算卡的「添加时段」入口在卡片内；两阶段方案固定首量/维持两行 */}
                      {!isConfigContinuous && !isTwoPhaseInfusion && (
                        <button
                          type="button"
                          onClick={() => {
                            const id = appendSegRow();
                            window.setTimeout(() => focusInputSoon(extraSegRefs.current[id]), 0);
                          }}
                          className="rounded border border-teal-600 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-700 cursor-pointer hover:bg-teal-50"
                        >
                          + 添加时段
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {/* 第一时段：速率与起止时间直接在此录入；两阶段方案固定为首量行，不提供删除。
                          配置换算卡的药点击整行设为当前编辑时段，卡片目标剂量只作用于该段 */}
                      <div
                        onClick={isConfigContinuous ? () => setActiveConfigSegIndex(0) : undefined}
                        className={`grid ${
                          isOxygenInfusion
                            ? 'grid-cols-[1fr_1fr_1fr_1fr_auto]'
                            : isTwoPhaseInfusion
                              ? 'grid-cols-[1fr_1fr_1.3fr]'
                              : 'grid-cols-[1fr_1fr_1.3fr_auto]'
                        } gap-1.5 items-end rounded-lg border p-1.5 ${
                          isConfigContinuous && safeConfigSegIndex === 0
                            ? 'border-teal-500 bg-teal-50/70'
                            : 'border-slate-200 bg-slate-50'
                        } ${isConfigContinuous ? 'cursor-pointer' : ''}`}
                      >
                        <label className="block">
                          <span className="text-[10px] text-slate-500">
                            {isTwoPhaseInfusion ? '首量 · 开始 (min)' : '开始 (min)'}
                          </span>
                          <div className="mt-0.5 flex items-center rounded border border-slate-300 overflow-hidden">
                            <input
                              type="number"
                              min={0}
                              max={MAX_MINUTES}
                              ref={medStartRef}
                              value={medForm.startMin}
                              readOnly={firstSegRunning}
                              title={firstSegRunning ? '开始时已按系统时间自动换算，不可手改' : undefined}
                              onChange={(e) => setMedForm({ ...medForm, startMin: e.target.value })}
                              className={`min-w-0 flex-1 px-1.5 py-1 text-[11px] outline-none ${
                                firstSegRunning ? 'bg-slate-50 text-slate-600 cursor-default' : 'bg-white'
                              }`}
                            />
                            <button
                              type="button"
                              title="点击开始计时，开始时间取系统当前时刻"
                              disabled={firstSegRunning}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSegRunning(0, true);
                              }}
                              className="shrink-0 border-l border-slate-200 px-2 py-1 text-[10px] font-medium text-teal-700 bg-teal-50 enabled:cursor-pointer enabled:hover:bg-teal-100 disabled:opacity-40 disabled:cursor-default"
                            >
                              开始
                            </button>
                          </div>
                        </label>
                        <label className="block">
                          <span className="text-[10px] text-slate-500">结束 (min)</span>
                          <div className="mt-0.5 flex items-center rounded border border-slate-300 overflow-hidden">
                            <input
                              type="number"
                              min={0}
                              max={MAX_MINUTES}
                              value={medForm.endMin}
                              placeholder={firstSegRunning ? '进行中 · 可手填结束' : ''}
                              title={
                                firstSegRunning
                                  ? '可直接输入结束分钟，回车或失焦即封口并同步计时器；也可点「结束」取当前时间'
                                  : undefined
                              }
                              onChange={(e) => setMedForm({ ...medForm, endMin: e.target.value })}
                              onBlur={(e) => {
                                if (firstSegRunning) finishFirstSegManually(e.target.value);
                              }}
                              onKeyDown={(e) => {
                                if (firstSegRunning && e.key === 'Enter') e.currentTarget.blur();
                              }}
                              className="min-w-0 flex-1 px-1.5 py-1 text-[11px] outline-none bg-white"
                            />
                            <button
                              type="button"
                              title="点击结束计时，写入当前时间"
                              disabled={!firstSegRunning}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSegRunning(0, false);
                              }}
                              className="shrink-0 border-l border-slate-200 px-2 py-1 text-[10px] font-medium text-rose-700 bg-rose-50 enabled:cursor-pointer enabled:hover:bg-rose-100 disabled:opacity-40 disabled:cursor-default"
                            >
                              结束
                            </button>
                          </div>
                        </label>
                        <label className="block">
                          <span className="text-[10px] text-slate-500">{rateSegLabel}</span>
                          <div className="mt-0.5 flex items-center rounded border border-slate-300 bg-white overflow-hidden">
                            <input
                              ref={medDoseRef}
                              type="text"
                              inputMode="decimal"
                              title={
                                isConfigContinuous
                                  ? '输注速度由配置卡按体重、目标剂量和配置药量自动填入，也可直接手动修改；配置参数变化时会按新结果重算'
                                  : medForm.type === 'continuous' && activeRateRule && !isTwoPhaseInfusion
                                    ? '输注速度由常用剂量、患者体重与药物浓度自动计算，可手动覆盖'
                                    : undefined
                              }
                              value={splitDoseText(medForm.doseText).value}
                              onChange={(e) => {
                                const nextValue = e.target.value.replace(/[^\d.]/g, '');
                                setMedForm({
                                  ...medForm,
                                  doseText: nextValue
                                    ? `${nextValue}${medDoseUnit ? ` ${medDoseUnit}` : ''}`
                                    : '',
                                });
                                setRateSegError('');
                              }}
                              placeholder="数值"
                              className="min-w-0 flex-1 bg-white px-1.5 py-1 text-[11px] outline-none"
                            />
                            <span className="shrink-0 border-l border-slate-200 bg-slate-50 px-1.5 py-1 text-[10px] text-slate-500 select-none">
                              {medDoseUnit || '—'}
                            </span>
                          </div>
                        </label>
                        {isOxygenInfusion && (
                          <label className="block">
                            <span className="text-[10px] text-slate-500">氧浓度</span>
                            <div className="mt-0.5 flex items-center rounded border border-slate-300 bg-white overflow-hidden">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={splitDoseText(medForm.oxygenConcentration).value}
                                onChange={(e) => {
                                  const nextValue = e.target.value.replace(/[^\d.]/g, '');
                                  setMedForm({
                                    ...medForm,
                                    oxygenConcentration: nextValue ? `${nextValue}%` : '',
                                  });
                                }}
                                placeholder="数值"
                                className="min-w-0 flex-1 px-1.5 py-1 text-[11px] outline-none"
                              />
                              <span className="shrink-0 border-l border-slate-200 bg-slate-50 px-1.5 py-1 text-[10px] text-slate-500 select-none">
                                %
                              </span>
                            </div>
                          </label>
                        )}
                          {!isTwoPhaseInfusion && (
                            <button
                              type="button"
                              title="删除该时段"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteFirstSeg();
                              }}
                              className="mb-0.5 rounded border border-slate-200 p-1 text-slate-400 hover:border-rose-300 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                      </div>
                      {/* 第 2 段及之后：两阶段方案为固定的维持行（历史多段仍全部展示）；配置换算卡的药点击整行设为当前编辑时段 */}
                      {extraSegRows.map((row, segIdx) => (
                        <div
                          key={row.id}
                          onClick={isConfigContinuous ? () => setActiveConfigSegIndex(segIdx + 1) : undefined}
                          className={`grid ${
                          isOxygenInfusion
                            ? 'grid-cols-[1fr_1fr_1fr_1fr_auto]'
                            : isTwoPhaseInfusion
                              ? 'grid-cols-[1fr_1fr_1.3fr]'
                              : 'grid-cols-[1fr_1fr_1.3fr_auto]'
                        } gap-1.5 items-end rounded-lg border p-1.5 ${
                            isConfigContinuous && safeConfigSegIndex === segIdx + 1
                              ? 'border-teal-500 bg-teal-50/70'
                              : 'border-slate-200'
                          } ${isConfigContinuous ? 'cursor-pointer' : ''}`}
                        >
                          <label className="block">
                            <span className="text-[10px] text-slate-500">
                              {isTwoPhaseInfusion
                                ? `维持${extraSegRows.length > 1 ? ` ${segIdx + 1}` : ''} · 开始 (min)`
                                : '开始 (min)'}
                            </span>
                            <div className="mt-0.5 flex items-center rounded border border-slate-300 overflow-hidden">
                              <input
                                type="number"
                                min={0}
                                max={MAX_MINUTES}
                                value={row.startMin}
                                readOnly={row.running}
                                title={row.running ? '开始时已按系统时间自动换算，不可手改' : undefined}
                                onChange={(e) =>
                                  setExtraSegRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id ? { ...r, startMin: e.target.value } : r
                                    )
                                  )
                                }
                                className={`min-w-0 flex-1 px-1.5 py-1 text-[11px] outline-none ${
                                  row.running ? 'bg-slate-50 text-slate-600 cursor-default' : 'bg-white'
                                }`}
                              />
                              <button
                                type="button"
                                title="点击开始计时，开始时间取系统当前时刻"
                                disabled={row.running}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSegRunning(segIdx + 1, true);
                                }}
                                className="shrink-0 border-l border-slate-200 px-2 py-1 text-[10px] font-medium text-teal-700 bg-teal-50 enabled:cursor-pointer enabled:hover:bg-teal-100 disabled:opacity-40 disabled:cursor-default"
                              >
                                开始
                              </button>
                            </div>
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-500">结束 (min)</span>
                            <div className="mt-0.5 flex items-center rounded border border-slate-300 overflow-hidden">
                              <input
                                type="number"
                                min={0}
                                max={MAX_MINUTES}
                                value={row.endMin}
                                readOnly={row.running}
                                placeholder={row.running ? '进行中' : ''}
                                title={row.running ? '点击「结束」后自动写入当前时间' : undefined}
                                onChange={(e) =>
                                  setExtraSegRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id ? { ...r, endMin: e.target.value } : r
                                    )
                                  )
                                }
                                className={`min-w-0 flex-1 px-1.5 py-1 text-[11px] outline-none ${
                                  row.running ? 'bg-slate-50 text-slate-600 cursor-default' : 'bg-white'
                                }`}
                              />
                              <button
                                type="button"
                                title="点击结束计时，写入当前时间"
                                disabled={!row.running}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSegRunning(segIdx + 1, false);
                                }}
                                className="shrink-0 border-l border-slate-200 px-2 py-1 text-[10px] font-medium text-rose-700 bg-rose-50 enabled:cursor-pointer enabled:hover:bg-rose-100 disabled:opacity-40 disabled:cursor-default"
                              >
                                结束
                              </button>
                            </div>
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-500">
                              {isOxygenInfusion
                                ? '氧流量'
                                : usesInhalationAgent
                                  ? '吸入浓度'
                                  : '速率'}
                            </span>
                            <div className="mt-0.5 flex items-center rounded border border-slate-300 bg-white overflow-hidden">
                              <input
                                ref={(el) => {
                                  extraSegRefs.current[row.id] = el;
                                }}
                                type="text"
                                inputMode="decimal"
                                title={
                                  isConfigContinuous
                                    ? '速率由配置换算卡按体重、目标剂量和配置药量自动填入，也可直接手动修改；配置参数变化时会按新结果重算'
                                    : undefined
                                }
                                value={splitDoseText(row.doseText).value}
                                onChange={(e) => {
                                  const nextValue = e.target.value.replace(/[^\d.]/g, '');
                                  setExtraSegRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? {
                                            ...r,
                                            doseText: nextValue
                                              ? `${nextValue}${rateSegUnit ? ` ${rateSegUnit}` : ''}`
                                              : '',
                                          }
                                        : r
                                    )
                                  );
                                  setRateSegError('');
                                }}
                                placeholder="数值"
                                className="min-w-0 flex-1 bg-white px-1.5 py-1 text-[11px] outline-none"
                              />
                              <span className="shrink-0 border-l border-slate-200 bg-slate-50 px-1.5 py-1 text-[10px] text-slate-500 select-none">
                                {rateSegUnit || '—'}
                              </span>
                            </div>
                          </label>
                          {isOxygenInfusion && (
                            <label className="block">
                              <span className="text-[10px] text-slate-500">氧浓度</span>
                              <div className="mt-0.5 flex items-center rounded border border-slate-300 bg-white overflow-hidden">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={splitDoseText(row.oxygenConcentration ?? '').value}
                                  onChange={(e) => {
                                    const nextValue = e.target.value.replace(/[^\d.]/g, '');
                                    setExtraSegRows((prev) =>
                                      prev.map((r) =>
                                        r.id === row.id
                                          ? {
                                              ...r,
                                              oxygenConcentration: nextValue
                                                ? `${nextValue}%`
                                                : '',
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                  placeholder="数值"
                                  className="min-w-0 flex-1 px-1.5 py-1 text-[11px] outline-none"
                                />
                                <span className="shrink-0 border-l border-slate-200 bg-slate-50 px-1.5 py-1 text-[10px] text-slate-500 select-none">
                                  %
                                </span>
                              </div>
                            </label>
                          )}
                          {!isTwoPhaseInfusion && (
                            <button
                              type="button"
                              title="删除该时段"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExtraSegRows((prev) => prev.filter((r) => r.id !== row.id));
                                if (isConfigContinuous) setActiveConfigSegIndex(0);
                              }}
                              className="mb-0.5 rounded border border-slate-200 p-1 text-slate-400 hover:border-rose-300 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    {rateSegError && (
                      <div className="text-[10px] text-rose-600">{rateSegError}</div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-slate-600">给药时间 (min)</span>
                      <input
                        type="number"
                        min={0}
                        max={MAX_MINUTES}
                        value={medForm.atMin}
                        onChange={(e) => setMedForm({ ...medForm, atMin: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">用药途径</span>
                      <input
                        type="text"
                        value={medForm.route}
                        onChange={(e) => setMedForm({ ...medForm, route: e.target.value })}
                        placeholder="如：i.v."
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5"
                      />
                    </label>
                  </div>
                )}

                {/* 两阶段方案由每行「确定」分别提交，不再显示整表确认键 */}
                {!isTwoPhaseInfusion && (
                  <button
                    type="submit"
                    className="w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    确认
                  </button>
                )}
                {medError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700"
                  >
                    {medError}
                  </div>
                )}
              </form>

              <div className="border-t border-slate-100 pt-2 space-y-1.5 max-h-56 overflow-y-auto">
                {data.timeline.medications.map((rawMed) => {
                  const m = rawMed as MedicationWithInduction;
                  const bolusMatch = bolusMedications.find((b) => b.id === m.id);
                  const routeText = isBolusMed(m) ? normalizeRoute(m.route) : '';
                  const segSummary = isIntervalMed(m)
                    ? getMedSegments(m)
                        .map((s) => `${s.startMin}~${s.endMin}m:${s.doseText || '-'}`)
                        .join(' / ')
                    : `(@${m.atMin}m)`;

                  const inductionItems: NonNullable<
                    MedicationWithInduction['inductionItems']
                  > = Array.isArray(m.inductionItems) ? m.inductionItems : [];

                  if (m.isInduction && inductionItems.length > 0) {
                    return (
                      <div
                        key={m.id}
                        className="flex items-start justify-between text-[11px] bg-teal-50/60 border border-teal-200/80 rounded-md px-2 py-1.5"
                      >
                        <div className="space-y-0.5 flex-1">
                          <div>
                            {bolusMatch && (
                              <strong className="text-teal-700 mr-1">({bolusMatch.seqNo})</strong>
                            )}
                            <strong className="text-slate-900">麻醉诱导</strong>
                            {routeText ? ` · ${routeText}` : ''}
                          </div>
                          <ul className="pl-3.5 space-y-0.5 text-slate-700">
                            {inductionItems.map((drug, idx) => (
                              <li key={idx} className="leading-tight">
                                • {drug.name}
                                {drug.concentration ? ` (${drug.concentration})` : ''}：
                                <strong className="font-medium text-slate-900">
                                  {ensureDoseUnit(drug.doseText, drug.concentration)}
                                </strong>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onChange((prev) => ({
                              ...prev,
                              timeline: {
                                ...prev.timeline,
                                medications: prev.timeline.medications.filter((x) => x.id !== m.id),
                              },
                            }))
                          }
                          className="text-slate-400 hover:text-rose-600 cursor-pointer ml-1 mt-0.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={m.id}
                      className="flex items-center justify-between text-[11px] bg-slate-50 border border-slate-200/80 rounded-md px-2 py-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (isTimedMedType(m.type)) setSelectedContMedId(m.id);
                        }}
                        className="text-left cursor-pointer"
                      >
                        {bolusMatch && (
                          <strong className="text-teal-700 mr-1">({bolusMatch.seqNo})</strong>
                        )}
                        <strong>{m.name}</strong>
                        {m.concentration ? ` (${m.concentration})` : ''} ·{' '}
                        {isTimedMedType(m.type)
                          ? segSummary
                          : `${ensureDoseUnit(m.doseText, m.concentration)}${routeText ? ` · ${routeText}` : ''} ${segSummary}`}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChange((prev) => ({
                            ...prev,
                            timeline: {
                              ...prev.timeline,
                              medications: prev.timeline.medications.filter((x) => x.id !== m.id),
                            },
                          }))
                        }
                        className="text-slate-400 hover:text-rose-600 cursor-pointer ml-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'fluids' && (
            <div className="space-y-3 text-xs">
              <form onSubmit={handleAddFluid} className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    输液 / 输血 / 血浆
                  </span>
                  <button
                    type="button"
                    onClick={() => setDrugLibraryOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                  >
                    <Pill className="w-3.5 h-3.5" />
                    维护晶胶体药库
                  </button>
                </div>
                <div className="grid grid-cols-12 gap-2">
                  <select
                  value={fluidForm.category}
                  onChange={(e) => {
                      const nextCategory = e.target.value as FluidCategory;
                      setSelectedFluidDrug(null);
                      setFluidRevealSignal((n) => n + 1);
                      setFluidForm((prev) => {
                          const nextName = resolveFluidName(prev.name, nextCategory);
                          const nextPreset = drugLibrary.find((d) => d.name === nextName);
                          return {
                              ...prev,
                              category: nextCategory,
                              name: nextName,
                              doseText: !nextName
                                  ? ''
                                  : nextName === prev.name
                                    ? prev.doseText
                                    : ensureDoseUnit(nextPreset?.defaultDose || '', undefined, undefined, 'ml'),
                          };
                      });
                  }}
                  className="col-span-4 rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
                  >
                      <option value="infusion">输液</option>
                      <option value="transfusion">输血</option>
                      <option value="plasma">血浆</option>
                  </select>
                  <div className="col-span-8">
                    
                    <DrugAutocompleteInput
                    inputRef={fluidNameRef}
                    value={fluidForm.name}
                    onChange={(val) => {
                      setFluidForm({ ...fluidForm, name: val });
                      setSelectedFluidDrug(null);
                    }}
                    onSelectDrug={handleSelectFluidPreset}
                    onAfterSelect={() => focusInputSoon(fluidDoseRef.current, true)}
                    drugs={drugLibrary}
                    scope={
                      fluidForm.category === 'transfusion'
                        ? 'transfusion'
                        : fluidForm.category === 'plasma'
                          ? 'plasma'
                          : 'infusion'
                    }
                    showAllOnFocus
                    limit={50}
                    revealSignal={fluidRevealSignal}
                    placeholder={
                        fluidForm.category === 'infusion'
                            ? '液体名 / 首字母 / 别名，如 llgy、ns'
                            : fluidForm.category === 'transfusion'
                            ? '血制品 / 首字母，如 xfhxb、红细胞'
                            : '血浆 / 别名，如 ffp、新鲜冰冻血浆'
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">开始时间</span>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        max={MAX_MINUTES}
                        ref={fluidStartRef}
                        value={fluidForm.startMin}
                        onChange={(e) => setFluidForm({ ...fluidForm, startMin: e.target.value })}
                        placeholder="数值"
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 pr-8"
                      />
                      <span
                        className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-slate-400 select-none"
                        title="单位固定为 分，不可修改"
                      >
                        分
                      </span>
                    </div>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">结束时间</span>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        max={MAX_MINUTES}
                        value={fluidForm.endMin}
                        onChange={(e) => setFluidForm({ ...fluidForm, endMin: e.target.value })}
                        placeholder="数值"
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 pr-8"
                      />
                      <span
                        className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-slate-400 select-none"
                        title="单位固定为 分，不可修改"
                      >
                        分
                      </span>
                    </div>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">输液量</span>
                    <div className="relative">
                      <input
                        ref={fluidDoseRef}
                        type="text"
                        inputMode="decimal"
                        value={splitDoseText(fluidForm.doseText).value}
                        onChange={(e) => {
                          const nextValue = e.target.value.replace(/[^\d.]/g, '');
                          setFluidForm({
                            ...fluidForm,
                            doseText: nextValue ? `${nextValue} ml` : '',
                          });
                        }}
                        placeholder="数值"
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 pr-8"
                      />
                      <span
                        className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-slate-400 select-none"
                        title="单位固定为 ml，不可修改"
                      >
                        ml
                      </span>
                    </div>
                  </label>
                </div>
                <QuickDoseButtons
                  className="-mt-1"
                  doses={selectedFluidDrug?.commonDoses}
                  currentValue={fluidForm.doseText}
                  onPick={(dose) =>
                    setFluidForm((prev) => ({
                      ...prev,
                      doseText: ensureDoseUnit(dose, undefined, undefined, 'ml'),
                    }))
                  }
                />
                <button
                  type="submit"
                  className="w-full py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-medium cursor-pointer"
                >
                  + 添加输液/输血/血浆
                </button>
              </form>

              <div className="space-y-1 max-h-36 overflow-y-auto pt-1">
                {data.timeline.fluids.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between text-[11px] bg-slate-50 border border-slate-200/80 rounded px-2 py-1"
                  >
                    <span>
                      [
                      {f.category === 'transfusion'
                        ? '输血'
                        : f.category === 'plasma'
                          ? '血浆'
                          : '输液'}
                      ] {f.name} {f.doseText} ({f.startMin}~{f.endMin}m)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          timeline: {
                            ...prev.timeline,
                            fluids: prev.timeline.fluids.filter((x) => x.id !== f.id),
                          },
                        }))
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddOutput} className="space-y-2 border-t border-slate-100 pt-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-800">出量记录</div>
                  {editingOutput && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOutput(null);
                        setOutputForm({ atMin: 80, label: '尿量', valueText: '120ml' });
                        onNotify(`已退出${editingOutput.label}编辑，恢复新增`);
                      }}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      取消编辑
                    </button>
                  )}
                </div>
                {editingOutput && (
                  <div className="rounded border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] text-teal-800">
                    正在编辑画布上的{editingOutput.label}记录，修改后点「更新{editingOutput.label}」保存。
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">观察时间</span>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        max={MAX_MINUTES}
                        value={outputForm.atMin}
                        onChange={(e) => setOutputForm({ ...outputForm, atMin: e.target.value })}
                        placeholder="数值"
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 pr-8"
                      />
                      <span
                        className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-slate-400 select-none"
                        title="单位固定为 分，不可修改"
                      >
                        分
                      </span>
                    </div>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">出量项目</span>
                    <select
                      value={outputForm.label}
                      onChange={(e) => setOutputForm({ ...outputForm, label: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                    >
                      <option value="尿量">尿量</option>
                      <option value="出血量">出血量</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-slate-500">出量值</span>
                    <div className="relative">
                      <input
                        ref={outputValueRef}
                        type="text"
                        inputMode="decimal"
                        value={splitDoseText(outputForm.valueText).value}
                        onChange={(e) => {
                          const nextValue = e.target.value.replace(/[^\d.]/g, '');
                          setOutputForm({
                            ...outputForm,
                            valueText: nextValue ? `${nextValue} ml` : '',
                          });
                        }}
                        placeholder="数值"
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 pr-8"
                      />
                      <span
                        className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-slate-400 select-none"
                        title="单位固定为 ml，不可修改"
                      >
                        ml
                      </span>
                    </div>
                  </label>
                </div>
                <button
                  type="submit"
                  className={`w-full py-1.5 rounded-lg text-white font-medium cursor-pointer ${
                    editingOutput
                      ? 'bg-teal-700 hover:bg-teal-800'
                      : 'bg-teal-600 hover:bg-teal-700'
                  }`}
                >
                  {editingOutput ? `更新${editingOutput.label}` : '+ 添加出量'}
                </button>
              </form>

              <div className="space-y-1 max-h-36 overflow-y-auto pt-1">
                {data.timeline.outputs.map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between text-[11px] bg-slate-50 border border-slate-200/80 rounded px-2 py-1"
                  >
                    <span>
                      [出量] {o.label}: {o.valueText} (@{o.atMin}m)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          timeline: {
                            ...prev.timeline,
                            outputs: prev.timeline.outputs.filter((x) => x.id !== o.id),
                          },
                        }))
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'events' && (
            <div className="space-y-3 text-xs">
              <form onSubmit={handleAddEvent} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-slate-600">事件类型</span>
                    <select
                      value={eventForm.type}
                      onChange={(e) =>
                        setEventForm({
                          ...eventForm,
                          type: e.target.value as StandardEventType,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
                    >
                      {Object.entries(EVENT_SYMBOLS)
                        .filter(([key]) => key !== 'spontaneous_breathing')
                        .map(([key, info]) => (
                          <option key={key} value={key}>
                            {info.code} {info.label}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-slate-600">时间 (min)</span>
                    <input
                      ref={eventMinRef}
                      type="number"
                      min={0}
                      max={MAX_MINUTES}
                      value={eventForm.min}
                      onChange={(e) => setEventForm({ ...eventForm, min: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="text-slate-600">
                    {eventForm.type === 'free_note'
                      ? '文字内容（自由填写，显示在备注中）'
                      : '简短标注（可选）'}
                  </span>
                  <input
                    ref={eventNoteRef}
                    type="text"
                    value={eventForm.note}
                    onChange={(e) => setEventForm({ ...eventForm, note: e.target.value })}
                    placeholder={
                      eventForm.type === 'free_note'
                        ? '如：术中体位调整、特殊情况说明'
                        : '如：气管插管顺利、切皮、术毕'
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </label>
                <button
                  type="submit"
                  className="w-full py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  添加术中事件标记
                </button>
              </form>

              <div className="space-y-1 max-h-40 overflow-y-auto">
                {data.timeline.events
                  .filter((ev) => ev.type !== 'spontaneous_breathing')
                  .map((ev) => {
                  const sym = getEventSymbol(ev.type) || { code: '•', label: ev.type };
                  const isFreeNote = ev.type === 'free_note';
                  return (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between text-[11px] bg-slate-50 border border-slate-200/80 rounded px-2 py-1"
                    >
                      <span>
                        <strong>{ev.min}m</strong> ·{' '}
                        {isFreeNote ? (
                          <>
                            @{freeNoteSeqById.get(ev.id) ?? 1}
                            {ev.note ? ` ${ev.note}` : ''}
                          </>
                        ) : (
                          <>
                            {sym.code} {sym.label}
                            {ev.note ? ` (${ev.note})` : ''}
                          </>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange((prev) => ({
                            ...prev,
                            timeline: {
                              ...prev.timeline,
                              events: prev.timeline.events.filter((x) => x.id !== ev.id),
                            },
                          }))
                        }
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      )}

      <DrugLibraryModal
        open={drugLibraryOpen}
        onClose={() => setDrugLibraryOpen(false)}
        allDrugs={drugLibrary}
        customDrugs={customDrugs}
        deletedDrugKeys={deletedDrugKeys}
        onSaveCustomDrugs={handleSaveCustomDrugs}
        onSaveDeletedDrugKeys={handleSaveDeletedDrugKeys}
        onNotify={onNotify}
      />

      <StaffLibraryModal
        open={staffLibraryOpen}
        onClose={() => setStaffLibraryOpen(false)}
        allStaff={staffLibrary}
        customStaff={customStaff}
        deletedStaffKeys={deletedStaffKeys}
        onSaveCustomStaff={handleSaveCustomStaff}
        onSaveDeletedStaffKeys={handleSaveDeletedStaffKeys}
        onNotify={onNotify}
        initialRole={staffModalRole}
      />
    </div>
  );
}