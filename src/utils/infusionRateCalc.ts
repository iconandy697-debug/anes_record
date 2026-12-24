// frontend/src/utils/infusionRateCalc.ts
//
// 输注速度值计算（按体重 / 药物浓度推算泵速 ml/h）。
// 规则表驱动：右美托咪定为「首量 + 维持」两阶段方案，其余连续输注药按常用维持剂量
// 与常用配制浓度换算泵速；后续新增药物只追加规则，不改 UI。
// 纯函数模块：不读 localStorage、不依赖 React，便于单独做数值校验。

export type RateRegimenKind = 'loading' | 'maintenance';

export interface InfusionRateRule {
  id: string;
  kind: RateRegimenKind;
  /** 方案名（面板分段按钮文案） */
  label: string;
  /** 药品名 / 别名，匹配时不区分大小写与空格 */
  drugNames: string[];
  /** 剂量区间数值，单位见 doseUnitText */
  doseMin: number;
  doseMax: number;
  doseUnitText: string;
  /** 方案文案（展示用，保留临床写法） */
  doseRangeText: string;
  /** 首量输注时长区间（分钟）；维持方案为 null */
  durationRange: { min: number; max: number } | null;
  /** 文案里的注意事项，如「需在麻醉前完成」 */
  note?: string;
  /** 计算公式说明 */
  formulaText: string;
  /**
   * maintenance 剂量单位换算到 μg/kg/h 的系数：
   * μg/kg/h = 1、μg/kg/min = 60、mg/kg/h = 1000。
   * 缺省按 1（右美托咪定等 μg/kg/h 方案），loading 方案不使用。
   */
  doseScaleToUgPerKgH?: number;
  /** 常用剂量快捷值（以 doseUnitText 为单位），供计算卡一键填入 */
  commonDoses?: number[];
  /** 配置卡液体总量可选值（mL），缺省 [50, 20]；丙泊酚为 [60, 20]（600mg/60mL、200mg/20mL） */
  volumeOptionsMl?: number[];
  /** 配置卡目标剂量滚轮步长，缺省 0.01；丙泊酚为 0.5 */
  doseWheelStep?: number;
}

const DEX_NAMES = [
  '右美托咪定',
  '右美',
  '艾贝宁',
  'dexmedetomidine',
  'dex',
  'ymtmd',
];
const PROPOFOL_NAMES = ['丙泊酚', '得普利麻', 'propofol', 'dplm', 'bbf'];
const REMIFENTANIL_NAMES = ['瑞芬太尼', 'remifentanil', 'remi', 'rftn'];
const SUFENTANIL_NAMES = ['舒芬太尼', 'sufentanil', 'suf', 'sftn'];
const CISATRACURIUM_NAMES = [
  '顺式阿曲库铵',
  '苯磺顺阿曲库铵',
  '顺阿曲库铵',
  'cisatracurium',
  'ssaqka',
];
const LIDOCAINE_NAMES = ['利多卡因', 'lidocaine', 'ldky'];

export const INFUSION_RATE_RULES: InfusionRateRule[] = [
  {
    id: 'dex-loading',
    kind: 'loading',
    label: '首量（麻醉前）',
    drugNames: DEX_NAMES,
    doseMin: 0.5,
    doseMax: 1,
    doseUnitText: 'μg/kg',
    doseRangeText: '0.5–1 μg/kg',
    durationRange: { min: 10, max: 15 },
    note: '需在麻醉前完成',
    formulaText: '泵速 = 剂量(μg/kg) × 体重(kg) ÷ 浓度(μg/ml) × 60 ÷ 输注分钟',
    commonDoses: [0.5, 0.75, 1],
  },
  {
    id: 'dex-maintenance',
    kind: 'maintenance',
    label: '术中维持',
    drugNames: DEX_NAMES,
    doseMin: 0.2,
    doseMax: 0.7,
    doseUnitText: 'μg/kg/h',
    doseRangeText: '0.2–0.7 μg/kg/h',
    durationRange: null,
    formulaText: '泵速 = 剂量(μg/kg/h) × 体重(kg) ÷ 浓度(μg/ml)',
    commonDoses: [0.2, 0.4, 0.7],
  },
  // 其余常用连续输注药：只有维持方案，用同一张计算卡按「剂量 × 体重 ÷ 浓度」求泵速。
  // 剂量单位通过 doseScaleToUgPerKgH 统一折算成 μg/kg/h，浓度统一折算成 μg/ml。
  {
    id: 'propofol-maintenance',
    kind: 'maintenance',
    label: '全麻维持',
    drugNames: PROPOFOL_NAMES,
    doseMin: 1,
    doseMax: 8,
    doseUnitText: 'mg/kg/h',
    doseRangeText: '1–8 mg/kg/h',
    durationRange: null,
    note: '常用 4–6 mg/kg/h；镇静 0.3–4 mg/kg/h',
    formulaText: '泵速 = 剂量(mg/kg/h) × 体重(kg) × 1000 ÷ 浓度(μg/ml)',
    doseScaleToUgPerKgH: 1000,
    commonDoses: [1, 2, 4, 6, 8],
    // 丙泊酚配置：600mg/60mL（默认）与 200mg/20mL 两档，按 10mg/ml 折算
    volumeOptionsMl: [60, 20],
    doseWheelStep: 0.5,
  },
  {
    id: 'remifentanil-maintenance',
    kind: 'maintenance',
    label: '术中维持',
    drugNames: REMIFENTANIL_NAMES,
    doseMin: 0.02,
    doseMax: 0.5,
    doseUnitText: 'μg/kg/min',
    doseRangeText: '0.02–0.5 μg/kg/min',
    durationRange: null,
    note: '常用 0.15–0.25 μg/kg/min',
    formulaText: '泵速 = 剂量(μg/kg/min) × 体重(kg) × 60 ÷ 浓度(μg/ml)',
    doseScaleToUgPerKgH: 60,
    commonDoses: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3],
  },
  {
    id: 'sufentanil-maintenance',
    kind: 'maintenance',
    label: '术中维持',
    drugNames: SUFENTANIL_NAMES,
    doseMin: 0.1,
    doseMax: 0.5,
    doseUnitText: 'μg/kg/h',
    doseRangeText: '0.1–0.5 μg/kg/h',
    durationRange: null,
    formulaText: '泵速 = 剂量(μg/kg/h) × 体重(kg) ÷ 浓度(μg/ml)',
    doseScaleToUgPerKgH: 1,
    commonDoses: [0.1, 0.2, 0.3, 0.5],
  },
  {
    id: 'cisatracurium-maintenance',
    kind: 'maintenance',
    label: '肌松维持',
    drugNames: CISATRACURIUM_NAMES,
    doseMin: 1,
    doseMax: 2,
    doseUnitText: 'μg/kg/min',
    doseRangeText: '1–2 μg/kg/min',
    durationRange: null,
    note: '约 0.06–0.12 mg/kg/h',
    formulaText: '泵速 = 剂量(μg/kg/min) × 体重(kg) × 60 ÷ 浓度(μg/ml)',
    doseScaleToUgPerKgH: 60,
    commonDoses: [1, 1.5, 2],
  },
  {
    id: 'lidocaine-maintenance',
    kind: 'maintenance',
    label: '静脉维持',
    drugNames: LIDOCAINE_NAMES,
    doseMin: 1,
    doseMax: 3,
    doseUnitText: 'mg/kg/h',
    doseRangeText: '1–3 mg/kg/h',
    durationRange: null,
    formulaText: '泵速 = 剂量(mg/kg/h) × 体重(kg) × 1000 ÷ 浓度(μg/ml)',
    doseScaleToUgPerKgH: 1000,
    commonDoses: [1, 1.5, 2, 3],
  },
];

function normalizeName(name?: string | null): string {
  return String(name ?? '').replace(/\s+/g, '').toLowerCase();
}

/** 按药名找出已配置计算规则的所有方案（首量 + 维持） */
export function findInfusionRateRules(drugName?: string | null): InfusionRateRule[] {
  const name = normalizeName(drugName);
  if (!name) return [];
  const aliasesOf = (rule: InfusionRateRule) =>
    rule.drugNames.map(normalizeName).filter(Boolean);
  // 完全匹配优先，避免简称/别名落到别的药方案上
  const exact = INFUSION_RATE_RULES.filter((rule) =>
    aliasesOf(rule).some((alias) => alias === name)
  );
  if (exact.length > 0) return exact;
  // 只允许「输入药名包含规则别名」，不做反向包含：
  // 否则「芬太尼」会被「瑞芬太尼 / 舒芬太尼」的规则误命中。
  return INFUSION_RATE_RULES.filter((rule) =>
    aliasesOf(rule).some((alias) => alias.length >= 2 && name.includes(alias))
  );
}

/**
 * 把药物浓度文本解析为 μg/ml。
 * 支持：4μg/ml、4 ug/mL、4μg/ml（微克）、10mg/ml（毫克自动换算）。
 * 不支持「每支总量」等复杂写法，解析失败返回 null。
 */
export function parseConcentrationUgPerMl(text?: string | null): number | null {
  const raw = String(text ?? '').replace(/\s+/g, '').replace(/ug/gi, 'μg');
  const match = raw.match(/^(\d+(?:\.\d+)?)(μg|mg)\/ml$/i);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return /^mg$/i.test(match[2]) ? value * 1000 : value;
}

/**
 * 常用浓度候选中共用的展示单位；候选为空或单位不一致时返回空串。
 * 丙泊酚药库候选为 10mg/ml / 5mg/ml，因此界面按 mg/ml 展示（10 而非 10000）。
 */
export function preferredConcentrationUnit(options?: string[] | null): string {
  const units = (options || [])
    .map((option) => {
      const match = String(option ?? '')
        .trim()
        .match(/^\d+(?:\.\d+)?\s*([\s\S]*)$/);
      return match ? match[1].replace(/\s+/g, '').replace(/ug/gi, 'μg') : '';
    })
    .filter(Boolean);
  return units.length > 0 && units.every((unit) => unit === units[0]) ? units[0] : '';
}

/** 把统一的 μg/ml 数值按展示单位转成浓度文本（mg/ml 自动除以 1000）。 */
export function formatConcentration(valueUgPerMl: number, unit: string): string {
  const normalized = String(unit ?? '')
    .replace(/\s+/g, '')
    .replace(/ug/gi, 'μg');
  const factor = /^mg\/ml$/i.test(normalized) ? 1000 : 1;
  return `${formatRate(valueUgPerMl / factor)}${normalized || 'μg/ml'}`;
}

export function positiveNumber(value: string | number): number | null {
  const n = Number(String(value ?? '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface InfusionRateResult {
  ok: boolean;
  /** 按当前剂量 / 时长算出的建议泵速 ml/h */
  rateMlH?: number;
  /** 方案剂量区间对应的参考泵速范围 ml/h（首量同时考虑 10–15 分钟区间） */
  rangeMlH?: { min: number; max: number };
  /** 首量对应的总药量 / 体积，供核对 */
  totalDoseUg?: number;
  volumeMl?: number;
  reason?: string;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 泵注药输注速度统一按四舍五入取整数（ml/h） */
function roundRateToInt(value: number): number {
  return Math.round(value);
}

/**
 * 计算泵速。
 * 首量：先算总量(μg) = 剂量 × 体重，再除以浓度得体积(ml)，按输注分钟折算为 ml/h。
 * 维持：μg/h ÷ (μg/ml) 直接得 ml/h。
 */
export function calculateInfusionRate(params: {
  rule: InfusionRateRule;
  dose: string | number;
  durationMinutes?: string | number;
  weightKg: string | number;
  concentration: string | number;
}): InfusionRateResult {
  const { rule } = params;
  const dose = positiveNumber(params.dose);
  const weight = positiveNumber(params.weightKg);
  const concentration =
    typeof params.concentration === 'number'
      ? positiveNumber(params.concentration)
      : parseConcentrationUgPerMl(params.concentration);

  if (weight === null) return { ok: false, reason: '请先填写患者体重（kg）' };
  if (concentration === null) {
    return { ok: false, reason: '请填写药物浓度（如 4μg/ml）' };
  }
  if (dose === null) return { ok: false, reason: '请填写剂量数值' };

  if (rule.kind === 'loading') {
    const minutes = positiveNumber(params.durationMinutes ?? '');
    if (minutes === null) return { ok: false, reason: '请填写输注时长（分钟）' };
    const totalDoseUg = dose * weight;
    const volumeMl = totalDoseUg / concentration;
    const rateMlH = (volumeMl * 60) / minutes;
    const duration = rule.durationRange;
    const rangeMlH = duration
      ? {
          min: roundRateToInt(((rule.doseMin * weight) / concentration) * 60 / duration.max),
          max: roundRateToInt(((rule.doseMax * weight) / concentration) * 60 / duration.min),
        }
      : undefined;
    return {
      ok: true,
      rateMlH: roundRateToInt(rateMlH),
      rangeMlH,
      totalDoseUg: round(totalDoseUg),
      volumeMl: round(volumeMl),
    };
  }

  // 剂量单位统一折算成 μg/kg/h（μg/kg/min ×60、mg/kg/h ×1000），浓度已是 μg/ml，
  // 于是 μg/h ÷ μg/ml 直接得到 ml/h，与右美托咪定原有口径完全一致。
  const scale = rule.doseScaleToUgPerKgH ?? 1;
  const rateMlH = (dose * scale * weight) / concentration;
  return {
    ok: true,
    rateMlH: roundRateToInt(rateMlH),
    rangeMlH: {
      min: roundRateToInt((rule.doseMin * scale * weight) / concentration),
      max: roundRateToInt((rule.doseMax * scale * weight) / concentration),
    },
  };
}

/** 去掉末尾多余的 0，便于写入输注速度输入框 */
export function formatRate(value: number): string {
  return String(round(value, 2));
}

/* ------------------------------------------------------------------ *
 * 血管活性药物配置换算
 * 公式（用户提供的临床口径）：
 *   药物剂量(mg) = 体重(kg) × 目标剂量(μg/kg/min) × 0.06 × 液体总量(ml) ÷ 泵速(ml/h)
 * 反算泵速：泵速 = 体重 × 目标剂量 × 0.06 × 液体总量 ÷ 药物剂量(mg)
 * 配置表：50mL / 20mL 均按体重系数给 mg；固定配置列为 50kg 示例值。
 * ------------------------------------------------------------------ */

export type VasoactiveConfigMode = 'weight50' | 'weight20' | 'fixed50';

export interface VasoactiveRule {
  id: string;
  name: string;
  aliases: string[];
  /** 50mL：药物 mg = 体重(kg) × factor50 */
  factor50: number;
  /** 20mL：药物 mg = 体重(kg) × factor20 */
  factor20: number;
  /** 固定配置：50mL 中的药物 mg（50kg 示例值） */
  fixedMg50: number;
  /** 维持剂量范围 μg/kg/min */
  doseMin: number;
  doseMax: number;
  /** 负荷量 / 单次用量说明 */
  loadDose?: string;
}

export const VASOACTIVE_RULES: VasoactiveRule[] = [
  { id: 'dopamine', name: '多巴胺', aliases: ['dopamine', 'da'], factor50: 3, factor20: 1.2, fixedMg50: 150, doseMin: 2, doseMax: 10 },
  { id: 'dobutamine', name: '多巴酚丁胺', aliases: ['dobutamine', 'dob'], factor50: 3, factor20: 1.2, fixedMg50: 150, doseMin: 2, doseMax: 10 },
  { id: 'epinephrine', name: '肾上腺素', aliases: ['epinephrine', 'adrenaline', 'e'], factor50: 0.03, factor20: 0.012, fixedMg50: 1.5, doseMin: 0.03, doseMax: 0.2 },
  { id: 'isoproterenol', name: '异丙肾上腺素', aliases: ['isoproterenol', 'isp'], factor50: 0.03, factor20: 0.012, fixedMg50: 1.5, doseMin: 0.05, doseMax: 0.1 },
  { id: 'norepinephrine', name: '去甲肾上腺素', aliases: ['norepinephrine', 'ne', '去甲'], factor50: 0.03, factor20: 0.012, fixedMg50: 1.5, doseMin: 0.02, doseMax: 0.5, loadDose: '6 μg' },
  { id: 'phenylephrine', name: '去氧肾上腺素', aliases: ['phenylephrine', 'pe', '新福林'], factor50: 0.3, factor20: 0.12, fixedMg50: 15, doseMin: 0.2, doseMax: 2, loadDose: '40~80 μg' },
  { id: 'metaraminol', name: '间羟胺', aliases: ['metaraminol', '阿拉明'], factor50: 0.3, factor20: 0.12, fixedMg50: 15, doseMin: 0.8, doseMax: 5, loadDose: '0.3~0.5 mg' },
  { id: 'nitroprusside', name: '硝普钠', aliases: ['nitroprusside', 'snp'], factor50: 0.3, factor20: 0.12, fixedMg50: 15, doseMin: 0.2, doseMax: 3 },
  { id: 'nitroglycerin', name: '硝酸甘油', aliases: ['nitroglycerin', 'ntg'], factor50: 0.3, factor20: 0.12, fixedMg50: 15, doseMin: 0.5, doseMax: 5, loadDose: '25~50 μg' },
  { id: 'nicardipine', name: '尼卡地平', aliases: ['nicardipine'], factor50: 0.3, factor20: 0.12, fixedMg50: 15, doseMin: 2, doseMax: 10, loadDose: '2 mg' },
  { id: 'amrinone', name: '氨力农', aliases: ['amrinone'], factor50: 3, factor20: 1.2, fixedMg50: 150, doseMin: 5, doseMax: 10, loadDose: '0.75 mg/kg (10min)' },
  { id: 'milrinone', name: '米力农', aliases: ['milrinone'], factor50: 0.3, factor20: 0.12, fixedMg50: 15, doseMin: 0.25, doseMax: 1, loadDose: '50 μg/kg (10min)' },
];

/** 按药名 / 别名找血管活性药物规则；优先完全匹配，避免「肾上腺素」误配「去甲肾上腺素」 */
export function findVasoactiveRule(drugName?: string | null): VasoactiveRule | null {
  const name = normalizeName(drugName);
  if (!name) return null;
  const names = (rule: VasoactiveRule) => [rule.name, ...rule.aliases].map(normalizeName);
  const exact = VASOACTIVE_RULES.filter((rule) => names(rule).some((n) => n === name));
  if (exact.length > 0) return exact[0];
  const partial = VASOACTIVE_RULES.filter((rule) =>
    names(rule).some((n) => {
      if (n.length < 2 || name.length < 2) return false;
      return name.includes(n) || n.includes(name);
    })
  );
  return partial.sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

export interface VasoactiveCalcResult {
  ok: boolean;
  reason?: string;
  volumeMl?: number;
  configMg?: number;
  concentrationUgPerMl?: number;
  rateMlH?: number;
  /** 维持剂量区间按当前配置折算出的泵速范围 */
  rateRangeMlH?: { min: number; max: number };
  /** 计算结果是否超出常用剂量折算出的泵速范围 */
  outsideDoseRange?: boolean;
}

/**
 * 统一配置换算卡规则：血管活性药按体重系数配药，其他持续泵注药按药物浓度折算配置药量。
 * 两类药共用同一套公式：泵速 = 目标剂量 × doseScaleToUgPerKgH × 体重 × 液体总量 ÷ (配置药量mg × 1000)。
 */
export interface InfusionConfigRule {
  id: string;
  name: string;
  /** 目标剂量单位（展示用），如 μg/kg/min、mg/kg/h */
  doseUnitText: string;
  doseMin: number;
  doseMax: number;
  /** 目标剂量折算到 μg/kg/h 的系数：μg/kg/min = 60、μg/kg/h = 1、mg/kg/h = 1000 */
  doseScaleToUgPerKgH: number;
  /** 按体重配药系数（mg/kg）；有值时配置药量 = 体重 × 系数，否则按浓度 × 液体量折算 */
  weightFactor50?: number;
  weightFactor20?: number;
  /** 常用剂量快捷值 */
  commonDoses?: number[];
  /** 液体总量可选值（mL），缺省 [50, 20]；丙泊酚为 [60, 20] */
  volumeOptionsMl?: number[];
  /** 目标剂量滚轮步长，缺省 0.01；丙泊酚为 0.5 */
  doseWheelStep?: number;
  note?: string;
}

function vasoToConfigRule(rule: VasoactiveRule): InfusionConfigRule {
  return {
    id: rule.id,
    name: rule.name,
    doseUnitText: 'μg/kg/min',
    doseMin: rule.doseMin,
    doseMax: rule.doseMax,
    doseScaleToUgPerKgH: 60,
    weightFactor50: rule.factor50,
    weightFactor20: rule.factor20,
  };
}

/** 按药名找统一配置换算卡规则：血管活性药优先，其次普通持续泵注药的维持方案 */
export function findInfusionConfigRule(drugName?: string | null): InfusionConfigRule | null {
  const vaso = findVasoactiveRule(drugName);
  if (vaso) return vasoToConfigRule(vaso);
  const maintenance = findInfusionRateRules(drugName).find((r) => r.kind === 'maintenance');
  if (!maintenance) return null;
  return {
    id: maintenance.id,
    name: String(drugName ?? ''),
    doseUnitText: maintenance.doseUnitText,
    doseMin: maintenance.doseMin,
    doseMax: maintenance.doseMax,
    doseScaleToUgPerKgH: maintenance.doseScaleToUgPerKgH ?? 1,
    commonDoses: maintenance.commonDoses,
    volumeOptionsMl: maintenance.volumeOptionsMl,
    doseWheelStep: maintenance.doseWheelStep,
    note: maintenance.note,
  };
}

/** 按配置药量 + 目标剂量反算浓度与泵速，两类持续泵注药共用 */
export function calculateConfigRate(params: {
  rule: InfusionConfigRule;
  volumeMl: number;
  weightKg: string | number;
  targetDose: string | number;
  configMg: string | number;
}): VasoactiveCalcResult {
  const weight = positiveNumber(params.weightKg);
  const dose = positiveNumber(params.targetDose);
  const configMg = positiveNumber(params.configMg);
  if (weight === null) return { ok: false, reason: '请先填写患者体重（kg）' };
  if (dose === null) return { ok: false, reason: '请填写目标剂量' };
  if (configMg === null) return { ok: false, reason: '请填写配置药量（mg）' };

  const { volumeMl, rule } = params;
  const concentrationUgPerMl = (configMg * 1000) / volumeMl;
  // 泵速(ml/h) = 剂量 × 系数(→μg/kg/h) × 体重 ÷ 浓度(μg/ml)
  const rateAt = (d: number) =>
    (d * rule.doseScaleToUgPerKgH * weight * volumeMl) / (configMg * 1000);
  const rateMlH = roundRateToInt(rateAt(dose));
  // 常用剂量区间按当前配置（体重 / 液体量 / 配置药量）折算成泵速范围，
  // 不再使用表列固定泵速参考值。
  const rateRangeMlH = {
    min: roundRateToInt(rateAt(rule.doseMin)),
    max: roundRateToInt(rateAt(rule.doseMax)),
  };
  return {
    ok: true,
    volumeMl,
    configMg: round(configMg),
    concentrationUgPerMl: round(concentrationUgPerMl),
    rateMlH,
    rateRangeMlH,
    // 用展示值判断，避免浮点误差把恰好等于上下限的泵速误报为超出
    outsideDoseRange: rateMlH < rateRangeMlH.min || rateMlH > rateRangeMlH.max,
  };
}

/** 按配置方式 + 目标剂量反算泵速；configMg / volumeMl 可直接覆盖配置方式推导值 */
export function calculateVasoactiveRate(params: {
  rule: VasoactiveRule;
  mode: VasoactiveConfigMode;
  weightKg: string | number;
  targetDose: string | number;
  fixedMg?: string | number;
  /** 直接指定配置药量（mg），优先于按体重系数推导 */
  configMg?: string | number;
  /** 直接指定液体总量（mL），优先于按配置方式推导 */
  volumeMl?: number;
}): VasoactiveCalcResult {
  const { rule, mode } = params;
  const weight = positiveNumber(params.weightKg);
  const volumeMl = params.volumeMl ?? (mode === 'weight20' ? 20 : 50);
  const configMg =
    params.configMg !== undefined
      ? params.configMg
      : mode === 'fixed50'
        ? params.fixedMg ?? ''
        : weight !== null
          ? formatRate(weight * (mode === 'weight20' ? rule.factor20 : rule.factor50))
          : '';
  return calculateConfigRate({
    rule: vasoToConfigRule(rule),
    volumeMl,
    weightKg: params.weightKg,
    targetDose: params.targetDose,
    configMg,
  });
}
