// 麻醉过程生命体征自动补记的模拟曲线（纯函数、按记录种子确定性生成）。
// 首次数值来自手工真实录入，此后按麻醉阶段连续、平滑、在指定幅度内随机变化：
//   诱导前：收缩压/舒张压/平均动脉压、心率、呼吸均较前一次下降 5~10%；
//   麻醉诱导开始后：平均动脉压较诱导前下降 20~30%；
//   插管后：平均动脉压先回到插管前水平，脉搏随 MAP 回跳同向上升至诱导前基线的 125~130% 后逐步回落；呼吸改为机械通气；
//   心率相对基线（首次手工心率）的变化幅度在 20~50% 之间平滑随机取值，方向与 MAP 一致，
//   绝对值收口在 50~110 次/分，且相邻自动描记不出现相同数值；
//   手术开始后：平均动脉压第一次描记在插管前水平的 -10%~+10%（0.90~1.10）之间随机取值，
//   以后的描记在插管前水平的 -20%~+10%（0.80~1.10）之间平滑随机波动；
//   手术结束（且停药）至拔管/送恢复室之间：平均动脉压逐步恢复至术前（基线）的 110~120%，
//   心率升至诱导前基线的 125~130% 并维持；
//   拔管或「@ 送恢复室」标记后：平均动脉压与心率迅速（一个 5min 采样步长内）回落至诱导前水平（±2.5% 小波动）并保持。
// 所有阶段的目标系数都按分钟连续插值 + 平滑随机噪声，保证不跳跃、且重复计算幂等。

import { STEP_MIN } from '../constants/record';

export interface VitalSimulationMilestones {
  /** 麻醉诱导（麻醉开始）分钟；null 表示尚未记录 */
  anesthesiaStart: number | null;
  /** 插管分钟；null 表示尚未记录 */
  intubation: number | null;
  /** 手术开始分钟；null 表示尚未记录 */
  surgeryStart: number | null;
  /** 手术结束分钟；null 表示尚未记录 */
  surgeryEnd: number | null;
  /** 拔管/送恢复室分钟（两者取最早者，由调用方归一）；null 表示尚未记录 */
  extubation: number | null;
  /** 停药分钟（持续泵注/吸入麻醉药最后一个时段的结束分钟）；null 表示未记录或仍在用药 */
  drugStop?: number | null;
}

export interface VitalPhaseFactors {
  /** 平均动脉压相对「插管前/基线水平」的系数 */
  map: number;
  /** 心率相对基线的系数 */
  hr: number;
  /** 自主呼吸次数相对基线的系数 */
  resp: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** 稳定哈希 [0,1]：同一记录种子 + 通道 + 序号始终得到同一随机数，避免定时器刷新导致数值抖动 */
function hash01(seed: string, channel: number, index: number): number {
  let h = 2166136261;
  const text = `${seed}|${channel}|${index}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= Math.imul(index + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** 按 15min 结点做 smoothstep 插值的平滑随机 [0,1]，相邻 5min 采样点不会突变 */
function smoothNoise(seed: string, channel: number, min: number): number {
  const knot = Math.floor(min / 15);
  const t = (min - knot * 15) / 15;
  return lerp(
    hash01(seed, channel, knot),
    hash01(seed, channel, knot + 1),
    smooth(t)
  );
}

/** 按 30min 结点做 smoothstep 插值的平滑随机 [0,1]（供 15min ETCO2 采样平稳过渡） */
function smoothNoise30(seed: string, channel: number, min: number): number {
  const knot = Math.floor(min / 30);
  const t = (min - knot * 30) / 30;
  return lerp(
    hash01(seed, channel, knot),
    hash01(seed, channel, knot + 1),
    smooth(t)
  );
}

const IND_RAMP_MIN = 5; // 诱导后 5min 内平滑降到诱导后水平（MAP 下降 20~30%）
const INTUB_RAMP_MIN = 15; // 插管后 15min 内逐步回落至诱导后水平
const SURG_RAMP_MIN = 10; // 手术开始首次描记后 10min 内平滑过渡到术中波动带
const SURG_RISE_MIN = 5; // 手术开始后 5min 内心率短暂升至峰值
const SURG_DECLINE_MIN = 20; // 随后 20min 内心率逐步回落
const RECOVERY_DURATION_MIN = 15; // 手术结束且停药后恢复至术前 110~120% 的最短时长
const RECOVERY_DURATION_MAX = 20; // 恢复至术前 110~120% 的最长时长
const RECOVERY_PEAK_MIN = 1.1; // 手术结束至拔管之间的目标上限系数下限（110%）
const RECOVERY_PEAK_MAX = 1.2; // 手术结束至拔管之间的目标上限系数上限（120%）
const POST_EXTUB_DECLINE_MIN = 5; // 拔管后迅速回落至诱导前水平：仅需一个 5min 采样步长
const POST_EXTUB_DECLINE_MAX = 5; // 拔管后迅速回落的最长时长（与最短一致，保证迅速下降）
const POST_EXTUB_BAND = 0.025; // 拔管后最终围绕术前水平的波动幅度（留出整数量化余量，保证显示值在 ±5% 内）

/** 插管 / 拔管心率峰值相对诱导前基线的比例范围（超过诱导前 25~30%） */
export const HR_PEAK_RATIO_MIN = 1.25;
export const HR_PEAK_RATIO_MAX = 1.3;

/** 事件心率峰值比例：按记录种子与事件分钟确定性取 1.25~1.30 */
export function hrPeakRatioAt(seed: string, channel: number, min: number): number {
  return (
    HR_PEAK_RATIO_MIN +
    (HR_PEAK_RATIO_MAX - HR_PEAK_RATIO_MIN) * hash01(seed, channel, min)
  );
}

/** 拔管后心率回落终末目标系数（术前水平 ±2.5%，留整数量化余量保证显示值在 ±5% 内） */
export function postExtubationHrEndFactorAt(seed: string, min: number): number {
  return 1 + POST_EXTUB_BAND * (2 * smoothNoise(seed, 48, min) - 1);
}

/** 手术结束至拔管之间的恢复目标（相对术前基线 110~120%）：按种子与恢复起点确定性取值 */
export function recoveryPeakFactors(
  seed: string,
  startMin: number
): { map: number; hr: number } {
  return {
    map:
      RECOVERY_PEAK_MIN +
      (RECOVERY_PEAK_MAX - RECOVERY_PEAK_MIN) * hash01(seed, 45, startMin),
    hr:
      RECOVERY_PEAK_MIN +
      (RECOVERY_PEAK_MAX - RECOVERY_PEAK_MIN) * hash01(seed, 46, startMin),
  };
}

/** 15~20min 且按整 5min 网格对齐的确定性时长 */
function gridAlignedDuration(
  seed: string,
  channel: number,
  startMin: number,
  minDur: number,
  maxDur: number
): number {
  const alignedEnd = Math.ceil((startMin + minDur) / STEP_MIN) * STEP_MIN;
  const extend =
    alignedEnd + STEP_MIN - startMin <= maxDur &&
    hash01(seed, channel, startMin) >= 0.5
      ? STEP_MIN
      : 0;
  return alignedEnd - startMin + extend;
}

export interface VitalRecoveryWindow {
  /** 恢复起点：手术结束与停药中较晚的一个 */
  startMin: number;
  /** 恢复时长（15~20min，确定性随机） */
  durationMin: number;
}

/**
 * 术后恢复窗口：手术结束且停药后，平均动脉压与心率在 15~20min 内逐步恢复至术前水平。
 * 恢复终点对齐 5min 采样网格（终点落在整 5min 分钟上，时长仍在 15~20min 内）；
 * 只记录到手术结束或只记录到停药时，以已有里程碑为起点；两者皆无返回 null。
 */
export function vitalRecoveryWindow(
  seed: string,
  ms: VitalSimulationMilestones
): VitalRecoveryWindow | null {
  const stops: number[] = [];
  if (ms.surgeryEnd !== null) stops.push(ms.surgeryEnd);
  if (ms.drugStop != null) stops.push(ms.drugStop);
  if (!stops.length) return null;
  const startMin = Math.max(...stops);
  let durationMin = gridAlignedDuration(
    seed,
    7,
    startMin,
    RECOVERY_DURATION_MIN,
    RECOVERY_DURATION_MAX
  );
  // 若拔管早于恢复完成，压缩恢复时长，保证拔管时刻已升至 110~120%
  const extGrid = firstExtubationGridMinute(ms.extubation);
  if (extGrid !== null && extGrid > startMin && extGrid - startMin < durationMin) {
    durationMin = Math.max(STEP_MIN, extGrid - startMin);
  }
  return { startMin, durationMin };
}

export interface VitalExtubationDeclineWindow {
  /** 拔管后回落起点（首个拔管后描记网格点） */
  startMin: number;
  /** 回落时长（15~20min，确定性随机） */
  durationMin: number;
}

/**
 * 拔管/送恢复室后回落窗口：分界后迅速（下一 5min 描记点）回落至诱导前水平并保持。
 * 未记录拔管且未记录「@ 送恢复室」时返回 null。
 */
export function vitalExtubationDeclineWindow(
  seed: string,
  ms: VitalSimulationMilestones
): VitalExtubationDeclineWindow | null {
  const grid = firstExtubationGridMinute(ms.extubation);
  if (grid === null) return null;
  return {
    startMin: grid,
    durationMin: gridAlignedDuration(
      seed,
      49,
      grid,
      POST_EXTUB_DECLINE_MIN,
      POST_EXTUB_DECLINE_MAX
    ),
  };
}

/** 手术开始后第一个 5min 网格描记分钟（首次描记落在该分钟） */
export function firstSurgeryGridMinute(surgeryStart: number | null): number | null {
  return surgeryStart === null ? null : Math.ceil(surgeryStart / STEP_MIN) * STEP_MIN;
}

/** 拔管后回落起点：首个拔管后描记网格点（由拔管分钟向上取整到 5min 网格） */
export function firstExtubationGridMinute(extubationMin: number | null): number | null {
  return extubationMin === null ? null : Math.ceil(extubationMin / STEP_MIN) * STEP_MIN;
}

/** 某个整 5min 分钟的三项阶段系数；milestones 皆为相对同一基线的比例 */
export function vitalPhaseFactorsAt(
  seed: string,
  min: number,
  ms: VitalSimulationMilestones
): VitalPhaseFactors {
  return basePhaseFactorsAt(seed, min, ms);
}
function basePhaseFactorsAt(
  seed: string,
  min: number,
  ms: VitalSimulationMilestones
): VitalPhaseFactors {
  const { anesthesiaStart: ind, intubation: intub, surgeryStart: ss, surgeryEnd: se, extubation: ext } = ms;

  // 诱导前 / 默认：第二次起下降 5~10%，之后在同一范围内平滑波动
  const preMap = 0.9 + 0.05 * smoothNoise(seed, 1, min);
  const preHr = 0.9 + 0.05 * smoothNoise(seed, 11, min);
  const preResp = 0.9 + 0.05 * smoothNoise(seed, 21, min);

  // 诱导后水平：较诱导前下降 20~30% → 0.70~0.80；心率同步轻度下降
  const indMap = 0.7 + 0.1 * smoothNoise(seed, 2, min);
  const indHr = 0.82 + 0.06 * smoothNoise(seed, 12, min);

  // 插管瞬间平均动脉压回到插管前水平（97~100% 基线），再逐步下降至诱导后水平；
  // 脉搏则较插管前基线上升 10~30%，在幅度内平滑随机波动，再逐步回落
  const intubMap = 0.97 + 0.03 * smoothNoise(seed, 3, min);
  const intubHr = 1.1 + 0.2 * smoothNoise(seed, 13, min);

  // 手术开始后：第一次描记在插管前水平的 -10%~+10%（0.90~1.10）；
  // 以后在插管前水平的 -20%~+10%（0.80~1.10）内连续平滑波动。
  const firstSurgMin = firstSurgeryGridMinute(ss);
  const surgFirstMap =
    firstSurgMin === null ? 0.9 : 0.9 + 0.2 * hash01(seed, 4, firstSurgMin);
  const recoveredResp = 0.94 + 0.06 * smoothNoise(seed, 22, min);

  // 指定分钟的术中水平（按 m 取值，保证术后保持/恢复段与术中线平滑衔接）
  const surgeryMapAt = (m: number): number => {
    const later = 0.8 + 0.3 * smoothNoise(seed, 5, m);
    if (firstSurgMin === null) return later;
    const sinceFirst = m - firstSurgMin;
    if (sinceFirst <= 0) return surgFirstMap;
    return lerp(surgFirstMap, later, smooth(sinceFirst / SURG_RAMP_MIN));
  };
  const surgeryHrAt = (m: number): number => {
    if (ss === null) return 0.8 + 0.1 * smoothNoise(seed, 15, m);
    const peak = 0.9 + 0.06 * smoothNoise(seed, 14, m);
    const low = 0.8 + 0.1 * smoothNoise(seed, 15, m);
    const since = m - ss;
    if (since <= SURG_RISE_MIN) {
      return lerp(indHr, peak, smooth(since / SURG_RISE_MIN));
    }
    return lerp(peak, low, smooth((since - SURG_RISE_MIN) / SURG_DECLINE_MIN));
  };

  // 恢复窗口：手术结束（且停药）后 15~20min 内逐步升至术前基线的 110~120% 并维持
  const rec = vitalRecoveryWindow(seed, ms);
  const peaks = rec ? recoveryPeakFactors(seed, rec.startMin) : { map: 1, hr: 1 };
  const peakMap = peaks.map;
  const peakHr = peaks.hr;
  // 手术结束至拔管之间的恢复曲线（相对术毕水平平滑升至 110~120%）
  const preExtubAt = (m: number): { map: number; hr: number } => {
    if (rec === null || m < rec.startMin) {
      return { map: surgeryMapAt(m), hr: surgeryHrAt(m) };
    }
    const t = smooth((m - rec.startMin) / rec.durationMin);
    return {
      map: lerp(surgeryMapAt(rec.startMin), peakMap, t),
      hr: lerp(surgeryHrAt(rec.startMin), peakHr, t),
    };
  };

  // 分段：拔管后 → 由拔管时刻水平迅速（下一 5min 描记点）回落至诱导前水平并保持；
  // 手术结束（且停药）至拔管 → 升至术前 110~120% 并维持；手术已结束未到恢复起点 → 维持术毕水平；
  // 手术中 → 首次描记后平滑过渡到术中波动带；插管后 → 回跳后逐步下降；
  // 诱导后 → 下降至诱导后水平；其余 → 诱导前 5~10% 下降带。
  const extGrid = firstExtubationGridMinute(ext);
  if (extGrid !== null && min >= extGrid) {
    const decline = vitalExtubationDeclineWindow(seed, ms)!;
    const start = preExtubAt(extGrid);
    const t = smooth((min - extGrid) / decline.durationMin);
    const mapEnd = 1 + POST_EXTUB_BAND * (2 * smoothNoise(seed, 47, min) - 1);
    const hrEnd = postExtubationHrEndFactorAt(seed, min);
    return {
      map: lerp(start.map, mapEnd, t),
      hr: lerp(start.hr, hrEnd, t),
      resp: recoveredResp,
    };
  }
  if (rec !== null && min >= rec.startMin) {
    const { map, hr } = preExtubAt(min);
    return { map, hr, resp: recoveredResp };
  }
  if (se !== null && min >= se) {
    return {
      map: surgeryMapAt(min),
      hr: surgeryHrAt(min),
      resp: recoveredResp,
    };
  }
  if (ss !== null && min >= ss) {
    return {
      map: surgeryMapAt(min),
      hr: surgeryHrAt(min),
      resp: preResp,
    };
  }
  if (intub !== null && min >= intub) {
    const since = min - intub;
    // 插管应激使脉搏升至插管前 110~130%，随后与 MAP 回跳后的下降同步回落（方向一致）
    const t = smooth(since / INTUB_RAMP_MIN);
    return {
      map: lerp(intubMap, indMap, t),
      hr: lerp(intubHr, indHr, t),
      resp: ext !== null && min >= ext ? recoveredResp : preResp,
    };
  }
  if (ind !== null && min >= ind) {
    const t = smooth((min - ind) / IND_RAMP_MIN);
    return {
      map: lerp(preMap, indMap, t),
      hr: lerp(preHr, indHr, t),
      resp: preResp,
    };
  }
  return { map: preMap, hr: preHr, resp: preResp };
}

/** 插管后自动机械通气的呼吸频率 f（12~14 次/分，稳定随机） */
export function autoVentFrequency(seed: string, intubationMin: number, minFreq: number, maxFreq: number): number {
  return clamp(
    12 + Math.round(hash01(seed, 31, intubationMin) * 2),
    minFreq,
    maxFreq
  );
}

/** 自动 ETCO2 的中轴线（mmHg）与围绕中轴的波动半幅（35~45） */
export const ETCO2_CENTER = 40;
export const ETCO2_AMPLITUDE = 5;
/** 每 15min 自动 ETCO2 相邻记录的最大步长 */
export const ETCO2_MAX_STEP = 1;

/** 自动 SPO2 的下限（%）：拔管后下降也不低于此值 */
export const SPO2_MIN = 90;
/** 拔管后 SPO2 允许低于术前水平的最大幅度（%） */
export const SPO2_PREOP_DIP_MAX = 3;
/** 每 15min 自动 SPO2 相邻记录的最大步长 */
export const SPO2_MAX_STEP = 1;

/**
 * 拔管后每 15min 自动 SPO2：
 * 以术前水平（首次手工 SPO2）为参照，逐步下降至术前水平或略低 0~3%，
 * 下限 90%，相邻两次记录最多变化 1%，保证平稳过渡、不跳跃、不低于 90。
 */
export function autoSpo2At(
  seed: string,
  min: number,
  preopSpo2: number,
  prevSpo2: number
): number {
  const dip = Math.round(smoothNoise30(seed, 51, min) * SPO2_PREOP_DIP_MAX);
  const target = Math.max(SPO2_MIN, Math.round(preopSpo2) - dip);
  const step = Math.max(
    -SPO2_MAX_STEP,
    Math.min(SPO2_MAX_STEP, target - prevSpo2)
  );
  return Math.max(SPO2_MIN, Math.round(prevSpo2 + step));
}

/** 自动描记心率的绝对值范围（次/分），手工录入不受此限制 */
export const HR_AUTO_MIN = 50;
export const HR_AUTO_MAX = 110;
/** 心率相对首次手工基线的最小 / 最大变化幅度 */
export const HR_AMPLITUDE_MIN = 0.2;
export const HR_AMPLITUDE_MAX = 0.5;

/** 心率相对基线的变化幅度（20~50%），按 30min 结点平滑随机，方向由 MAP 变化方向决定 */
export function autoHrAmplitudeAt(seed: string, min: number): number {
  return (
    HR_AMPLITUDE_MIN +
    (HR_AMPLITUDE_MAX - HR_AMPLITUDE_MIN) * smoothNoise30(seed, 17, min)
  );
}

/**
 * 首次手工记录后的每 15min 自动 ETCO2：
 * 以 40 mmHg 为中轴线，按 30min 平滑噪声在 35~45 内围绕中轴上下平缓起伏，
 * 相邻两次记录最多变化 1 mmHg，步长为 1、平稳过渡、不单向漂移也不跳跃。
 */
export function autoEtco2At(
  seed: string,
  min: number,
  _baseEtco2: number,
  prevEtco2: number
): number {
  const noise = smoothNoise30(seed, 41, min); // [0,1] 平滑随机
  const target = Math.round(
    ETCO2_CENTER + (noise * 2 - 1) * ETCO2_AMPLITUDE
  );
  return Math.round(
    clamp(target, prevEtco2 - ETCO2_MAX_STEP, prevEtco2 + ETCO2_MAX_STEP)
  );
}

/** 每个 5min 步长允许的最大连续变化量，杜绝曲线跳跃 */
export const VITAL_SIMULATION_MAX_STEP = {
  mapRatio: 0.1,
  hrRatio: 0.1,
  resp: 2,
} as const;
