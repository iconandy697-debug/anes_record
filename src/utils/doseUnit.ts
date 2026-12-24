import type { DrugPreset } from '../data/anesthesiaDrugs';

// 给药方式：与表单下拉一致（induction 为麻醉诱导，单独一组药物）。
export type MedFormType = 'continuous' | 'bolus' | 'induction' | 'inhalation';

// 持续泵注的「输注速度」统一按泵速 ml/h 记录（临床按泵速读数），
// 不再沿用药品浓度单位（10mg/ml 推导出 mg 会把泵速误当成药量）。
export const INFUSION_RATE_UNIT = 'ml/h';

// 氧气吸入记录的是氧流量，固定单位为 L/min，没有药物浓度。
export const OXYGEN_FLOW_UNIT = 'L/min';
// 除氧气以外的吸入麻醉药，浓度单位统一为 %
export const INHALATION_AGENT_UNIT = '%';
export function isOxygenInhalation(name?: string | null): boolean {
  const normalized = String(name ?? '').replace(/\s+/g, '');
  return normalized === '氧气吸入' || normalized === '氧气';
}
// 吸入麻醉药名称识别：覆盖药库名与常见同义写法，便于手输药名时也能带出 % 单位。
export function isInhalationAgent(name?: string | null): boolean {
  const normalized = String(name ?? '').replace(/\s+/g, '').toLowerCase();
  return ['七氟烷', '七氟醚', '地氟烷', '异氟烷', '安氟烷', '恩氟烷', '氧化亚氮', '笑气', 'sevoflurane', 'sevo'].some(
    (key) => normalized.includes(key)
  );
}

// 是否按「吸入」给药方式处理：氧气吸入与吸入麻醉药都归入吸入，
// 用于给药方式下拉显示与强制切换（单位仍按药名区分为 L/min 与 %）。
export function isInhalationRouteDrug(name?: string | null): boolean {
  return isOxygenInhalation(name) || isInhalationAgent(name);
}

// 把剂量文本拆成「可编辑数值 + 固定单位」；单位由给药方式与药品带出，界面上只读不可删。
// 微克单位统一使用标准符号 μg（兼容历史数据中的 ug）。
export function splitDoseText(text: string): { value: string; unit: string } {
  const raw = String(text ?? '').trim();
  // 允许结尾小数点（如「1. %」），否则逐字符录入 1.5 时小数点会被吞进单位
  const match = raw.match(/^(\d+(?:\.\d*)?)\s*(.*)$/);
  const value = match ? match[1] : '';
  const unit = (match ? match[2] : raw).trim().replace(/ug/gi, 'μg');
  return { value, unit };
}

// 把药物浓度拆成「可编辑数值 + 只读单位」。兼容区间浓度（如 1%~3% → 1~3 / %）。
export function splitConcentrationText(text: string): { value: string; unit: string } {
  const raw = String(text ?? '').trim();
  const rangeMatch = raw.match(/^(\d+(?:\.\d+)?)\s*%\s*~\s*(\d+(?:\.\d+)?)\s*%\s*$/);
  if (rangeMatch) return { value: `${rangeMatch[1]}~${rangeMatch[2]}`, unit: '%' };
  const match = raw.match(/^(\d+(?:\.\d*)?)\s*([\s\S]*)$/);
  if (match) {
    return { value: match[1], unit: match[2].trim().replace(/ug/gi, 'μg') };
  }
  return { value: raw, unit: '' };
}

// 从药品默认剂量/浓度推导剂量单位；当前剂量文本已带单位时优先沿用。
export function doseUnitFromPreset(
  preset: DrugPreset | null,
  doseText: string,
  concentration?: string
): string {
  const fromText = splitDoseText(doseText).unit;
  if (fromText) return fromText;
  if (preset) {
    const fromPreset = splitDoseText(String(preset.defaultDose ?? '')).unit;
    if (fromPreset) return fromPreset;
  }
  const conc = String(concentration || preset?.defaultConcentration || '').trim();
  const unitMatch = conc.match(/(\d+(?:\.\d+)?)\s*([a-zA-Zμ%]+)/);
  return unitMatch ? unitMatch[2].replace(/ug/gi, 'μg') : '';
}

// 界面上固定显示的单位：持续泵注恒为 ml/h，氧气吸入恒为 L/min，其余按剂量文本 / 预设 / 浓度推导。
export function resolveDoseUnit(
  type: MedFormType,
  preset: DrugPreset | null,
  doseText: string,
  concentration?: string,
  drugName?: string
): string {
  const name = drugName ?? preset?.name;
  if (isOxygenInhalation(name)) return OXYGEN_FLOW_UNIT;
  // 吸入麻醉药（即使给药方式仍是持续泵注）也用 %，不再显示 ml/h
  if (type === 'inhalation' || preset?.defaultType === 'inhalation' || isInhalationAgent(name)) {
    return INHALATION_AGENT_UNIT;
  }
  if (type === 'continuous') return INFUSION_RATE_UNIT;
  return doseUnitFromPreset(preset, doseText, concentration);
}

// 确保剂量文本带单位：已带单位则原样返回（不覆盖历史显式单位），否则按给药方式补上。
export function ensureDoseUnit(
  doseText: string,
  concentration?: string,
  type?: MedFormType,
  forcedUnit?: string
): string {
  const raw = String(doseText ?? '').trim();
  if (!raw) return raw;
  const parsed = splitDoseText(raw);
  if (parsed.unit) {
    return parsed.value.endsWith('.') ? `${parsed.value.slice(0, -1)} ${parsed.unit}` : raw;
  }
  const unit = forcedUnit || (type === 'continuous' ? INFUSION_RATE_UNIT : doseUnitFromPreset(null, raw, concentration));
  return unit ? `${parsed.value.replace(/\.$/, '')} ${unit}` : raw;
}

// 选择预设药品时：剂量取默认数值并带上单位。
export function doseTextFromPreset(preset: DrugPreset): string {
  return ensureDoseUnit(
    String(preset.defaultDose ?? '').trim(),
    String(preset.defaultConcentration ?? ''),
    preset.defaultType
  );
}

// 切换给药方式时：切到持续泵注要丢掉旧的剂量单位，单位改由泵速 ml/h 决定。
export function retypeDoseText(doseText: string, nextType: MedFormType): string {
  const parsed = splitDoseText(doseText);
  if (nextType === 'continuous' && parsed.unit) return parsed.value;
  return doseText;
}

// 时间轴内联编辑器提交时：持续泵注补 ml/h，氧气吸入补 L/min，其它情况原样返回。
export function withInfusionRateUnit(text: string, type?: string, drugName?: string): string {
  const raw = String(text ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return raw;
  if (isOxygenInhalation(drugName)) return `${raw} ${OXYGEN_FLOW_UNIT}`;
  if (type === 'continuous') return `${raw} ${INFUSION_RATE_UNIT}`;
  return raw;
}
