// frontend/src/hooks/useAutoSaveBackend.ts
// SQLite 录入后自动防抖落库：仅字段编辑与拖拽触发；整单替换（初始化/载入示例/清空/导入/从库读取）跳过。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  AUTO_SAVE_ENABLED_KEY,
  AUTO_SAVE_RETRY_BASE_MS,
  AUTO_SAVE_RETRY_MAX_MS,
  isDemoReadonlyMode,
} from '../constants/record';
import type { FullAnesthesiaRecord } from '../utils/recordUtils';

export type AutoSaveState = 'saved' | 'dirty' | 'saving' | 'offline';

export interface UseAutoSaveBackendOptions {
  record: FullAnesthesiaRecord;
  backendUrl: string;
  saveFn: (
    url: string,
    record: FullAnesthesiaRecord,
    signal?: AbortSignal
  ) => Promise<unknown>;
  /** 记录编号为空时 hook 内部生成一个，并回调给上层同步 UI（后端 id 非空才不会 422） */
  onRecordIdAssigned?: (id: string) => void;
  debounceMs?: number;
}

export interface UseAutoSaveBackendReturn {
  state: AutoSaveState;
  enabled: boolean;
  setEnabled: (next: boolean) => void;
  lastSavedAt: number | null;
  retryCountdownSec: number | null;
  /** 立即保存当前整单（手动「立即保存」按钮），返回是否成功 */
  flushSave: () => Promise<boolean>;
  /** 下一次 record 变化视为整单替换：只更新基线、不写库（须紧贴 setFullRecord 调用） */
  suppressNextChange: () => void;
}

function readEnabled(): boolean {
  if (isDemoReadonlyMode()) return false;
  try {
    const raw = window.localStorage.getItem(AUTO_SAVE_ENABLED_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return false;
  }
}

function writeEnabled(next: boolean): void {
  try {
    window.localStorage.setItem(AUTO_SAVE_ENABLED_KEY, next ? '1' : '0');
  } catch {
    // 隐私模式 / 配额异常时忽略，仅本次会话生效
  }
}

function generateFallbackId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `AR-${y}${m}${d}-${rand}`;
}

export function useAutoSaveBackend({
  record,
  backendUrl,
  saveFn,
  onRecordIdAssigned,
  debounceMs = AUTO_SAVE_DEBOUNCE_MS,
}: UseAutoSaveBackendOptions): UseAutoSaveBackendReturn {
  const recordJson = useMemo(() => JSON.stringify(record), [record]);
  const backendDisabled = isDemoReadonlyMode() || !backendUrl.trim();

  // 首挂载即建立基线：示例记录 / 本地缓存恢复都不会被写库覆盖
  const lastSavedJsonRef = useRef<string>(recordJson);
  const savingJsonRef = useRef<string | null>(null);
  const suppressRef = useRef(false);

  const recordRef = useRef(record);
  const urlRef = useRef(backendUrl);
  const saveFnRef = useRef(saveFn);
  const onIdRef = useRef(onRecordIdAssigned);
  const enabledRef = useRef<boolean>(backendDisabled ? false : readEnabled());

  recordRef.current = record;
  urlRef.current = backendUrl;
  saveFnRef.current = saveFn;
  onIdRef.current = onRecordIdAssigned;

  const [enabled, setEnabledState] = useState<boolean>(enabledRef.current);
  const [state, setState] = useState<AutoSaveState>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [retryCountdownSec, setRetryCountdownSec] = useState<number | null>(null);

  const debounceTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const inFlightRef = useRef<AbortController | null>(null);
  const retryCountRef = useRef(0);

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const clearRetry = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setRetryCountdownSec(null);
  }, []);

  const startCountdown = useCallback((delay: number) => {
    const deadline = Date.now() + delay;
    setRetryCountdownSec(Math.ceil(delay / 1000));
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
    }
    countdownTimerRef.current = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRetryCountdownSec(left);
      if (left <= 0 && countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
    }, 250);
  }, []);

  // 用 ref 打破 runSave <-> scheduleSave 的相互引用
  const runSaveRef = useRef<(r: FullAnesthesiaRecord, j: string) => Promise<boolean>>(
    async () => false
  );
  const scheduleSaveRef = useRef<() => void>(() => {});

  const runSave = useCallback(
    async (snapshot: FullAnesthesiaRecord, json: string): Promise<boolean> => {
      // 请求串行：取消上一个尚未完成的写入，始终让最新整单生效
      inFlightRef.current?.abort();
      const controller = new AbortController();
      inFlightRef.current = controller;

      clearDebounce();
      clearRetry();

      // 只读演示或未配置后端地址：直接跳过落库，不生成假编号也不进退避重试
      if (isDemoReadonlyMode() || !urlRef.current.trim()) {
        inFlightRef.current = null;
        savingJsonRef.current = null;
        retryCountRef.current = 0;
        lastSavedJsonRef.current = json;
        setState('saved');
        return true;
      }

      setState('saving');

      let toSave = snapshot;
      let jsonToSave = json;
      if (!snapshot.recordId?.trim()) {
        const generatedId = generateFallbackId();
        toSave = {
          ...snapshot,
          recordId: generatedId,
          page2: { ...snapshot.page2, recordId: generatedId },
        };
        jsonToSave = JSON.stringify(toSave);
        onIdRef.current?.(generatedId);
      }
      savingJsonRef.current = jsonToSave;

      try {
        await saveFnRef.current(urlRef.current, toSave, controller.signal);
        if (controller !== inFlightRef.current) return false; // 已被更新的请求取代
        inFlightRef.current = null;
        savingJsonRef.current = null;
        lastSavedJsonRef.current = jsonToSave;
        retryCountRef.current = 0;
        setLastSavedAt(Date.now());

        // 保存期间又有编辑 → 保持 dirty 并排下一次，绝不丢改动
        if (JSON.stringify(recordRef.current) !== jsonToSave) {
          setState('dirty');
          scheduleSaveRef.current();
        } else {
          setState('saved');
        }
        return true;
      } catch {
        if (controller.signal.aborted || controller !== inFlightRef.current) return false;
        inFlightRef.current = null;
        savingJsonRef.current = null;
        retryCountRef.current += 1;
        const delay = Math.min(
          AUTO_SAVE_RETRY_BASE_MS * 2 ** (retryCountRef.current - 1),
          AUTO_SAVE_RETRY_MAX_MS
        );
        setState('offline');
        startCountdown(delay);
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          if (isDemoReadonlyMode() || !urlRef.current.trim()) {
            clearRetry();
            setState('saved');
            return;
          }
          const latest = recordRef.current;
          const latestJson = JSON.stringify(latest);
          if (latestJson === lastSavedJsonRef.current) {
            clearRetry();
            setState('saved');
            return;
          }
          // 恢复后用最新整单补写，而不是重试时的旧快照
          void runSaveRef.current(latest, latestJson);
        }, delay);
        return false;
      }
    },
    [clearDebounce, clearRetry, startCountdown]
  );
  runSaveRef.current = runSave;

  const scheduleSave = useCallback(() => {
    if (!enabledRef.current || isDemoReadonlyMode() || !urlRef.current.trim()) return;
    if (retryTimerRef.current !== null) return; // 离线重试中，交给重试携带最新整单
    clearDebounce();
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      const latest = recordRef.current;
      const json = JSON.stringify(latest);
      if (json === lastSavedJsonRef.current) {
        setState('saved');
        return;
      }
      void runSaveRef.current(latest, json);
    }, debounceMs);
  }, [clearDebounce, debounceMs]);
  scheduleSaveRef.current = scheduleSave;

  const setEnabled = useCallback(
    (next: boolean) => {
      const effectiveNext = next && !isDemoReadonlyMode() && Boolean(urlRef.current.trim());
      writeEnabled(effectiveNext);
      enabledRef.current = effectiveNext;
      setEnabledState(effectiveNext);
      if (!effectiveNext) {
        // 关回纯手动或演示只读：清掉所有待执行写入与重试
        clearDebounce();
        clearRetry();
        inFlightRef.current?.abort();
        inFlightRef.current = null;
        savingJsonRef.current = null;
        retryCountRef.current = 0;
        setState('saved');
      } else {
        const json = JSON.stringify(recordRef.current);
        if (json !== lastSavedJsonRef.current) {
          setState('dirty');
          scheduleSaveRef.current();
        }
      }
    },
    [clearDebounce, clearRetry]
  );

  const flushSave = useCallback(async (): Promise<boolean> => {
    const latest = recordRef.current;
    return runSaveRef.current(latest, JSON.stringify(latest));
  }, []);

  const suppressNextChange = useCallback(() => {
    suppressRef.current = true;
  }, []);

  // 后端地址为空或只读演示切换时，立即清理定时器与退避状态
  useEffect(() => {
    if (!backendDisabled) return;
    clearDebounce();
    clearRetry();
    inFlightRef.current?.abort();
    inFlightRef.current = null;
    savingJsonRef.current = null;
    retryCountRef.current = 0;
    enabledRef.current = false;
    setEnabledState(false);
    setState('saved');
  }, [backendDisabled, clearDebounce, clearRetry]);

  // 主监听：内容哈希门控 + 整单替换跳过
  useEffect(() => {
    if (suppressRef.current) {
      suppressRef.current = false;
      inFlightRef.current?.abort();
      inFlightRef.current = null;
      clearDebounce();
      clearRetry();
      retryCountRef.current = 0;
      lastSavedJsonRef.current = recordJson;
      savingJsonRef.current = null;
      setState('saved');
      return;
    }
    if (!enabledRef.current || backendDisabled) {
      setState('saved');
      return;
    }
    if (recordJson === lastSavedJsonRef.current) return;
    if (inFlightRef.current && recordJson === savingJsonRef.current) return;
    setState('dirty');
    scheduleSave();
  }, [recordJson, backendDisabled, clearDebounce, clearRetry, scheduleSave]);

  useEffect(
    () => () => {
      clearDebounce();
      clearRetry();
      inFlightRef.current?.abort();
    },
    [clearDebounce, clearRetry]
  );

  return {
    state,
    enabled,
    setEnabled,
    lastSavedAt,
    retryCountdownSec,
    flushSave,
    suppressNextChange,
  };
}