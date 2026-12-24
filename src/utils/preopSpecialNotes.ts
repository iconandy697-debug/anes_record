// 术前特殊情况勾选模板：与 option_lib / build_text 逻辑对齐，生成文本写入
// page1.patient.specialNotes（术前特殊情况字段）。

export interface PreopSpecialOption {
  key: string;
  /** 面板显示的简短标签 */
  label: string;
  /** 生成文本时使用的完整描述 */
  text: string;
}

export const PREOP_SPECIAL_OPTIONS: PreopSpecialOption[] = [
  { key: 'hbp', label: '高血压', text: '高血压病史，目前血压控制稳定' },
  { key: 'dm', label: '2型糖尿病', text: '2型糖尿病病史，血糖控制尚可' },
  { key: 'ihd', label: '冠心病/支架术后', text: '冠心病/冠脉支架术后，病情稳定' },
  { key: 'af', label: '房颤', text: '房颤病史，节律控制稳定，评估血栓风险' },
  { key: 'copd', label: '慢阻肺/哮喘', text: '慢阻肺/哮喘，近期无急性发作' },
  { key: 'osa', label: '睡眠呼吸暂停', text: '睡眠呼吸暂停，存在通气困难风险' },
  { key: 'diff_airway', label: '困难气道风险', text: '存在困难气道风险' },
  { key: 'prev_diff_intub', label: '既往困难插管史', text: '既往困难插管史' },
  {
    key: 'anticoag',
    label: '抗血小板/抗凝',
    text: '长期抗血小板/抗凝治疗，已按规范术前调整',
  },
  {
    key: 'vte',
    label: '静脉血栓',
    text: '静脉血栓病史/新发远端静脉血栓，血栓风险升高',
  },
  { key: 'coag_abn', label: '凝血功能异常', text: '凝血功能异常，出血风险增高' },
  { key: 'allergy', label: '麻醉药过敏史', text: '既往麻醉药物过敏史，术前规避致敏药物' },
  {
    key: 'mh',
    label: '恶性高热史',
    text: '恶性高热家族史/既往发作史，术中避免诱发药物',
  },
  {
    key: 'opioid_tol',
    label: '阿片耐受',
    text: '阿片耐受，术中镇痛方案酌情调整',
  },
  { key: 'full_stomach', label: '饱胃', text: '饱胃，误吸风险高' },
  {
    key: 'elderly_frail',
    label: '高龄衰弱',
    text: '高龄、衰弱，脏器储备功能差',
  },
  {
    key: 'ckd',
    label: '肾功能不全',
    text: '肾功能不全，药物按肾功能调整，监测内环境',
  },
];

/** 未勾选任何项时的默认描述 */
export const EMPTY_PREOP_SPECIAL_TEXT =
  '术前评估无特殊基础疾患，气道评估正常，无麻醉药过敏、无恶性高热家族史，无抗凝等特殊用药，无饱胃，麻醉无特殊高危因素。';

/** 常规收尾语 */
const DEFAULT_SUFFIX = '；气道评估正常，无其他特殊麻醉相关高危因素，术中严密监测。';
/** 困难气道时的收尾语：不再写「气道评估正常」，改为监测气道与循环 */
const DIFFICULT_AIRWAY_SUFFIX = '；无其他特殊麻醉相关高危因素，术中严密监测气道与循环。';
/** 饱胃合并困难气道的极高风险提示 */
const HIGH_RISK_NOTE =
  '【饱胃合并困难气道，属于极高误吸风险，备好快速顺序诱导+困难气道应急方案】';

/**
 * 按勾选的 key 生成术前特殊情况文本。
 * 未勾选返回默认描述；困难气道改用对应收尾语；饱胃合并困难气道追加极高风险提示。
 */
export function buildPreopSpecialText(selectedKeys: string[]): string {
  const selected = new Set(selectedKeys);
  const parts = PREOP_SPECIAL_OPTIONS.filter((o) => selected.has(o.key));
  if (parts.length === 0) return EMPTY_PREOP_SPECIAL_TEXT;

  const hasDiffAirway = selected.has('diff_airway') || selected.has('prev_diff_intub');
  const hasFullStomach = selected.has('full_stomach');

  const suffix = hasDiffAirway ? DIFFICULT_AIRWAY_SUFFIX : DEFAULT_SUFFIX;
  let text = parts.map((o) => o.text).join('，') + suffix;
  if (hasDiffAirway && hasFullStomach) text += HIGH_RISK_NOTE;
  return text;
}
