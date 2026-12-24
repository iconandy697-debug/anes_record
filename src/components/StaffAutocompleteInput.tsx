// frontend/src/components/StaffAutocompleteInput.tsx
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_STAFF_LIBRARY,
  STAFF_ROLE_LABELS,
  loadRecentStaffNames,
  rememberStaffName,
  searchStaff,
  type StaffMember,
  type StaffRole,
} from '../data/staffLibrary';

interface StaffAutocompleteInputProps {
  value: string;
  onChange: (val: string) => void;
  onSelectStaff?: (member: StaffMember) => void;
  onAfterSelect?: () => void;
  role?: StaffRole;
  staffList?: StaffMember[];
  showAllOnFocus?: boolean;
  excludeNames?: string[];
  placeholder?: string;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}

function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (!ref) return;
  if (typeof ref === 'function') ref(value);
  else ref.current = value;
}

export default function StaffAutocompleteInput({
  value,
  onChange,
  onSelectStaff,
  onAfterSelect,
  role,
  staffList = DEFAULT_STAFF_LIBRARY,
  showAllOnFocus = false,
  excludeNames = [],
  placeholder = '拼音/姓名',
  className = '',
  inputRef,
}: StaffAutocompleteInputProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [recentNames, setRecentNames] = useState<string[]>(() => loadRecentStaffNames(role));
  // 聚焦时的输入快照：与当前值一致时按空关键词列出本角色全部人员，最近使用优先
  const [focusSnapshot, setFocusSnapshot] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const localInputRef = useRef<HTMLInputElement>(null);
  const reactId = useId();

  const browsingAll = showAllOnFocus && focusSnapshot !== null && value === focusSnapshot;
  const effectiveQuery = browsingAll ? '' : value;

  const matches = useMemo(
    () => searchStaff(effectiveQuery, staffList, role, recentNames, excludeNames),
    [effectiveQuery, staffList, role, recentNames, excludeNames]
  );

  useEffect(() => {
    setHighlightIdx(0);
  }, [effectiveQuery, role]);

  useEffect(() => {
    setRecentNames(loadRecentStaffNames(role));
  }, [role]);

  useEffect(() => {
    if (!open) return;
    const el = containerRef.current?.querySelector(`[data-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, open, matches.length]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const focusInput = () => localInputRef.current?.focus();

  const handleChoose = (member: StaffMember) => {
    setFocusSnapshot(null);
    onChange(member.name);
    onSelectStaff?.(member);
    setRecentNames(rememberStaffName(member.role, member.name));
    setOpen(false);
    onAfterSelect?.();
  };

  const handleClear = () => {
    setFocusSnapshot(null);
    onChange('');
    setHighlightIdx(0);
    setOpen(true);
    focusInput();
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
        setRecentNames(loadRecentStaffNames(role));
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

  const roleTitle = role ? STAFF_ROLE_LABELS[role] : '人员库';

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <input
        ref={(node) => {
          localInputRef.current = node;
          assignRef(inputRef, node);
        }}
        type="text"
        name={`anes-staff-${role || 'general'}-${reactId.replace(/:/g, '')}`}
        value={value}
        onFocus={() => {
          setRecentNames(loadRecentStaffNames(role));
          if (showAllOnFocus) {
            setFocusSnapshot(value);
            setHighlightIdx(0);
          }
          setOpen(true);
        }}
        onChange={(e) => {
          setFocusSnapshot(null);
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        data-staff-input="true"
        autoComplete="new-password"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-autocomplete="list"
        className={`${className} ${value ? 'pr-4' : ''}`}
      />
      {/* 打印时未填写姓名的字段显示“/”，屏幕录入仍保留“拼音/姓名”提示 */}
      {!value && (
        <span className="print-empty-slash" aria-hidden="true">
          /
        </span>
      )}
      {value && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={`清空${roleTitle}`}
          onMouseDown={(e) => {
            e.preventDefault();
            handleClear();
          }}
          className="no-print absolute right-0 top-1/2 -translate-y-1/2 px-0.5 text-sm leading-none text-slate-400 hover:text-slate-700"
        >
          ×
        </button>
      )}

      {open && (
        <ul
          role="listbox"
          className="no-print absolute left-0 z-50 mt-1 max-h-56 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg text-xs text-left font-normal"
        >
          <li className="flex items-center justify-between gap-2 border-b border-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-400">
            <span className="truncate">{roleTitle}{browsingAll ? '（最近优先）' : '（仅本角色）'}</span>
            {value && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleClear();
                }}
                className="shrink-0 text-teal-700 hover:text-teal-800"
              >
                清空并重选
              </button>
            )}
          </li>

          {matches.length === 0 ? (
            <li className="px-2.5 py-2 text-[11px] text-slate-400">
              {roleTitle}库中无匹配“{value.trim()}”
            </li>
          ) : (
            matches.map((member, idx) => {
              const isRecent = recentNames.includes(member.name);
              return (
                <li
                  key={member.id}
                  data-idx={idx}
                  role="option"
                  aria-selected={idx === highlightIdx}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleChoose(member);
                  }}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  className={`flex items-center justify-between px-2.5 py-1.5 cursor-pointer transition ${
                    idx === highlightIdx
                      ? 'bg-teal-50 text-teal-800'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 pr-1">
                    <div className="flex items-center gap-1">
                      {idx < 9 && (
                        <span className="w-3 shrink-0 font-mono text-[10px] text-slate-400">{idx + 1}</span>
                      )}
                      <span className="truncate font-medium text-slate-900">{member.name}</span>
                      {isRecent && (
                        <span className="shrink-0 rounded bg-amber-50 px-1 text-[10px] text-amber-700">最近</span>
                      )}
                    </div>
                    <div className="truncate pl-4 text-[10px] text-slate-400">
                      {STAFF_ROLE_LABELS[member.role]}
                      {member.title ? ` · ${member.title}` : ''}
                    </div>
                  </div>
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-500">
                    {member.pinyin}
                  </span>
                </li>
              );
            })
          )}
          <li className="border-t border-slate-100 px-2.5 py-1 text-[10px] text-slate-400">
            ↑↓ 切换，回车或 Tab 填入并跳到下一人，空框按 1-9 直选
          </li>
        </ul>
      )}
    </div>
  );
}
