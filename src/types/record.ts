// frontend/src/types/record.ts

// ==================== 时序三态模型（见 SPEC 4.1.1） ====================
// Point（点）：单时刻采样 / 单次事件 —— min、atMin
// Interval（区间）：有起止的过程 —— startMin + endMin
// Stepwise（分段）：区间内速率阶跃 —— segments[]

/** 纸面记录单预置的里程碑事件，与 EVENT_SYMBOLS 的键一一对应。 */
export type StandardEventType =
  | 'anesthesia_start'
  | 'intubation'
  | 'surgery_start'
  | 'surgery_end'
  | 'extubation'
  | 'spontaneous_breathing'
  /** 操作标记行特殊符号 @：@HH:MM + 自由文字，文字内容同步显示在备注区 */
  | 'free_note';

/** 已知事件 + 历史自定义字符串。逃生口只为兼容老数据，新录入一律用 StandardEventType。 */
export type EventType = StandardEventType | (string & {});

/** 液体分类：纸面只有输液 / 输血 / 血浆三类。 */
export type FluidCategory = 'infusion' | 'transfusion' | 'plasma';

export interface MedSegment {
  startMin: number;
  endMin: number;
  doseText: string;
  /** 氧气吸入该时段的氧浓度（%），与氧流量（doseText）分开记录 */
  oxygenConcentration?: string;
  /** 配置换算卡该时段的目标剂量（单位随药规则），按时段独立描记 */
  targetDose?: string;
  /** 实时计时中：结束时间未定，时间轴线段自动延长到当前时刻 */
  running?: boolean;
  /** 开始计时的系统时刻（epoch ms）：记录 startTime 晚于当前时刻时仍能按真实秒数倒计时 */
  runningStartedAt?: number;
}

export interface MedBase {
  id: string;
  name: string;
  concentration?: string;
  doseText: string;
  /** 氧气吸入的记录级氧浓度（%），真值以 segments 为准；兼容无分段老数据 */
  oxygenConcentration?: string;
  /** 配置换算卡目标剂量（单位随药规则），时间轴按剂量而非泵速描记 */
  targetDose?: string;
  seqNo?: number;
  /** 麻醉诱导分组标记：同刻多种诱导药共用一条记录，汇总时按诱导明细逐药统计 */
  isInduction?: boolean;
  /** 麻醉诱导明细；汇总按这里的药名与剂量拆开，不能把「麻醉诱导」当一味药 */
  inductionItems?: Array<{
    name: string;
    concentration?: string;
    doseText: string;
  }>;
}

/** Point：单次推注（单时刻） */
export interface BolusMedication extends MedBase {
  type: 'bolus';
  atMin: number;
  route?: string;
}

/** Stepwise：持续泵注 / 吸入，速率按 segments 阶跃变化 */
export interface ContinuousMedication extends MedBase {
  type: 'continuous' | 'inhalation';
  segments: MedSegment[];
  /** 由 segments 推导的兼容字段，真值以 segments 为准 */
  startMin?: number;
  endMin?: number;
  /** 空白备用行拖出的记录：固定其所在行，录入药名后仍留在原行 */
  laneIndex?: number;
}

export type MedicationItem = BolusMedication | ContinuousMedication;

/** 仅描述时序字段的宽松形态：供分段工具函数与表单草稿使用 */
export interface MedTimingFields {
  segments?: MedSegment[] | null;
  startMin?: number | string | null;
  endMin?: number | string | null;
  atMin?: number | string | null;
  doseText?: string;
}

/** Interval：液体输注 / 输血（有起止） */
export interface FluidItem {
  id: string;
  name: string;
  category: FluidCategory;
  startMin: number;
  endMin: number;
  doseText: string;
  /** 空白备用行拖出的记录：固定其所在行，录入液体名称后仍留在原行 */
  laneIndex?: number;
}

/** Point：出量观察记录 */
export interface OutputItem {
  id: string;
  atMin: number;
  label: string;
  valueText: string;
}

export interface VitalPoint {
  min: number;
  sbp: number | null;
  dbp: number | null;
  map: number | null;
  hr: number | null;
  spo2: number | null;
  etco2: number | null;
  bis: number | null;
  tidalVolume: number | null;
  airwayPressure: number | null;
  peep: number | null;
  temp: number | null;
  mechanicalVent: boolean;
  /** 机械通气标记的纵坐标（左侧血压/脉搏标尺数值，0~BP_VALUE_MAX）；缺省时沿用旧版底部基线位置。 */
  ventValue?: number | null;
  /** 该采样点是否经医生手动修正；缺省视为自动采集。 */
  isManualOverride?: boolean;
  /** true 表示收缩压/舒张压由画布落下的平均动脉压反推而来，map 为独立录入值，不再由公式覆盖。 */
  bpFromMap?: boolean;
  /** 每 5 分钟自动补出的占位点（非用户录入），不参与 MAP 反推基线。 */
  autofilled?: boolean;
  /**
   * 15min 组（SPO2/ETCO2/BIS/潮气量/气道压/PEEP/体温）在中间 5/10min 点的「手动录入」标记。
   * 中间点默认留空；只有用户鼠标点击手动填写过的点才置 true，使其数值持久化并在刷新后保留。
   */
  manualInterval?: boolean;
  /** etco2 为每 15min 自动补记值（区别于用户手工录入），避免自动值被当作新的手工基线。 */
  etco2Auto?: boolean;
  /** spo2 为拔管后每 15min 自动补记值（区别于用户手工录入），避免自动值被当作新的手工基线。 */
  spo2Auto?: boolean;
}

/** 自定义监测项目（PEEP 下方空白监测行）的时间点数值文本 */
export interface CustomMonitorPoint {
  min: number;
  value: string;
}

/** 自定义监测项目：行标签名称 + 各时间点数值（最多两行，见 CUSTOM_MONITOR_SLOT_COUNT） */
export interface CustomMonitorItem {
  name: string;
  points: CustomMonitorPoint[];
}

/** 机械通气区间：只记录通气频率 f（次/分），与生命体征采样点互不关联。 */
export interface VentilationInterval {
  id: string;
  startMin: number;
  endMin: number;
  /** 通气频率 f（次/分，8~60），画布高度按呼吸频率刻度映射 */
  frequency: number;
}

export interface EventItem {
  id: string;
  min: number;
  type: EventType;
  note: string;
  /** 自主呼吸（spontaneous_breathing）专用：呼吸次数 8~60 次/分，直接对应左侧 Y 轴刻度并决定符号纵坐标。 */
  respRate?: number;
  /** 每 5min 自动沿用前一次呼吸数值补出的点；用户改动后清除该标记。 */
  autofilled?: boolean;
}

export interface Page1Data {
  meta: {
    hospitalName: string;
    pageText: string;
    department: string;
    ward: string;
    bedNo: string;
    medicalRecordNo: string;
  };
  patient: {
    name: string;
    gender: string;
    age: string;
    heightCm: string;
    weightKg: string;
    dateYear: string;
    dateMonth: string;
    dateDay: string;
    asaGrade: string;
    isEmergency: boolean;
    isElective: boolean;
    fastingYes: boolean;
    fastingNo: boolean;
    specialNotes: string;
    preopDiagnosis: string;
    plannedSurgery: string;
    premedication: string;
    /** 麻醉前用药剂量（从药库选药后默认带出常用剂量，可修改；用药为「无」时为空） */
    premedicationDose: string;
    surgicalPosition: string;
  };
  timeline: {
    startTime: string;
    medications: MedicationItem[];
    fluids: FluidItem[];
    outputs: OutputItem[];
    vitals: VitalPoint[];
    /** 机械通气区间（独立于生命体征采样点，只记录通气频率 f） */
    ventilations: VentilationInterval[];
    events: EventItem[];
    /** 自定义监测项目（PEEP 下方两行空白监测行）：名称 + 各时间点数值 */
    customMonitors?: CustomMonitorItem[];
    remarks: string;
    remarksByPage?: string[];
    pageCount?: number;
    /** 七氟烷新鲜气体流量（整单全局设定，L/min 文本如「1 L/min」）；面板录入即写入，随整单持久化，供汇总计算消耗量 */
    freshGasFlowText?: string;
  };
  footer: {
    actualSurgery: string;
    anesthesiaMethod: string;
    surgeon: string;
    surgeon2: string;
    surgeon3: string;
    anesthesiologist: string;
    anesthesiologist2: string;
    anesthesiaNurse: string;
    scrubNurse: string;
    circulatingNurse: string;
  };
}

export interface Page2Data {
  recordId: string;
  meta: {
    hospitalName: string;
    pageText: string;
    department: string;
    ward: string;
    bedNo: string;
    medicalRecordNo: string;
  };
  generalAnesthesia: {
    enabled: boolean;
    induction: {
      rapid: boolean;
      slow: boolean;
      awakeIntubation: boolean;
    };
    intubation: {
      enabled: boolean;
      tracheal: boolean;
      bronchial: boolean;
      bronchialSide: string;
      route: string;
      tubeSize: string;
      depthCm: string;
      cuff: string;
    };
    lma: {
      enabled: boolean;
      size: string;
    };
    maintenance: string;
    mac: boolean;
  };
  neuraxialAnesthesia: {
    enabled: boolean;
    subarachnoid: boolean;
    epidural: boolean;
    cse: boolean;
    caudal: boolean;
    punctureSite: string;
    catheter: string;
    depthCm: string;
    blockLevel: string;
    drugs: string;
  };
  regionalBlock: {
    enabled: boolean;
    site: string;
    blockRange: string;
    catheter: string;
    depthCm: string;
    drugs: string;
  };
  invasiveProcedures: {
    enabled: boolean;
    arterialLine: boolean;
    centralVenous: boolean;
    other: string;
  };
  middleNotes: string;
  dischargePacu: {
    extubationPlace: string;
    extubationTime: string;
    preExtubationChecks: {
      lungInflation3x: boolean;
      suctionCompleted: boolean;
      ngTubeAspirated: boolean;
    };
    muscleStrength: string;
    coughSwallowReflex: string;
    consciousness: string;
    pca: string;
    blockLevelOrRange: string;
    destination: string;
    modifiedAldreteScore: string;
    aldreteBreakdown: Record<string, number>;
    pacuNotes: string;
  };
  specialIncidents: {
    hasSpecial: boolean;
    description: string;
    rescueEventTime: string;
    rescueStaff: string;
  };
}

export interface FullAnesthesiaRecord {
  recordId: string;
  page1: Page1Data;
  page2: Page2Data;
}

export interface RemarkLine {
  kind: 'bolus' | 'remark' | 'warn';
  y: number;
  // 多列排版时相对 REM_TEXT_X 的横向偏移（不画列线）
  x?: number;
  parts?: Array<{ seq?: number; rest: string }>;
  text?: string;
  warn?: boolean;
  /** 用药行可就地编辑的来源信息；仅 kind='bolus' 的具体药物行携带 */
  edit?: {
    medId: string;
    /** 诱导药品在 inductionItems 中的索引（仅诱导明细行有） */
    drugIndex?: number;
    name: string;
    doseText: string;
    route: string;
  };
}

export interface VitalFormState {
  min: number | string;
  sbp: number | string;
  dbp: number | string;
  map: number | string;
  hr: number | string;
  spo2: number | string;
  etco2: number | string;
  bis: number | string;
  tidalVolume: number | string;
  airwayPressure: number | string;
  peep: number | string;
  temp: number | string;
  /** 呼吸（次/分，8~60）：入库时写入该分钟的自主呼吸事件，不新增体征点字段 */
  respRate: number | string;
  mechanicalVent: boolean;
  /** 该点为「落 MAP 反推血压」所得：保存时保留录入的平均压，不按公式重算。 */
  bpFromMap?: boolean;
}