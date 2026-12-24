// 由平均动脉压反推收缩压 / 舒张压。
// 移植自 map.py 的 estimate_bp_auto_switch：心率接近基线走经典 1/3 MAP 公式，
// 心率明显偏离时启用收缩期占比修正；两者都保持基线脉压/舒张压之比 k 不变。

import { BP_VALUE_MAX } from './timelineGeometry';
import type { VitalPoint } from '../types/record';

/** 首次同时录入收缩压、舒张压、心率的采样点即为基线。 */
export interface BpBaseline {
  min: number;
  sbp: number;
  dbp: number;
  hr: number;
}

export interface MapBpEstimate {
  sbp: number;
  dbp: number;
  branch: 'classic' | 'hr_corrected';
  note: string;
  hr: number;
}

const isValid = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0;

/** 取时间最早且三项齐全、收缩压高于舒张压的采样点作为基线；找不到返回 null。 */
export function findBpBaseline(vitals: VitalPoint[]): BpBaseline | null {
  const candidates = vitals
    .filter((v) => v.autofilled !== true)
    .filter(
      (v) =>
        isValid(v.sbp) &&
        isValid(v.dbp) &&
        isValid(v.hr) &&
        Number(v.sbp) > Number(v.dbp)
    )
    .sort((a, b) => a.min - b.min);
  const first = candidates[0];
  if (!first) return null;
  return {
    min: first.min,
    sbp: Number(first.sbp),
    dbp: Number(first.dbp),
    hr: Number(first.hr),
  };
}

/** 取指定分钟之前最近一个已录入心率的采样点；没有返回 null。 */
export function findPreviousHr(vitals: VitalPoint[], min: number): number | null {
  const previous = vitals
    .filter((v) => v.min < min && isValid(v.hr))
    .sort((a, b) => b.min - a.min)[0];
  return previous ? Number(previous.hr) : null;
}

/** 收缩期占心动周期的比例，钳制在 0.25~0.45（与 map.py 一致）。 */
function systolicFraction(hr: number): number {
  const cycle = 60.0 / hr;
  const ts = 0.32 + 0.0008 * hr;
  return Math.min(Math.max(ts / cycle, 0.25), 0.45);
}

const clampToBpRange = (v: number): number =>
  Math.max(20, Math.min(BP_VALUE_MAX, Math.round(v)));

/**
 * 以基线血压/心率为参照，由当前 MAP 反推 SBP/DBP。
 * hrAtMin 为落点时刻已录入的心率；缺失时回退到基线心率（走经典分支）。
 */
export function estimateBpFromMap(
  baseline: BpBaseline,
  mapValue: number,
  hrAtMin?: number | null
): MapBpEstimate {
  const k = (baseline.sbp - baseline.dbp) / baseline.dbp;
  const hr = isValid(hrAtMin) ? Number(hrAtMin) : baseline.hr;

  let sbp: number;
  let dbp: number;
  let branch: MapBpEstimate['branch'];
  let note: string;

  if (Math.abs(hr - baseline.hr) <= 20) {
    // MAP = (SBP + 2*DBP)/3，SBP = DBP*(1+k)
    dbp = (3 * mapValue) / (k + 3);
    sbp = dbp * (1 + k);
    branch = 'classic';
    note = '心率接近基线，按经典 1/3 MAP 公式反推';
  } else {
    // MAP = fs*SBP + fd*DBP，SBP = DBP*(1+k)
    const fs = systolicFraction(hr);
    const fd = 1 - fs;
    dbp = mapValue / (fs * (1 + k) + fd);
    sbp = dbp * (1 + k);
    branch = 'hr_corrected';
    note = '心率偏离基线，按收缩期占比修正反推（趋势参考）';
  }

  const safeDbp = clampToBpRange(dbp);
  const safeSbp = Math.max(clampToBpRange(sbp), Math.min(BP_VALUE_MAX, safeDbp + 1));
  return { sbp: safeSbp, dbp: safeDbp, branch, note, hr };
}
