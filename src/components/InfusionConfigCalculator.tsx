// frontend/src/components/InfusionConfigCalculator.tsx
// 持续泵注药统一配置换算卡：配置药量(mg) + 液体总量(50/20 mL) + 目标剂量 + 体重
// → 自动算浓度与泵速，写入当前编辑时段；血管活性药按体重系数配药，
// 其他持续泵注药按当前药物浓度折算配置药量。计算逻辑全部在 utils/infusionRateCalc.ts。

import { useEffect, useMemo, useRef, useState } from 'react';
import QuickDoseButtons from './QuickDoseButtons';
import {
  calculateConfigRate,
  formatRate,
  parseConcentrationUgPerMl,
  type InfusionConfigRule,
} from '../utils/infusionRateCalc';

export interface InfusionConfigCalculatorProps {
  rule: InfusionConfigRule;
  /** 患者体重（kg），从一般资料带入，卡片内只读 */
  weightKg: string;
  /** 当前药物浓度文本：按浓度配药的规则据此 × 液体总量推导配置药量 */
  concentration: string;
  /** 「目标剂量」值，随卡片内输入变化（按规则单位） */
  targetDose: string;
  /** 目标剂量输入回调 */
  onTargetDoseChange: (dose: string) => void;
  /** 当前编辑的时段序号（0 = 第一时段），提示用户改剂量只作用于该段 */
  activeSegmentLabel?: string;
  /** 按配置算出的浓度自动写入「药物浓度」框 */
  onFillConcentration: (concentrationUgPerMl: number) => void;
  /** 按配置算出的泵速自动写入当前时段速率 */
  onFillMainRate: (rate: number) => void;
  /** 点击「添加时段」新增一个后续时段并填入泵速 */
  onFillRate: (rate: number) => void;
}

export default function InfusionConfigCalculator({
  rule,
  weightKg,
  concentration,
  targetDose,
  onTargetDoseChange,
  activeSegmentLabel,
  onFillConcentration,
  onFillMainRate,
  onFillRate,
}: InfusionConfigCalculatorProps) {
  // 液体总量选项：按规则给出（丙泊酚 60/20 mL → 600mg/200mg），缺省 50/20 mL。
  // 换药时本组件随 key={rule.id} 重新挂载，默认取规则首项（丙泊酚默认 60 mL / 600mg）。
  const volumeOptions = rule.volumeOptionsMl?.length ? rule.volumeOptionsMl : [50, 20];
  const [volumeMl, setVolumeMl] = useState<number>(volumeOptions[0]);
  // 配置药物剂量：默认按体重/浓度自动折算，也允许手工覆盖（null = 使用自动值）。
  // 换药时本组件随 key={rule.id} 重新挂载，手工值自动清空并回到自动折算。
  const [manualConfigMg, setManualConfigMg] = useState<string | null>(null);
  const onConfigMgChange = (value: string) => setManualConfigMg(value);
  // 体重只读，始终取「一般资料」中的患者体重；患者体重变化时自动同步重算。
  const weightText = String(weightKg ?? '');

  // 配置药量自动折算：
  // - 血管活性药按体重系数（mg/kg = rule.weightFactorXX）配药；
  // - 其他持续泵注药按当前药物浓度 × 液体总量折算（10mg/ml × 50mL = 500mg）。
  // 未手工覆盖时随体重/浓度/液体量变化即时重算；一旦手工录入则改用手工值，
  // 手工值参与后续浓度与泵速反算，直到点击「恢复自动」或换药。
  const usesWeightFactor =
    rule.weightFactor50 !== undefined && rule.weightFactor20 !== undefined;
  const factor = volumeMl === 20 ? rule.weightFactor20 : rule.weightFactor50;
  const weightNumber = Number(weightText);
  const concentrationUgPerMl = parseConcentrationUgPerMl(concentration);
  const autoConfigMg = usesWeightFactor
    ? weightText.trim() && Number.isFinite(weightNumber) && weightNumber > 0
      ? formatRate(weightNumber * (factor ?? 0))
      : ''
    : concentrationUgPerMl !== null
      ? formatRate((concentrationUgPerMl * volumeMl) / 1000)
      : '';
  const configMg = manualConfigMg ?? autoConfigMg;

  const result = useMemo(
    () =>
      calculateConfigRate({
        rule,
        volumeMl,
        weightKg: weightText,
        targetDose,
        configMg,
      }),
    [rule, volumeMl, weightText, targetDose, configMg]
  );

  // 浓度与泵速自动填入：只在计算输入/结果变化时写一次，避免父组件回填触发循环。
  const lastAutoFill = useRef('');
  useEffect(() => {
    if (!result.ok || result.concentrationUgPerMl === undefined || result.rateMlH === undefined) {
      return;
    }
    const signature = [
      rule.id,
      weightText,
      volumeMl,
      configMg,
      targetDose,
      result.concentrationUgPerMl,
      result.rateMlH,
    ].join('|');
    if (lastAutoFill.current === signature) return;
    lastAutoFill.current = signature;
    onFillConcentration(result.concentrationUgPerMl);
    onFillMainRate(result.rateMlH);
  }, [
    rule.id,
    weightText,
    volumeMl,
    configMg,
    targetDose,
    result.ok,
    result.concentrationUgPerMl,
    result.rateMlH,
    onFillConcentration,
    onFillMainRate,
  ]);

  const rate = result.rateMlH;
  const canAddSegment = result.ok && rate !== undefined;

  // 鼠标悬停在目标剂量上滚动滚轮微调：上滚 +step，下滚 -step，且不小于 0。
  // 步长按规则给出（丙泊酚 0.5，其余缺省 0.01）；无需先聚焦输入框；
  // React 的 onWheel 是被动监听，无法 preventDefault，因此用原生非被动监听挂到输入框。
  const doseWheelStep = rule.doseWheelStep ?? 0.01;
  const doseInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const input = doseInputRef.current;
    if (!input) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const current = Number(targetDose);
      const base = Number.isFinite(current) ? current : 0;
      const delta = event.deltaY < 0 ? doseWheelStep : -doseWheelStep;
      const next = Math.max(0, Math.round((base + delta) * 100) / 100);
      onTargetDoseChange(String(next));
    };
    input.addEventListener('wheel', handleWheel, { passive: false });
    return () => input.removeEventListener('wheel', handleWheel);
  }, [targetDose, onTargetDoseChange, doseWheelStep]);

  return (
    <div className="no-print mt-2 rounded-lg border border-teal-200 bg-teal-50/70 p-2">
      <div className="text-[11px] font-medium text-teal-800">
        持续泵注配置换算 · {rule.name}
        {activeSegmentLabel && (
          <span className="ml-1.5 rounded bg-teal-600 px-1.5 py-0.5 text-[10px] font-normal text-white">
            当前编辑：{activeSegmentLabel}
          </span>
        )}
      </div>

      {/* 目标剂量 / 体重 / 配置药物剂量 / 常用剂量 / 添加时段，标签后紧跟录入控件 */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <label className="flex items-center gap-1.5">
          <span className="shrink-0 text-[11px] text-slate-600">目标剂量</span>
          <input
            ref={doseInputRef}
            type="number"
            min={0}
            step="0.01"
            value={targetDose}
            onChange={(e) => onTargetDoseChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            title={`鼠标悬停后滚轮调整，步长 ${doseWheelStep}`}
            className="w-16 rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
          />
          <span className="text-[10px] text-slate-500">{rule.doseUnitText}</span>
        </label>

        <label className="flex items-center gap-1.5">
          <span className="shrink-0 text-[11px] text-slate-600">体重</span>
          <input
            type="text"
            readOnly
            value={weightText}
            placeholder="—"
            title="体重取自一般资料，不可手动修改"
            className="w-16 cursor-default rounded border border-slate-300 bg-slate-50/60 px-1.5 py-1 text-[11px] outline-none"
          />
          <span className="text-[10px] text-slate-500">kg</span>
        </label>

        <label className="flex items-center gap-1">
          <span className="shrink-0 text-[11px] text-slate-600">配置药物剂量</span>
          <input
            type="text"
            inputMode="decimal"
            value={configMg}
            placeholder={usesWeightFactor ? '' : '按浓度折算'}
            onChange={(e) => onConfigMgChange(e.target.value)}
            title="默认由体重 / 浓度与液体量自动折算，也可直接手工修改；换药后恢复自动折算"
            className={`w-14 rounded border px-1.5 py-1 text-[11px] ${
              manualConfigMg !== null
                ? 'border-teal-400 bg-white text-teal-900'
                : 'border-slate-300 bg-slate-50/60'
            }`}
          />
          <span className="text-[10px] text-slate-500">mg /</span>
          <select
            value={volumeMl}
            onChange={(e) => setVolumeMl(Number(e.target.value))}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            className="rounded border border-slate-300 bg-white px-1 py-1 text-[11px]"
          >
            {volumeOptions.map((volume) => (
              <option key={volume} value={volume}>
                {volume}
              </option>
            ))}
          </select>
          <span className="text-[10px] text-slate-500">mL</span>
        </label>

        <span className="flex items-center gap-1">
          <span className="shrink-0 text-[11px] text-slate-600">常用剂量</span>
          <strong className="font-mono text-[10px] font-normal text-slate-700">
            {rule.doseMin}~{rule.doseMax} {rule.doseUnitText}
          </strong>
        </span>

        <button
          type="button"
          disabled={!canAddSegment}
          title="新增一个后续时段并填入当前泵速"
          onClick={() => rate !== undefined && onFillRate(rate)}
          className="rounded border border-teal-600 bg-teal-600 px-2 py-1 text-[11px] font-medium text-white cursor-pointer hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          + 添加时段
        </button>
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-2">
        <QuickDoseButtons
          doses={rule.commonDoses?.map((d) => String(d))}
          currentValue={targetDose}
          onPick={onTargetDoseChange}
        />
        {!result.ok && (
          <span className="text-[10px] text-amber-700">{result.reason}</span>
        )}
        {result.ok && result.outsideDoseRange && (
          <span className="text-[10px] text-amber-700">目标剂量超出常用范围，请核对</span>
        )}
      </div>
    </div>
  );
}
