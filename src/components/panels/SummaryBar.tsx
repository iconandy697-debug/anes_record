// frontend/src/components/panels/SummaryBar.tsx
// 实时汇总看板：累计药量 + 出入量平衡。口径见 SPEC 4.5，计算全部来自 utils/summaryCalc。
// 一律 no-print：看板不进入 A4 版面；「未统计」项必须可见，避免医生误以为已统计。

import { useMemo, useState } from 'react';
import { COMMON_ANESTHESIA_DRUGS, type DrugPreset } from '../../data/anesthesiaDrugs';
import type { Page1Data } from '../../types/record';
import { formatAmount, summarizeTimeline } from '../../utils/summaryCalc';

export interface SummaryBarProps {
  timeline: Page1Data['timeline'];
  /** 患者体重（字符串，来自表单）；含 /kg 的速率单位需要它才能积分 */
  weightKg?: string;
  /** 含自定义条目的完整药库，用于把剂量换算成药库剂量单位 */
  drugList?: DrugPreset[];
  /** 面板正在录入的七氟烷新鲜气体流量草稿（可能尚未写入任何记录），供消耗量计算兜底 */
  freshGasFlowText?: string | null;
}

export default function SummaryBar({
  timeline,
  weightKg,
  drugList = COMMON_ANESTHESIA_DRUGS,
  freshGasFlowText,
}: SummaryBarProps) {
  const [open, setOpen] = useState(false);

  const summary = useMemo(
    () =>
      summarizeTimeline(timeline, {
        weightKg: Number(weightKg),
        drugList,
        freshGasFlowText,
      }),
    [timeline, weightKg, drugList, freshGasFlowText]
  );

  const hasAny =
    summary.drugs.length > 0 ||
    summary.fluids.length > 0 ||
    summary.unresolved.length > 0 ||
    summary.intakeMl !== 0 ||
    summary.outputMl !== 0 ||
    summary.sevofluraneMl !== null;

  if (!hasAny) return null;

  const positive = summary.balanceMl >= 0;

  return (
    <div className="no-print border-x-[1.5px] border-b border-slate-900 bg-white text-[11px] text-slate-600">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1">
        <span
          className="font-medium text-slate-700"
          title="按药名合计药物总量，不分给药途径；单位取药库剂量单位，体积剂量按浓度折算"
        >
          实时汇总
        </span>

        <span>
          入量 <b className="text-slate-900">{formatAmount(summary.intakeMl)}</b> ml
        </span>
        <span>
          出量 <b className="text-slate-900">{formatAmount(summary.outputMl)}</b> ml
        </span>
        <span className={positive ? 'text-teal-700' : 'text-rose-700'}>
          平衡{' '}
          <b>
            {positive ? '+' : ''}
            {formatAmount(summary.balanceMl)}
          </b>{' '}
          ml
        </span>

        {summary.sevofluraneMl !== null && (
          <span
            title={`七氟烷液态消耗量（${summary.sevofluraneDetail}）`}
            className="cursor-help"
          >
            七氟烷 <b className="text-slate-900">{formatAmount(summary.sevofluraneMl)}</b> ml
          </span>
        )}

        {summary.drugs.length > 0 && <span className="h-3 w-px bg-slate-300" />}

        {summary.drugs.slice(0, 6).map((d) => (
          <span key={d.name} title={d.detail} className="cursor-help">
            {d.name} <b className="text-slate-900">{formatAmount(d.total)}</b> {d.unit}
          </span>
        ))}
        {summary.drugs.length > 6 && (
          <span className="text-slate-400">等 {summary.drugs.length} 项</span>
        )}

        {summary.unresolved.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="ml-auto rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-amber-800 hover:bg-amber-100"
            title="点击查看未计入汇总的条目"
          >
            未统计 {summary.unresolved.length} 项 {open ? '▴' : '▾'}
          </button>
        )}
      </div>

      {open && summary.unresolved.length > 0 && (
        <ul className="border-t border-amber-200 bg-amber-50/60 px-3 py-1.5 space-y-0.5 text-[10.5px] text-amber-900">
          {summary.unresolved.map((item, i) => (
            <li key={`${item.kind}-${item.name}-${i}`}>
              <b>{item.name || '未命名'}</b>（{item.text || '空'}）— {item.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
