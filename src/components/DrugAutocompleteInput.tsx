// frontend/src/components/DrugAutocompleteInput.tsx
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  COMMON_ANESTHESIA_DRUGS,
  drugGroupLabel,
  loadRecentDrugNames,
  matchedDrugAlias,
  rememberDrugName,
  searchDrugs,
  type DrugLibraryScope,
  type DrugPreset,
} from '../data/anesthesiaDrugs';

interface DrugAutocompleteInputProps {
  value: string;
  onChange: (val: string) => void;
  onSelectDrug?: (drug: DrugPreset) => void;
  onAfterSelect?: () => void;
  placeholder?: string;
  className?: string;
  drugs?: DrugPreset[];
  scope?: DrugLibraryScope;
  showAllOnFocus?: boolean;
  limit?: number;
  revealSignal?: number;
  /** 画布回填已知药名时递增：关闭候选框并抑制下一次自动聚焦导致的展开（手动点击仍可打开） */
  suppressAutoOpenSignal?: number;
  inputRef?: React.Ref<HTMLInputElement>;
  showClear?: boolean;
}

function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === 'function') ref(value);
  else ref.current = value;
}

export default function DrugAutocompleteInput({
  value,
  onChange,
  onSelectDrug,
  onAfterSelect,
  placeholder = '输入药名、拼音首字母或商品名',
  className = '',
  drugs = COMMON_ANESTHESIA_DRUGS,
  scope = 'medication',
  showAllOnFocus = false,
  limit = 12,
  revealSignal = 0,
  suppressAutoOpenSignal = 0,
  inputRef,
  showClear = true,
}: DrugAutocompleteInputProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [recentNames, setRecentNames] = useState<string[]>(() => loadRecentDrugNames());
  // 聚焦时的输入快照：与当前值一致时视为“浏览候选”，用空关键词展示当前场景全部条目
  const [focusSnapshot, setFocusSnapshot] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const localInputRef = useRef<HTMLInputElement>(null);
  const [suppressAutoOpen, setSuppressAutoOpen] = useState(false);
  const [prevSuppressSignal, setPrevSuppressSignal] = useState(suppressAutoOpenSignal);
  if (suppressAutoOpenSignal !== prevSuppressSignal) {
    setPrevSuppressSignal(suppressAutoOpenSignal);
    setSuppressAutoOpen(true);
    setFocusSnapshot(null);
    setOpen(false);
  }

  const browsingAll = showAllOnFocus && focusSnapshot !== null && value === focusSnapshot;
  const effectiveQuery = browsingAll ? '' : value;

  const matches = useMemo(
    () => searchDrugs(effectiveQuery, drugs, { recentNames, scope, limit }),
    [effectiveQuery, drugs, recentNames, scope, limit]
  );

  useEffect(() => {
    setHighlightIdx(0);
  }, [effectiveQuery, scope]);

  // 外部切换场景后自动展开候选列表；revealSignal 为 0 时（初始状态）不触发。
  // 此处有意只依赖 revealSignal：触发时读取的 value 已是本次渲染后的新值。
  useEffect(() => {
    if (!revealSignal) return;
    setFocusSnapshot(value);
    setHighlightIdx(0);
    setOpen(true);
  }, [revealSignal]);

  useEffect(() => {
    if (!open) return;
    const el = containerRef.current?.querySelector(`[data-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open, matches.length]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      // 点击清空按钮时，按钮会在 mousedown 处理中随 value 变空而卸载。
      // 此时 target 已脱离文档树，containerRef.contains(target) 恒为 false，
      // 会把本次点击误判为「外部点击」，立刻关掉 handleClear 刚打开的下拉。
      // 脱离文档的 target 一律忽略。
      if (!target || !document.contains(target)) return;
      if (containerRef.current && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const focusInput = () => localInputRef.current?.focus();

  const handleChoose = (drug: DrugPreset) => {
    setFocusSnapshot(null);
    onChange(drug.name);
    onSelectDrug?.(drug);
    setRecentNames(rememberDrugName(drug.name));
    setOpen(false);
    onAfterSelect?.();
  };

  const handleClear = () => {
    setSuppressAutoOpen(false);
    setFocusSnapshot(null);
    onChange('');
    setHighlightIdx(0);
    setOpen(true);
    focusInput();
    // 鼠标清空时按钮会在本次渲染后卸载，个别浏览器在卸载按钮的瞬间把焦点移到
    // body，导致清空后无法直接打字。下一帧兜底再聚焦一次；若焦点本就在输入框，
    // 重复 focus 没有副作用。
    window.requestAnimationFrame(() => focusInput());
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (open) {
        setOpen(false);
      } else if (value) {
        e.preventDefault();
        handleClear();
      }
      return;
    }

    if (open && !effectiveQuery.trim() && /^[1-9]$/.test(e.key)) {
      const picked = matches[Number(e.key) - 1];
      if (picked) {
        e.preventDefault();
        handleChoose(picked);
      }
      return;
    }

    if (!open || matches.length === 0) {
      if (e.key === 'ArrowDown') {
        setSuppressAutoOpen(false);
        setRecentNames(loadRecentDrugNames());
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % matches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      handleChoose(matches[highlightIdx]);
    }
  };

  const scopeHint = browsingAll
    ? '全部候选'
    : scope === 'infusion'
      ? '液体优先'
      : scope === 'transfusion'
        ? '血制品优先'
        : scope === 'plasma'
          ? '血浆优先'
          : '药品优先';

  return (
    <div ref={containerRef} data-drug-autocomplete="true" className="relative w-full">
      <input
        ref={(node) => {
          localInputRef.current = node;
          assignRef(inputRef, node);
        }}
        type="text"
        value={value}
        // 主动点击输入框随时可打开药库；只拦截自动聚焦带来的候选框
        onMouseDown={() => {
          setSuppressAutoOpen(false);
        }}
        onFocus={() => {
          setRecentNames(loadRecentDrugNames());
          if (suppressAutoOpen) {
            setSuppressAutoOpen(false);
            return;
          }
          if (showAllOnFocus) {
            setFocusSnapshot(value);
            setHighlightIdx(0);
          }
          setOpen(true);
        }}
        onChange={(e) => {
          setSuppressAutoOpen(false);
          setFocusSnapshot(null);
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        className={`${className} ${value && showClear ? 'pr-6' : ''}`}
      />
      {value && showClear && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="清空"
          // 焦点必须在 click 阶段之后落到输入框：若在 mousedown 里清空，按钮会
          // 立即卸载，浏览器在随后的 mouseup/click 把焦点重置到 body，用户清空
          // 后无法直接输入药名。mousedown 仅阻止按钮抢焦点，清空放到 click。
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClear}
          className="no-print absolute right-1.5 top-1/2 -translate-y-1/2 rounded px-1 text-sm leading-none text-slate-400 hover:text-slate-700"
        >
          ×
        </button>
      )}

      {open && (
        <ul className="no-print absolute left-0 z-50 mt-1 max-h-64 w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg text-xs">
          <li className="flex items-center justify-between px-2.5 py-1 text-[10px] text-slate-400 border-b border-slate-100">
            <span>{scopeHint} · ↑↓ 切换 · 回车填入 · 空框按 1-9 直选</span>
          </li>
          {matches.length === 0 ? (
            <li className="px-2.5 py-2 text-[11px] text-slate-400">无匹配“{value.trim()}”</li>
          ) : (
            matches.map((drug, idx) => {
              const aliasHit = matchedDrugAlias(drug, effectiveQuery);
              const isRecent = recentNames.includes(drug.name);
              return (
                <li
                  key={drug.id}
                  data-idx={idx}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleChoose(drug);
                  }}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 cursor-pointer transition ${
                    idx === highlightIdx
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      {idx < 9 && (
                        <span className="w-3 shrink-0 font-mono text-[10px] text-slate-400">{idx + 1}</span>
                      )}
                      <span className="truncate font-medium text-slate-900">{drug.name}</span>
                      {isRecent && (
                        <span className="shrink-0 rounded bg-amber-50 px-1 text-[10px] text-amber-700">最近</span>
                      )}
                    </div>
                    <div className="truncate pl-4 text-[10px] text-slate-400">
                      {drugGroupLabel(drug)} · {drug.category}
                      {drug.defaultConcentration ? ` · ${drug.defaultConcentration}` : ''}
                      {aliasHit ? ` · 匹配 ${aliasHit}` : ''}
                    </div>
                  </div>
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-500">
                    {drug.pinyin}
                  </span>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
