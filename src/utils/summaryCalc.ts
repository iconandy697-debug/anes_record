// frontend/src/utils/summaryCalc.ts
// 汇总计算引擎：累计药量积分 + 出入量平衡。口径见 SPEC 4.5。
//
// 设计原则：只算「能确认口径」的数字。裸数字（如持续用药只写了 20）不参与计算，
// 而是进入 unresolved 清单在界面显式提示——猜单位会把 20 ml/h 当成 20 mg 计入总量。
// 药物总量一律按药库剂量单位（mg / μg / U 等）汇总，不按 ml 体积拆行、也不分给药途径。

import {
  COMMON_ANESTHESIA_DRUGS,
  findDrugPresetByName,
  type DrugPreset,
} from '../data/anesthesiaDrugs';
import { isInhalationAgent, isOxygenInhalation } from './doseUnit';
import { findInfusionConfigRule } from './infusionRateCalc';
import type { Page1Data } from '../types/record';
import { getMedSegments, isBolusMed, isIntervalMed } from './recordUtils';
import { isInductionLabelMed, parseInductionDoseText, type InductionDoseItem } from './inductionText';

export { parseInductionDoseText } from './inductionText';

export type DoseMethod = 'rate' | 'amount';

export interface DrugTotal {
  name: string;
  /** 无法计算时为 null（界面显示「—」） */
  total: number | null;
  unit: string;
  method: DoseMethod;
  /** 计算过程摘要，便于医生核对，如「30min@20mg/h + 40min@25mg/h」 */
  detail: string;
  /** 仅供同药名不同来源间换算，不展示 */
  concentration?: string;
}

export interface FluidTotal {
  name: string;
  total: number;
  unit: string;
}

export interface UnresolvedItem {
  kind: 'med' | 'fluid' | 'output';
  name: string;
  text: string;
  reason: string;
}

export interface SummaryResult {
  drugs: DrugTotal[];
  fluids: FluidTotal[];
  /** 非 ml 口径的入量（如红细胞 2U），单独列出不进入平衡 */
  nonMlFluids: FluidTotal[];
  intakeMl: number;
  outputMl: number;
  balanceMl: number;
  unresolved: UnresolvedItem[];
  /** 七氟烷液态消耗量（ml）；口径不全时为 null，条目留在未统计里 */
  sevofluraneMl: number | null;
  /** 七氟烷消耗量的换算过程，供看板悬停核对 */
  sevofluraneDetail: string;
}

interface ParsedDose {
  value: number;
  /** 归一化后的单位（小写、μg 统一），无单位时为 '' */
  unit: string;
  /** 时间分母：'h' | 'min' | null */
  timeBase: 'h' | 'min' | null;
  perKg: boolean;
  /** 去掉时间分母后的单位，如 μg/kg/min -> μg */
  baseUnit: string;
  isPercent: boolean;
}

interface ConcentrationInfo {
  /** 统一折算成 μg/ml，便于跨 mg / μg 换算 */
  ugPerMl: number;
  /** 药库/记录里原本的质量单位，用于没有配置给药方案时反推剂量单位 */
  unit: 'μg' | 'mg';
}

const UNIT_ALIAS: Record<string, string> = {
  ug: 'μg',
  mcg: 'μg',
  μg: 'μg',
  mg: 'mg',
  g: 'g',
  ml: 'ml',
  l: 'L',
  u: 'U',
  iu: 'U',
  '%': '%',
};

const MASS_TO_UG: Record<string, number> = {
  μg: 1,
  mg: 1000,
  g: 1000000,
};

const DOSE_TOKEN = /([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Zμ%][a-zA-Zμ%/]*)?/;

function normalizeUnit(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^ug/, 'μg')
    .replace(/^mcg/, 'μg');
}

function canonicalUnit(raw: string): string {
  const normalized = normalizeUnit(raw);
  return UNIT_ALIAS[normalized] ?? normalized;
}

function isMassUnit(unit: string): boolean {
  return Object.prototype.hasOwnProperty.call(MASS_TO_UG, canonicalUnit(unit));
}

function isVolumeUnit(unit: string): boolean {
  const key = canonicalUnit(unit);
  return key === 'ml' || key === 'L';
}

/** 解析剂量文本；无法解析出数字时返回 null */
export function parseDoseText(text: unknown): ParsedDose | null {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const match = raw.match(DOSE_TOKEN);
  if (!match) return null;

  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;

  const rawUnit = normalizeUnit(match[2] || '');
  const parts = rawUnit.split('/').filter(Boolean);
  const head = parts[0] || '';
  const baseUnit = UNIT_ALIAS[head] ?? head;
  const isPercent = baseUnit === '%';
  const perKg = parts.includes('kg');
  const timeBase: ParsedDose['timeBase'] = parts.includes('h') || parts.includes('hr') || parts.includes('小时')
    ? 'h'
    : parts.includes('min') || parts.includes('分钟')
      ? 'min'
      : null;

  return { value, unit: rawUnit, timeBase, perKg, baseUnit, isPercent };
}

/** 提取文本中所有「数值+单位」，用于合并写法（如 150ml / 20ml） */
export function extractAmounts(text: unknown): Array<{ value: number; unit: string }> {
  const raw = String(text ?? '');
  const out: Array<{ value: number; unit: string }> = [];
  const re = /([0-9]+(?:\.[0-9]+)?)\s*([a-zA-Zμ%][a-zA-Zμ%/]*)?/g;
  let m: RegExpExecArray | null = re.exec(raw);
  while (m) {
    const value = Number(m[1]);
    if (Number.isFinite(value)) {
      const unit = normalizeUnit(m[2] || '');
      out.push({ value, unit: UNIT_ALIAS[unit] ?? unit });
    }
    m = re.exec(raw);
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// 合并剂量文本的拆分口径集中在 utils/inductionText，供汇总与备注排版共用；此处 re-export 保持对外 API。

/** 解析药物浓度：mg/ml、μg/ml 与百分比浓度（1% 按 10mg/ml）统一折算成 μg/ml。 */
function parseConcentration(text: unknown): ConcentrationInfo | null {
  const raw = String(text ?? '')
    .replace(/\s+/g, '')
    .replace(/ug/gi, 'μg');
  const match = raw.match(/^(\d+(?:\.\d+)?)(μg|mg)\/ml$/i);
  if (match) {
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0) return null;
    const unit = match[2].toLowerCase() === 'mg' ? 'mg' : 'μg';
    return { ugPerMl: unit === 'mg' ? value * 1000 : value, unit };
  }
  const percent = raw.match(/^(\d+(?:\.\d+)?)%$/);
  if (percent) {
    const value = Number(percent[1]);
    if (!Number.isFinite(value) || value <= 0) return null;
    // 临床常见的质量体积百分比：1% = 10mg/ml = 10000μg/ml
    return { ugPerMl: value * 10000, unit: 'mg' };
  }
  return null;
}

/** 从剂量文本中取剂量单位；速率单位（ml/h、μg/kg/min）与百分比不算总量单位。 */
function doseUnitFromText(text: unknown): string {
  const parsed = parseDoseText(text);
  if (!parsed || !parsed.baseUnit || parsed.isPercent || parsed.timeBase) return '';
  if (isVolumeUnit(parsed.baseUnit)) return '';
  return canonicalUnit(parsed.baseUnit);
}

/**
 * 取药库为该药配置的剂量单位：优先默认剂量/常用剂量中的单位，
 * 其次持续泵注方案的目标剂量单位（μg/kg/h → μg、mg/kg/h → mg），最后由浓度推导。
 */
export function preferredDoseUnit(drug: DrugPreset | null): string {
  if (!drug) return '';
  for (const text of [drug.defaultDose, ...(drug.commonDoses ?? [])]) {
    const unit = doseUnitFromText(text);
    if (unit) return unit;
  }
  const rule = findInfusionConfigRule(drug.name);
  if (rule) {
    const match = String(rule.doseUnitText).match(/^\s*(μg|ug|mcg|mg|g)\s*\//i);
    if (match) return canonicalUnit(match[1]);
  }
  const concentration = parseConcentration(drug.defaultConcentration);
  return concentration ? concentration.unit : '';
}

/** 把任意给药来源的剂量换算成该药在药库中的剂量单位。 */
function convertDrugAmount(
  value: number,
  rawUnit: string,
  preferredUnit: string,
  concentrationText?: string
): { value: number; unit: string } | null {
  const from = canonicalUnit(rawUnit);
  if (!from || !Number.isFinite(value)) return null;
  const to = canonicalUnit(preferredUnit) || from;
  if (from === to) return { value, unit: to };

  if (isMassUnit(from) && isMassUnit(to)) {
    return { value: (value * MASS_TO_UG[from]) / MASS_TO_UG[to], unit: to };
  }

  if (isVolumeUnit(from) && isVolumeUnit(to)) {
    const factor = from === 'L' && to === 'ml' ? 1000 : from === 'ml' && to === 'L' ? 1 / 1000 : 1;
    return { value: value * factor, unit: to };
  }

  const concentration = parseConcentration(concentrationText);
  if (!concentration) return null;
  if (isVolumeUnit(from) && isMassUnit(to)) {
    const volumeMl = from === 'L' ? value * 1000 : value;
    return { value: (volumeMl * concentration.ugPerMl) / MASS_TO_UG[to], unit: to };
  }
  if (isMassUnit(from) && isVolumeUnit(to)) {
    const volumeMl = (value * MASS_TO_UG[from]) / concentration.ugPerMl;
    return { value: to === 'L' ? volumeMl / 1000 : volumeMl, unit: to };
  }
  return null;
}

interface PushAmountOptions {
  name: string;
  amount: number;
  rawUnit: string;
  concentration?: string;
  method: DoseMethod;
  detail: string;
  drugList: DrugPreset[];
}

/* ------------------------------------------------------------------ *
 * 七氟烷消耗量（见 SPEC 4.5）
 *   气态七氟烷(mL) = 吸入浓度(体积分数) × 新鲜气体流量(mL/min) × 时间(min)
 *   新鲜气体流量直接录入在七氟烷用药的「新鲜气体流量」（L/min）字段，
 *   不再由氧流量 + 氧浓度倒推。
 *   液态消耗量(mL) = 气态量(mL) ÷ 168（1mL 液态七氟烷 ≈ 168mL 气态）
 * 浓度按体积分数代入（2% → 0.02）。流量或浓度缺失、区间浓度时不猜算。
 * ------------------------------------------------------------------ */

const SEVO_GAS_ML_PER_LIQUID_ML = 168;

/** 七氟烷药名识别：覆盖药库名、同义字与英文简称 */
export function isSevoflurane(name?: string | null): boolean {
  const normalized = String(name ?? '')
    .replace(/\s+/g, '')
    .toLowerCase();
  return normalized.includes('七氟烷') || normalized.includes('七氟醚') || normalized.includes('sevo');
}

/** 氧气吸入记录名识别（兼容带单位后缀的手输药名与英文别名） */
export function isOxygenInhalationRecord(name?: string | null): boolean {
  const normalized = String(name ?? '')
    .replace(/\s+/g, '')
    .toLowerCase();
  return (
    isOxygenInhalation(name) ||
    normalized === 'o2' ||
    ((normalized.includes('氧气') || normalized.includes('oxygen')) && !isSevoflurane(name))
  );
}

/** 单一百分数（2%、2 %、50）可解析；区间浓度（1%~3%）返回 null */
function parsePercentValue(text: unknown): number | null {
  const match = String(text ?? '')
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*%?$/);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 && value <= 100 ? value : null;
}

/** 解析新鲜气体流量文本：L/min → ×1000，ml/min 原值；裸数值按 L/min 处理 */
export function parseFreshFlowMlMin(text: unknown): number | null {
  const parsed = parseDoseText(text);
  if (!parsed || !(parsed.value > 0)) return null;
  if (parsed.baseUnit === 'L' && (!parsed.timeBase || parsed.timeBase === 'min')) {
    return parsed.value * 1000;
  }
  if (parsed.baseUnit === 'ml' && parsed.timeBase === 'min') return parsed.value;
  if (!parsed.baseUnit && !parsed.timeBase) return parsed.value * 1000;
  return null;
}

export interface SevofluraneConsumption {
  liquidMl: number | null;
  detail: string;
  reason?: string;
}

/**
 * 按七氟烷各时段的吸入浓度与记录中的新鲜气体流量计算液态消耗量。
 * 流量或浓度缺失、区间浓度时不给结果，交汇总看板列入「未统计」。
 *
 * 新鲜气体流量是整台麻醉机的全局设定：同一张单上所有七氟烷时段共用同一个流量。
 * 实际录入中，画布泳道拖拽创建、历史数据或多次确认可能留下未填流量的空白七氟烷记录，
 * 而流量只填在其中一条上。此时不能用某条空白记录否定整单，否则明明面板里有流量却报
 * 「未填写」。故先从全部七氟烷记录中取一个有效流量作为回退值，每条时段优先用自身的、
 * 为空时回退到该值；只有所有时段都没有可用流量时才判为未填。
 */
export function calculateSevofluraneConsumption(
  timeline: Partial<Page1Data['timeline']> | undefined,
  options: { freshGasFlowText?: string | null } = {}
): SevofluraneConsumption {
  const sevoMeds = (timeline?.medications || []).filter(
    (med) => isSevoflurane(med.name) && isIntervalMed(med)
  );
  // 单一真值来源：整单级新鲜气体流量（timeline.freshGasFlowText），面板录入即写入并随整单持久化。
  // 刷新、换药名、记录是否带流量都不影响——汇总始终从这里读，不再依赖易失的组件草稿状态。
  const recordFlowMlMin = parseFreshFlowMlMin(timeline?.freshGasFlowText);
  // 兼容回退：整单字段尚未写入的历史数据，从七氟烷记录的 concentration 取第一个有效流量。
  // 来源不限于 interval 记录——旧数据把流量填在 bolus 类型的七氟烷上时同样要能取到。
  const allSevoFlows = (timeline?.medications || [])
    .filter((med) => isSevoflurane(med.name))
    .map((med) => parseFreshFlowMlMin(med.concentration));
  // 调用方动态草稿（正在录入、尚未写入整单）作为最高优先级，保证边录边算。
  const draftFlowMlMin = parseFreshFlowMlMin(options.freshGasFlowText);
  const fallbackFlowMlMin =
    draftFlowMlMin ?? recordFlowMlMin ?? allSevoFlows.find((v): v is number => v !== null) ?? null;

  const segments: Array<{
    percent: number | null;
    freshFlowMlMin: number | null;
    startMin: number;
    endMin: number;
  }> = [];
  for (const med of sevoMeds) {
    const freshFlowMlMin =
      parseFreshFlowMlMin(med.concentration) ?? fallbackFlowMlMin;
    for (const seg of getMedSegments(med)) {
      segments.push({
        percent: parsePercentValue(seg.doseText || med.doseText),
        freshFlowMlMin,
        startMin: seg.startMin,
        endMin: seg.endMin,
      });
    }
  }
  if (segments.length === 0) {
    return { liquidMl: null, detail: '', reason: '未录入七氟烷吸入时段' };
  }

  let gasMl = 0;
  const parts: string[] = [];
  for (const seg of segments) {
    if (seg.percent === null || seg.endMin <= seg.startMin) {
      return {
        liquidMl: null,
        detail: '',
        reason: '七氟烷吸入浓度为区间值或无法解析，无法计算消耗量',
      };
    }
    if (seg.freshFlowMlMin === null) {
      // 区分「完全没填」与「流量位误填了区间浓度（如 1%~3%）」，后者给出明确改填指引。
      const flowCell = (sevoMeds[0]?.concentration ?? '').trim();
      const misFilledRange = /\d\s*%\s*~/.test(flowCell);
      return {
        liquidMl: null,
        detail: '',
        reason: misFilledRange
          ? '七氟烷「新鲜气体流量」误填成区间浓度，请改为数值（单位 L/min，如 5），再算消耗量'
          : '七氟烷未填写新鲜气体流量（L/min），无法计算消耗量',
      };
    }
    const minutes = seg.endMin - seg.startMin;
    gasMl += (seg.percent / 100) * seg.freshFlowMlMin * minutes;
    parts.push(`${seg.percent}%@${round2(seg.freshFlowMlMin)}ml/min×${round2(minutes)}min`);
  }

  const liquidMl = gasMl / SEVO_GAS_ML_PER_LIQUID_ML;
  return {
    liquidMl,
    detail: `${parts.join(' + ')} → 气态${round2(gasMl)}mL ÷168 = ${round2(liquidMl)}mL 液态`,
  };
}

/**
 * 汇总整页时间轴：累计药量（按药名 + 药库剂量单位聚合）、入量、出量、平衡、未统计项。
 * @param weightKg 患者体重；含 /kg 的速率单位必须提供，否则不计算
 */
export function summarizeTimeline(
  timeline: Partial<Page1Data['timeline']> | undefined,
  options: {
    weightKg?: number | null;
    drugList?: DrugPreset[];
    /** 面板当前录入的七氟烷新鲜气体流量（草稿），未写入记录时也应参与计算 */
    freshGasFlowText?: string | null;
  } = {}
): SummaryResult {
  const weight = Number(options.weightKg);
  const hasWeight = Number.isFinite(weight) && weight > 0;
  const drugList = options.drugList ?? COMMON_ANESTHESIA_DRUGS;

  const drugs = new Map<string, DrugTotal>();
  const unresolved: UnresolvedItem[] = [];
  const sevo = calculateSevofluraneConsumption(timeline, {
    freshGasFlowText: options.freshGasFlowText,
  });

  const pushDrugAmount = ({
    name,
    amount,
    rawUnit,
    concentration,
    method,
    detail,
    drugList: library,
  }: PushAmountOptions) => {
    const preset = findDrugPresetByName(name, library);
    // 同药名只占一行：别名与标准名归一到药库名，单次 / 持续、不同途径不再拆行
    const key = preset?.name || String(name ?? '').trim() || '未命名';
    const preferred = preferredDoseUnit(preset);
    const concentrationText = String(concentration ?? '').trim() || preset?.defaultConcentration || '';
    const converted = convertDrugAmount(amount, rawUnit, preferred, concentrationText);
    if (!converted) {
      unresolved.push({
        kind: 'med',
        name: key,
        text: `${detail}（${rawUnit || '无单位'}）`,
        reason: isVolumeUnit(rawUnit)
          ? '体积剂量缺少可解析的药物浓度，不能换算为药库剂量单位'
          : '剂量单位与药库剂量单位无法换算',
      });
      return;
    }

    const withConversion =
      converted.unit === canonicalUnit(rawUnit)
        ? detail
        : `${detail} → ${round2(converted.value)}${converted.unit}`;
    const prev = drugs.get(key);
    if (!prev) {
      drugs.set(key, {
        name: key,
        total: round2(converted.value),
        unit: converted.unit,
        method,
        detail: withConversion,
        concentration: concentrationText || undefined,
      });
      return;
    }
    if (prev.total === null) {
      prev.detail = `${prev.detail}；${withConversion}`;
      return;
    }
    // 同一药品理论上只会换算到同一个药库单位；若历史数据混用了单位，
    // 能按质量/体积换算的就先换算再累加，避免把 ml 和 mg 直接相加。
    const rebased =
      prev.unit === converted.unit
        ? { value: prev.total }
        : convertDrugAmount(prev.total, prev.unit, converted.unit, concentrationText);
    if (!rebased) {
      prev.total = null;
      prev.detail = `${prev.detail}；${withConversion}（单位不一致，未合并）`;
      return;
    }
    prev.total = round2(rebased.value + converted.value);
    prev.unit = converted.unit;
    prev.method = method;
    prev.detail = `${prev.detail}；${withConversion}`;
  };

  for (const med of timeline?.medications || []) {
    // 氧气吸入按流量 / 氧浓度记录，本就没有药物总量口径；不进汇总，也不进「未统计」提醒。
    if (isOxygenInhalationRecord(med.name)) continue;
    // 其余吸入药按浓度记录，没有「药物总量」口径，进未统计清单
    if (
      isInhalationAgent(med.name) ||
      isInhalationAgent(med.name) ||
      (isIntervalMed(med) && med.type === 'inhalation')
    ) {
      // 七氟烷按浓度 × 新鲜气流量 × 时间单独折算液态消耗量，已在看板单列展示
      if (isSevoflurane(med.name) && sevo.liquidMl !== null) continue;
      const text = isBolusMed(med)
        ? med.doseText
        : getMedSegments(med).map((s) => s.doseText).filter(Boolean).join(' / ');
      unresolved.push({
        kind: 'med',
        name: med.name,
        text,
        reason:
          isSevoflurane(med.name) && sevo.reason
            ? sevo.reason
            : '吸入药按浓度记录，不计药物总量',
      });
      continue;
    }

    // 「麻醉诱导」是给药场景标签，不是药物本身：标签永不入药量。
    // 只有其 inductionItems 中登记的具体药物才按药名拆分，再与单次 / 持续用药合并。
    const medName = String(med.name ?? '').trim();
    const isInductionLabel = isInductionLabelMed(medName, med.isInduction);
    if (isInductionLabel) {
      // 优先用结构化明细；老数据可能只在 doseText 里写「药名 剂量；药名 剂量」，也要逐药计入
      const structured: InductionDoseItem[] = Array.isArray(med.inductionItems)
        ? med.inductionItems
        : [];
      const items: InductionDoseItem[] =
        structured.length > 0
          ? structured
          : parseInductionDoseText(isBolusMed(med) ? med.doseText : '');
      if (items.length === 0) {
        // 既没有明细也拆不出药名，只有标签与裸数字，不计总量
        unresolved.push({
          kind: 'med',
          name: medName || '麻醉诱导',
          text: isBolusMed(med) ? med.doseText : '',
          reason: '麻醉诱导是给药场景标签，不是药物；请在明细中登记具体药品',
        });
        continue;
      }
      for (const item of items) {
        const parsed = parseDoseText(item.doseText);
        if (!parsed || !parsed.baseUnit || parsed.isPercent || parsed.timeBase) {
          unresolved.push({
            kind: 'med',
            name: item.name || '未命名',
            text: item.doseText,
            reason: parsed ? '剂量缺少可识别总量单位' : '剂量无法解析',
          });
          continue;
        }
        if (parsed.perKg && !hasWeight) {
          unresolved.push({
            kind: 'med',
            name: item.name || '未命名',
            text: item.doseText,
            reason: '诱导剂量含 /kg 但未填体重',
          });
          continue;
        }
        const amount = parsed.value * (parsed.perKg ? weight : 1);
        pushDrugAmount({
          name: item.name,
          amount,
          rawUnit: parsed.baseUnit,
          concentration: item.concentration,
          method: 'amount',
          detail: `${parsed.value}${parsed.baseUnit}×1（麻醉诱导）`,
          drugList,
        });
      }
      continue;
    }

    if (isBolusMed(med)) {
      const parsed = parseDoseText(med.doseText);
      if (!parsed || !parsed.baseUnit || parsed.isPercent || parsed.timeBase) {
        unresolved.push({
          kind: 'med',
          name: med.name,
          text: med.doseText,
          reason: parsed ? '剂量缺少可识别总量单位' : '剂量无法解析',
        });
        continue;
      }
      if (parsed.perKg && !hasWeight) {
        unresolved.push({
          kind: 'med',
          name: med.name,
          text: med.doseText,
          reason: '剂量含 /kg 但未填体重',
        });
        continue;
      }
      const amount = parsed.value * (parsed.perKg ? weight : 1);
      pushDrugAmount({
        name: med.name,
        amount,
        rawUnit: parsed.baseUnit,
        concentration: med.concentration,
        method: 'amount',
        detail: `${parsed.value}${parsed.baseUnit}×1`,
        drugList,
      });
      continue;
    }

    // 持续用药：逐段积分；泵速 ml/h 得到体积后，由浓度换算成药库剂量单位
    const segs = getMedSegments(med);
    let skipped = 0;

    for (const seg of segs) {
      const minutes = seg.endMin - seg.startMin;
      const parsed = parseDoseText(seg.doseText);
      if (minutes <= 0) continue;

      if (!parsed || !parsed.baseUnit || parsed.isPercent) {
        skipped += 1;
        continue;
      }
      if (!parsed.timeBase) {
        // 有单位但没有时间分母：口径不明（可能是单段总量），不计入积分
        skipped += 1;
        continue;
      }
      if (parsed.perKg && !hasWeight) {
        skipped += 1;
        continue;
      }

      const hours = parsed.timeBase === 'h' ? minutes / 60 : minutes;
      const factor = parsed.perKg ? weight : 1;
      const amount = parsed.value * hours * factor;
      pushDrugAmount({
        name: med.name,
        amount,
        rawUnit: parsed.baseUnit,
        concentration: med.concentration,
        method: 'rate',
        detail: `${minutes}min@${parsed.value}${parsed.unit}`,
        drugList,
      });
    }

    if (skipped > 0) {
      const reason = segs.some((s) => {
        const p = parseDoseText(s.doseText);
        return p && p.perKg && !hasWeight;
      })
        ? '含 /kg 速率但未填体重'
        : '分段剂量未标注速率单位（如 20 ml/h）';
      unresolved.push({
        kind: 'med',
        name: med.name,
        text: segs.map((s) => s.doseText || '空').join(' / '),
        reason,
      });
    }
  }

  // 入量：仅 ml 口径进平衡
  const fluidTotals = new Map<string, FluidTotal>();
  const nonMl: FluidTotal[] = [];
  let intakeMl = 0;

  for (const fluid of timeline?.fluids || []) {
    const amounts = extractAmounts(fluid.doseText);
    const ml = amounts.filter((a) => a.unit === 'ml');
    if (ml.length === 0) {
      const first = amounts[0];
      if (first && first.unit) {
        nonMl.push({ name: fluid.name, total: round2(first.value), unit: first.unit });
      } else {
        unresolved.push({
          kind: 'fluid',
          name: fluid.name,
          text: fluid.doseText,
          reason: '剂量无法解析为数值+单位',
        });
      }
      continue;
    }
    const sum = ml.reduce((acc, a) => acc + a.value, 0);
    intakeMl += sum;
    const prev = fluidTotals.get(fluid.name);
    if (prev) prev.total = round2(prev.total + sum);
    else fluidTotals.set(fluid.name, { name: fluid.name, total: round2(sum), unit: 'ml' });
  }

  // 出量：尿量 / 出血 / 失血
  let outputMl = 0;
  for (const out of timeline?.outputs || []) {
    const label = out.label || '';
    const isOutput = /尿|出血|失血/.test(label);
    const amounts = extractAmounts(out.valueText);
    const ml = amounts.filter((a) => a.unit === 'ml');
    if (!isOutput) {
      if (amounts.length === 0) {
        unresolved.push({
          kind: 'output',
          name: label,
          text: out.valueText,
          reason: '记录项无法识别为出入量',
        });
      }
      continue;
    }
    if (ml.length === 0) {
      unresolved.push({
        kind: 'output',
        name: label,
        text: out.valueText,
        reason: '出量未带 ml 单位',
      });
      continue;
    }
    outputMl += ml.reduce((acc, a) => acc + a.value, 0);
  }

  return {
    drugs: [...drugs.values()].sort((a, b) => (b.total ?? 0) - (a.total ?? 0)),
    fluids: [...fluidTotals.values()],
    nonMlFluids: nonMl,
    intakeMl: round2(intakeMl),
    outputMl: round2(outputMl),
    balanceMl: round2(intakeMl - outputMl),
    unresolved,
    sevofluraneMl: sevo.liquidMl === null ? null : round2(sevo.liquidMl),
    sevofluraneDetail: sevo.detail,
  };
}

/** 数值格式化：整数不带小数，其余保留 2 位 */
export function formatAmount(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export type DoseUnitStatus = 'empty' | 'missing' | 'amount' | 'rate';

/**
 * 剂量文本的单位状态（纯判定，不改写数据）。
 * - missing：裸数字，无单位
 * - amount：有剂量单位但无时间分母（如 25 mg）
 * - rate：含时间分母（如 20 ml/h），可积分
 */
export function doseUnitStatus(text: unknown): DoseUnitStatus {
  const parsed = parseDoseText(text);
  if (!parsed) return 'empty';
  if (!parsed.baseUnit) return 'missing';
  if (parsed.timeBase) return 'rate';
  return 'amount';
}
