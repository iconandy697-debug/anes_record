// frontend/src/components/QuickDoseButtons.tsx

export interface QuickDoseButtonsProps {
  doses?: string[] | null;
  onPick: (dose: string) => void;
  currentValue?: string;
  className?: string;
  /** 常用浓度等候选较多时改用下拉框，避免一排按钮挤占录入面板 */
  asSelect?: boolean;
}

export default function QuickDoseButtons({
  doses,
  onPick,
  currentValue,
  className = '',
  asSelect = false,
}: QuickDoseButtonsProps) {
  const list = (doses || [])
    .map((d) => String(d || '').trim())
    .filter(Boolean);

  if (list.length === 0) return null;

  if (asSelect) {
    return (
      <label className={`flex items-center gap-1 ${className}`}>
        <span className="text-[10px] text-slate-400">常用</span>
        <select
          value={list.includes(String(currentValue ?? '')) ? String(currentValue) : ''}
          onChange={(e) => e.target.value && onPick(e.target.value)}
          title="选择常用浓度"
          className="max-w-[8rem] rounded border border-teal-200 bg-teal-50 px-1 py-0.5 font-mono text-[10px] leading-tight text-teal-700 outline-none focus:border-teal-600"
        >
          <option value="" disabled>
            选择浓度
          </option>
          {list.map((dose, idx) => (
            <option key={`${dose}-${idx}`} value={dose}>
              {dose}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      <span className="text-[10px] text-slate-400">常用</span>
      {list.map((dose, idx) => (
        <button
          key={`${dose}-${idx}`}
          type="button"
          title={`填入 ${dose}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(dose)}
          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] leading-tight cursor-pointer transition ${
            currentValue === dose
              ? 'border-teal-600 bg-teal-600 text-white'
              : 'border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100'
          }`}
        >
          {dose}
        </button>
      ))}
    </div>
  );
}
