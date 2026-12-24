// frontend/src/App.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Page1Record from './components/Page1Record';
import Page2Record from './components/Page2Record';
import TopToolbar from './components/TopToolbar';
import BackendSyncBar, { type BackendStatus } from './components/BackendSyncBar';
import { useAutoSaveBackend } from './hooks/useAutoSaveBackend';
import RecordListBar from './components/RecordListBar';
import ToastBanner, { type ToastMessage } from './components/ToastBanner';
import {
  deleteBackendRecord,
  fetchBackendRecord,
  listBackendRecords,
  pingBackend,
  saveBackendRecord,
  type RecordSummaryItem,
} from './api/recordsApi';
import {
  BACKEND_ENABLED,
  DEFAULT_BACKEND_URL,
  isDemoReadonlyMode,
} from './constants/record';
import {
  MAX_PAGES,
  VITAL_AUTOFILL_STEP,
  autofillVitalGridByClock,
  contentPageCount,
  createBlankFullRecord,
  createSampleFullRecord,
  dedupeVitals,
  elapsedMinuteFromClock,
  isBlankPage1,
  loadInitialFullRecord,
  normalizeFullRecord,
  nowClockHM,
  persistFullRecord,
  totalPageCount,
  type FullAnesthesiaRecord,
  type Page1Data,
  type Page2Data,
} from './utils/recordUtils';

type RecordMeta = Page1Data['meta'];

function generateRecordId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `AR-${y}${m}${d}-${rand}`;
}

function syncMeta(source: RecordMeta, target: RecordMeta): RecordMeta {
  return {
    ...target,
    hospitalName: source.hospitalName,
    department: source.department,
    ward: source.ward,
    bedNo: source.bedNo,
    medicalRecordNo: source.medicalRecordNo,
  };
}

export default function App() {
  const demoReadonly = useMemo(() => isDemoReadonlyMode(), []);
  const backendActive = BACKEND_ENABLED && !demoReadonly && Boolean(backendUrlStatePlaceholder());

  const [fullRecord, setFullRecord] = useState<FullAnesthesiaRecord>(() => {
    const record = loadInitialFullRecord();
    if (!isBlankPage1(record.page1)) return record;
    return {
      ...record,
      page1: {
        ...record.page1,
        timeline: { ...record.page1.timeline, startTime: nowClockHM() },
      },
    };
  });

  const [recordSession, setRecordSession] = useState(0);
  const [activeView, setActiveView] = useState<'page1' | 'page2'>('page1');
  const [page1Idx, setPage1Idx] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [printAll, setPrintAll] = useState(false);

  const [backendBarOpen, setBackendBarOpen] = useState(false);
  const [backendUrl, setBackendUrl] = useState(DEFAULT_BACKEND_URL);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>('idle');

  const [recordList, setRecordList] = useState<RecordSummaryItem[]>([]);
  const [listLoading, setListLoading] = useState(false);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), msg, type });
    toastTimerRef.current = window.setTimeout(
      () => setToast(null),
      type === 'error' ? 4000 : 2400
    );
  }, []);

  const applyRecordId = useCallback(
    (record: FullAnesthesiaRecord, nextId: string): FullAnesthesiaRecord => ({
      ...record,
      recordId: nextId,
      page2: {
        ...record.page2,
        recordId: nextId,
      },
    }),
    []
  );

  const saveToBackend = useCallback(
    (url: string, rec: FullAnesthesiaRecord, signal?: AbortSignal) =>
      saveBackendRecord(url, rec, 'draft', signal),
    []
  );

  const handleAutoIdAssigned = useCallback(
    (nextId: string) => setFullRecord((prev) => applyRecordId(prev, nextId)),
    [applyRecordId]
  );

  const autoSave = useAutoSaveBackend({
    record: fullRecord,
    backendUrl,
    saveFn: saveToBackend,
    onRecordIdAssigned: handleAutoIdAssigned,
  });

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    persistFullRecord(fullRecord);
  }, [fullRecord]);

  const p1ContentPages = useMemo(
    () => contentPageCount(fullRecord.page1.timeline),
    [fullRecord.page1.timeline]
  );
  const p1PageCount = useMemo(
    () => totalPageCount(fullRecord.page1.timeline),
    [fullRecord.page1.timeline]
  );
  const curP1Page = Math.min(page1Idx, p1PageCount - 1);
  const totalCombinedPages = p1PageCount + 1;

  useEffect(() => {
    if (page1Idx !== curP1Page) setPage1Idx(curP1Page);
  }, [page1Idx, curP1Page]);

  const setPage1: React.Dispatch<React.SetStateAction<Page1Data>> = useCallback((updater) => {
    setFullRecord((prev) => {
      const draft = typeof updater === 'function' ? updater(prev.page1) : updater;
      const vitals = dedupeVitals(draft.timeline.vitals);
      const nextP1 =
        vitals === draft.timeline.vitals
          ? draft
          : { ...draft, timeline: { ...draft.timeline, vitals } };
      return {
        ...prev,
        page1: nextP1,
        page2: {
          ...prev.page2,
          meta: syncMeta(nextP1.meta, prev.page2.meta),
        },
      };
    });
  }, []);

  const startTime = fullRecord.page1.timeline.startTime;
  useEffect(() => {
    if (!startTime) return;
    const tick = () => {
      const nowMin = elapsedMinuteFromClock(startTime);
      if (nowMin < VITAL_AUTOFILL_STEP) return;
      setPage1((prev) => {
        const patch = autofillVitalGridByClock(prev.timeline, nowMin);
        if (!patch) return prev;
        return {
          ...prev,
          timeline: {
            ...prev.timeline,
            vitals: patch.vitals,
            events: patch.events,
            ventilations: patch.ventilations,
          },
        };
      });
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [startTime, setPage1]);

  const setPage2: React.Dispatch<React.SetStateAction<Page2Data>> = useCallback((updater) => {
    setFullRecord((prev) => {
      const nextP2 = typeof updater === 'function' ? updater(prev.page2) : updater;
      return {
        ...prev,
        recordId: nextP2.recordId || prev.recordId,
        page2: nextP2,
        page1: {
          ...prev.page1,
          meta: syncMeta(nextP2.meta, prev.page1.meta),
        },
      };
    });
  }, []);

  const handleGoToP1Page = (pi: number) => {
    const next = Math.max(0, Math.min(p1PageCount - 1, pi));
    setPage1Idx(next);
    setActiveView('page1');
  };

  const handleAddP1Page = () => {
    if (p1PageCount >= MAX_PAGES) return;
    setPage1((prev) => ({
      ...prev,
      timeline: { ...prev.timeline, pageCount: p1PageCount + 1 },
    }));
    setPage1Idx(p1PageCount);
    setActiveView('page1');
    showToast(`已新增正面第 ${p1PageCount + 1} 页`);
  };

  const handleRemoveLastP1Page = () => {
    if (p1PageCount <= p1ContentPages) return;
    setPage1((prev) => ({
      ...prev,
      timeline: { ...prev.timeline, pageCount: p1PageCount - 1 },
    }));
    if (curP1Page >= p1PageCount - 1) setPage1Idx(p1PageCount - 2);
    showToast(`已删除正面第 ${p1PageCount} 页`);
  };

  const handleLoadSample = () => {
    if (!window.confirm('载入示例会覆盖当前记录单，确定继续吗？')) return;
    const sample = applyRecordId(createSampleFullRecord(), generateRecordId());
    autoSave.suppressNextChange();
    setFullRecord(sample);
    setPage1Idx(0);
    setRecordSession((s) => s + 1);
    showToast('已载入示例麻醉病例并生成新编号');
  };

  const handleResetBlank = () => {
    if (!window.confirm('清空后当前记录单内容将无法恢复（建议先导出 JSON），确定清空吗？')) return;
    const blank = applyRecordId(createBlankFullRecord(), generateRecordId());
    autoSave.suppressNextChange();
    setFullRecord(blank);
    setPage1Idx(0);
    setRecordSession((s) => s + 1);
    showToast('已清空记录单并生成新编号');
  };

  const handleExportJson = () => {
    try {
      const blob = new Blob([JSON.stringify(fullRecord, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeName = (fullRecord.page1.patient.name || '未命名').replace(/[\\/:*?"<>|]/g, '_');
      const { dateYear, dateMonth, dateDay } = fullRecord.page1.patient;
      a.download = `麻醉记录_${safeName}_${dateYear}${dateMonth}${dateDay}.json`;
      a.href = url;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已导出完整记录 JSON');
    } catch (err) {
      console.error(err);
      showToast('导出失败', 'error');
    }
  };

  const handleImportJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.target?.result || '{}'));
        if (parsed && (parsed.page1 || parsed.page2 || parsed.patient || parsed.generalAnesthesia)) {
          if (!window.confirm('导入将覆盖当前记录单，确定继续吗？')) return;
          const normalized = normalizeFullRecord(parsed);
          const nextRecord = normalized.recordId?.trim()
            ? normalized
            : applyRecordId(normalized, generateRecordId());
          autoSave.suppressNextChange();
          setFullRecord(nextRecord);
          setPage1Idx(0);
          setRecordSession((s) => s + 1);
          showToast('已导入麻醉记录 JSON');
        } else {
          showToast('文件格式不匹配', 'error');
        }
      } catch {
        showToast('JSON 解析失败', 'error');
      }
    };
    reader.onerror = () => showToast('文件读取失败', 'error');
    reader.readAsText(file);
  };

  const handlePrintCurrent = () => {
    window.print();
  };

  const handlePrintAll = () => {
    setPrintAll(true);
  };

  useEffect(() => {
    if (!printAll) return undefined;
    let rafId = 0;
    const done = () => setPrintAll(false);
    window.addEventListener('afterprint', done);
    rafId = requestAnimationFrame(() => {
      rafId = requestAnimationFrame(() => {
        window.print();
      });
    });
    return () => {
      window.removeEventListener('afterprint', done);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [printAll]);

  const canUseBackend = BACKEND_ENABLED && !demoReadonly && Boolean(backendUrl.trim());

  const refreshRecordList = useCallback(
    async (silent = false) => {
      if (!canUseBackend) {
        setRecordList([]);
        setBackendStatus('idle');
        return;
      }
      setListLoading(true);
      try {
        const items = await listBackendRecords(backendUrl);
        setRecordList(Array.isArray(items) ? items : []);
        setBackendStatus('online');
        if (!silent) showToast('已刷新 SQLite 记录列表');
      } catch {
        setBackendStatus('offline');
        if (!silent) showToast('刷新记录列表失败，请确认后端已启动', 'error');
      } finally {
        setListLoading(false);
      }
    },
    [backendUrl, canUseBackend, showToast]
  );

  useEffect(() => {
    if (backendBarOpen && canUseBackend) {
      refreshRecordList(true);
    }
  }, [backendBarOpen, canUseBackend, refreshRecordList]);

  const checkBackendHealth = async () => {
    if (!canUseBackend) {
      setBackendStatus('idle');
      showToast('当前为纯展示/本地模式，未启用后端服务');
      return;
    }
    setBackendStatus('syncing');
    try {
      const ok = await pingBackend(backendUrl);
      if (ok) {
        setBackendStatus('online');
        showToast('已连接 Python FastAPI 服务');
      } else {
        setBackendStatus('offline');
        showToast('后端响应异常', 'error');
      }
    } catch {
      setBackendStatus('offline');
      showToast('后端未启动，已自动使用浏览器本地存储', 'error');
    }
  };

  const handleSaveToBackend = async () => {
    if (!canUseBackend) {
      showToast('演示/只读模式下已跳过后端落库，仅保留本地存储');
      return;
    }
    setBackendStatus('syncing');
    const ok = await autoSave.flushSave();
    if (ok) {
      setBackendStatus('online');
      showToast(`已保存至 SQLite（编号：${fullRecord.recordId.trim() || '已自动生成'}）`);
      await refreshRecordList(true);
    } else {
      setBackendStatus('offline');
      showToast('后端不可达，已安全保存至浏览器本地存储', 'error');
    }
  };

  const loadRecordById = useCallback(
    async (targetId: string, silentOnError = false) => {
      const cleanId = targetId.trim();
      if (!cleanId) return;
      if (!canUseBackend) {
        setBackendStatus('idle');
        return;
      }
      setBackendStatus('syncing');
      try {
        const json = (await fetchBackendRecord(backendUrl, cleanId)) as {
          id?: string;
          record_data?: unknown;
          page2_data?: unknown;
          payload?: unknown;
        };
        const payload = json?.record_data || json?.page2_data || json?.payload;
        if (payload) {
          const normalized = normalizeFullRecord(payload);
          const resolvedId = json?.id || normalized.recordId || cleanId;
          const nextRec = applyRecordId(normalized, resolvedId);
          autoSave.suppressNextChange();
          setFullRecord(nextRec);
          setPage1Idx(0);
          setRecordSession((s) => s + 1);
          setBackendStatus('online');
          showToast(`已加载记录：${resolvedId}`);
        }
      } catch {
        setBackendStatus('offline');
        // 首屏外部 ?recordId= 失败时平滑回退到当前本地/示例记录，不弹阻断提示
        if (!silentOnError) {
          showToast('无法从后端读取（服务未启动或该病历尚未入库）', 'error');
        }
      }
    },
    [applyRecordId, autoSave, backendUrl, canUseBackend, showToast]
  );

  useEffect(() => {
    const initialRecordId = new URLSearchParams(window.location.search)
      .get('recordId')
      ?.trim();
    if (!initialRecordId || !canUseBackend) return;
    // oxlint-disable-next-line react/set-state-in-effect
    void loadRecordById(initialRecordId, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLoadFromBackend = async () => {
    await loadRecordById(fullRecord.recordId, false);
  };

  const handleDeleteRecord = async (targetId: string) => {
    const cleanId = targetId.trim();
    if (!cleanId) return;
    if (!canUseBackend) {
      showToast('演示/只读模式下不支持删除后端记录');
      return;
    }
    if (!window.confirm(`确定要从 SQLite 删除记录${cleanId}吗？删除后无法恢复。`)) return;

    setBackendStatus('syncing');
    try {
      await deleteBackendRecord(backendUrl, cleanId);
      setBackendStatus('online');
      showToast(`已删除记录：${cleanId}`);
      await refreshRecordList(true);
    } catch {
      setBackendStatus('offline');
      showToast('删除失败，请确认后端服务正常', 'error');
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-100 text-slate-900 flex flex-col"
      onContextMenu={(e) => e.preventDefault()}
    >
      <TopToolbar
        activeView={activeView}
        curP1Page={curP1Page}
        p1PageCount={p1PageCount}
        p1ContentPages={p1ContentPages}
        maxPages={MAX_PAGES}
        totalCombinedPages={totalCombinedPages}
        backendBarOpen={backendBarOpen}
        drawerOpen={drawerOpen}
        onChangeView={setActiveView}
        onGoToP1Page={handleGoToP1Page}
        onAddP1Page={handleAddP1Page}
        onRemoveLastP1Page={handleRemoveLastP1Page}
        onLoadSample={handleLoadSample}
        onResetBlank={handleResetBlank}
        onImportJsonFile={handleImportJsonFile}
        onExportJson={handleExportJson}
        onToggleBackendBar={() => setBackendBarOpen((v) => !v)}
        onToggleDrawer={() => setDrawerOpen((o) => !o)}
        onPrintCurrent={handlePrintCurrent}
        onPrintAll={handlePrintAll}
      />

      {demoReadonly && (
        <div className="no-print bg-sky-50 border-b border-sky-200 text-sky-900 text-xs px-4 py-1.5">
          当前为演示/只读模式：后端同步已关闭，编辑仅保存在当前浏览器本地存储（localStorage）。
        </div>
      )}

      <BackendSyncBar
        open={backendBarOpen}
        recordId={fullRecord.recordId}
        backendUrl={backendUrl}
        backendStatus={backendStatus}
        onChangeRecordId={(nextId) =>
          setFullRecord((prev) => applyRecordId(prev, nextId))
        }
        onChangeBackendUrl={setBackendUrl}
        onCheckHealth={checkBackendHealth}
        onSave={handleSaveToBackend}
        onLoad={handleLoadFromBackend}
        autoSaveState={autoSave.state}
        autoSaveEnabled={autoSave.enabled}
        autoSavedAt={autoSave.lastSavedAt}
        retryCountdownSec={autoSave.retryCountdownSec}
        onToggleAutoSave={autoSave.setEnabled}
      />

      <RecordListBar
        open={backendBarOpen && canUseBackend}
        currentRecordId={fullRecord.recordId}
        records={recordList}
        loading={listLoading}
        onRefresh={() => refreshRecordList(false)}
        onSelectRecord={(id) => loadRecordById(id, false)}
        onDeleteRecord={handleDeleteRecord}
      />

      {printAll && (
        <div className="no-print bg-amber-50 border-b border-amber-200 text-amber-900 text-xs px-4 py-2 flex items-center gap-3">
          <span>
            正在准备打印全部 {totalCombinedPages} 页（正面 {p1PageCount} 页 + 续页 1 页），每页一张 A4。
          </span>
          <button
            type="button"
            onClick={() => setPrintAll(false)}
            className="rounded border border-amber-400 px-2 py-0.5 font-medium hover:bg-amber-100 cursor-pointer"
          >
            返回编辑
          </button>
        </div>
      )}

      <ToastBanner toast={toast} />

      <main className="flex-1 max-w-none w-full mx-auto p-3 sm:p-5 space-y-6">
        {(printAll || activeView === 'page1') && (
          <Page1Record
            key={recordSession}
            data={fullRecord.page1}
            onChange={setPage1}
            curPage={curP1Page}
            pageCount={p1PageCount}
            totalCombinedPages={totalCombinedPages}
            printAll={printAll}
            drawerOpen={drawerOpen}
            onGoToPage={handleGoToP1Page}
            onNotify={showToast}
            onOpenDrawer={() => setDrawerOpen(true)}
          />
        )}

        {(printAll || activeView === 'page2') && (
          <Page2Record
            data={fullRecord.page2}
            onChange={setPage2}
            pageNumber={totalCombinedPages}
            totalCombinedPages={totalCombinedPages}
            drawerOpen={drawerOpen}
            printAll={printAll}
            onNotify={showToast}
          />
        )}
      </main>
    </div>
  );
}

function backendUrlStatePlaceholder(): boolean {
  return true;
}