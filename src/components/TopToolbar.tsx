// frontend/src/components/TopToolbar.tsx
import React, { useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FilePlus2,
  Plus,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';

interface TopToolbarProps {
  activeView: 'page1' | 'page2';
  curP1Page: number;
  p1PageCount: number;
  p1ContentPages: number;
  maxPages: number;
  totalCombinedPages: number;
  backendBarOpen: boolean;
  drawerOpen: boolean;
  onChangeView: (view: 'page1' | 'page2') => void;
  onGoToP1Page: (pageIndex: number) => void;
  onAddP1Page: () => void;
  onRemoveLastP1Page: () => void;
  onLoadSample: () => void;
  onResetBlank: () => void;
  onImportJsonFile: (file: File) => void;
  onExportJson: () => void;
  onToggleBackendBar: () => void;
  onToggleDrawer: () => void;
  onPrintCurrent: () => void;
  onPrintAll: () => void;
}

export default function TopToolbar({
  activeView,
  curP1Page,
  p1PageCount,
  p1ContentPages,
  maxPages,
  totalCombinedPages,
  backendBarOpen,
  drawerOpen,
  onChangeView,
  onGoToP1Page,
  onAddP1Page,
  onRemoveLastP1Page,
  onLoadSample,
  onResetBlank,
  onImportJsonFile,
  onExportJson,
  onToggleBackendBar,
  onToggleDrawer,
  onPrintCurrent,
  onPrintAll,
}: TopToolbarProps) {
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onImportJsonFile(file);
    e.target.value = '';
  };

  return (
    <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-none mx-auto px-3 sm:px-5 py-2 flex flex-wrap items-center gap-2">
        <div className="mr-auto flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-slate-800">麻醉记录单</span>

          <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-xs font-medium">
            <button
              type="button"
              onClick={() => onChangeView('page1')}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                activeView === 'page1'
                  ? 'bg-white text-teal-700 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              正面（第 1~{p1PageCount} 页）
            </button>
            <button
              type="button"
              onClick={() => onChangeView('page2')}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition ${
                activeView === 'page2'
                  ? 'bg-white text-teal-700 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              续页（第 {totalCombinedPages} 页）
            </button>
          </div>

          {activeView === 'page1' && (
            <>
              <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white">
                <button
                  type="button"
                  onClick={() => onGoToP1Page(curP1Page - 1)}
                  disabled={curP1Page === 0}
                  aria-label="上一页"
                  className="p-1.5 rounded-l-lg text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span
                  className="px-2 text-xs font-medium tabular-nums text-slate-800"
                  aria-live="polite"
                >
                  第 {curP1Page + 1} 页 / 共 {totalCombinedPages} 页
                </span>
                <button
                  type="button"
                  onClick={() => onGoToP1Page(curP1Page + 1)}
                  disabled={curP1Page >= p1PageCount - 1}
                  aria-label="下一页"
                  className="p-1.5 rounded-r-lg text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={onAddP1Page}
                disabled={p1PageCount >= maxPages}
                title={p1PageCount >= maxPages ? `最多 ${maxPages} 页` : '新增正面时间轴页'}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                新增一页
              </button>

              <button
                type="button"
                onClick={onRemoveLastP1Page}
                disabled={p1PageCount <= p1ContentPages}
                title="末页没有任何记录时才能删除"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                删除末页
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onLoadSample}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <FilePlus2 className="w-4 h-4" />
          载入示例
        </button>

        <button
          type="button"
          onClick={onResetBlank}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          清空
        </button>

        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          导入 JSON
        </button>
        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleFileChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={onExportJson}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          导出 JSON
        </button>

        <button
          type="button"
          onClick={onToggleBackendBar}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
            backendBarOpen
              ? 'bg-slate-800 border-slate-800 text-white'
              : 'border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Database className="w-4 h-4" />
          SQLite 同步
        </button>

        <button
          type="button"
          onClick={onToggleDrawer}
          aria-pressed={drawerOpen}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
            drawerOpen
              ? 'border-teal-600 bg-teal-50 text-teal-700'
              : 'border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          {activeView === 'page1' ? '录入面板' : 'Aldrete 评分器'}
        </button>

        <button
          type="button"
          onClick={onPrintCurrent}
          className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          打印本页
        </button>

        <button
          type="button"
          onClick={onPrintAll}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          打印全部（{totalCombinedPages} 页）
        </button>
      </div>
    </header>
  );
}