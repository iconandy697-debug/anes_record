// frontend/src/utils/inductionText.ts
// 麻醉诱导合并剂量文本解析（纯函数，无上层依赖）。
// 老记录可能把多种诱导药写在一条 bolus 的 doseText 里（「丙泊酚 30mg；舒芬太尼 25μg」），
// 没有结构化 inductionItems。汇总、备注排版、归一化共用此处拆分，口径唯一。

export interface InductionDoseItem {
  name: string;
  doseText: string;
  concentration?: string;
}

/** 是否麻醉诱导场景标签（不是一味药）：显式标记或药名即「麻醉诱导」。 */
export function isInductionLabelMed(name: unknown, flag?: unknown): boolean {
  return flag === true || String(name ?? '').trim() === '麻醉诱导';
}

/**
 * 从「丙泊酚 30 mg；舒芬太尼 25 μg；地塞米松 10mg i.v.」这类合并剂量文本拆出逐药明细。
 * 按 ；;，,、及换行拆段，取每段第一处「数值 + 单位/分母」之前的文字为药名。
 * 末尾的给药途径（i.v. 等）属记录级 route，不在剂量文本内重复表达。
 */
export function parseInductionDoseText(text: unknown): InductionDoseItem[] {
  const raw = String(text ?? '').trim();
  if (!raw) return [];
  const chunks = raw.split(/[；;，,、\n\r]+/).map((s) => s.trim()).filter(Boolean);
  const out: InductionDoseItem[] = [];
  for (const chunk of chunks) {
    // 第一处「数值 + 单位/分母」作为剂量，之前的文字即药名。
    // 尾部 (?![\w.]) 防止把「10mg i.v.」中的途径首字母吞进剂量（否则会拆成 "10mg i"）。
    const match = chunk.match(/[0-9]+(?:\.[0-9]+)?\s*[a-zA-Zμ%]*(?:\/[a-zA-Zμ%]+)*(?![\w.])/);
    if (!match || match.index === undefined) continue;
    const name = chunk.slice(0, match.index).replace(/[：:\s]+$/g, '').trim();
    const doseText = match[0].trim();
    if (name && doseText) out.push({ name, doseText });
  }
  return out;
}
