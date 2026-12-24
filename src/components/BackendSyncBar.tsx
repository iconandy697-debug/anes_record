// frontend/src/components/BackendSyncBar.tsx
import { AlertTriangle, Check, Cloud, CloudOff, Loader2, PauseCircle } from 'lucide-react';
import type { AutoSaveState } from '../hooks/useAutoSaveBackend';

export type BackendStatus = 'idle' | 'online' | 'offline' | 'syncing';

interface BackendSyncBarProps {
  open: boolean;
  recordId: string;
  backendUrl: string;
  backendStatus: BackendStatus;
  onChangeRecordId: (nextId: string) => void;
  onChangeBackendUrl: (nextUrl: string) => void;
  onCheckHealth: () => void;
  onSave: () => void;
  onLoad: () => void;
  autoSaveState: AutoSaveState;
  autoSaveEnabled: boolean;
  autoSavedAt: number | null;
  retryCountdownSec: number | null;
  onToggleAutoSave: (next: boolean) => void;
}

export default function BackendSyncBar({
  open,
  recordId,
  backendUrl,
  backendStatus,
  onChangeRecordId,
  onChangeBackendUrl,
  onCheckHealth,
  onSave,
  onLoad,
  autoSaveState,
  autoSaveEnabled,
  autoSavedAt,
  retryCountdownSec,
  onToggleAutoSave,
}: BackendSyncBarProps) {
  if (!open) return null;

  const autoBadge = (() => {
    if (!autoSaveEnabled) {
      return {
        cls: 'bg-white text-slate-500 border border-slate-200',
        icon: <PauseCircle className="w-3 h-3" />,
        text: '自动保存已关闭 · 手动模式',
      };
    }
    switch (autoSaveState) {
      case 'offline':
        return {
          cls: 'bg-rose-50 text-rose-700 border border-rose-200',
          icon: <AlertTriangle className="w-3 h-3" />,
          text:
            retryCountdownSec !== null
              ? `离线 · ${retryCountdownSec}s 后自动重试`
              : '离线 · 等待自动重试',
        };
      case 'saving':
        return {
          cls: 'bg-sky-50 text-sky-700 border border-sky-200',
          icon: <Loader2 className="w-3 h-3 animate-spin" />,
          text: '正在保存至 SQLite…',
        };
      case 'dirty':
        return {
          cls: 'bg-amber-50 text-amber-700 border border-amber-200',
          icon: <Loader2 className="w-3 h-3" />,
          text: '有改动 · 即将自动保存',
        };
      default:
        return {
          cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
          icon: <Check className="w-3 h-3" />,
          text: autoSavedAt
            ? `已自动保存 ${new Date(autoSavedAt).toLocaleTimeString('zh-CN', { hour12: false })}`
            : '自动保存已就绪',
        };
    }
  })();

  return (
    <div className="no-print border-t border-slate-200 bg-slate-50 px-3 sm:px-5 py-2">
      <div className="max-w-none mx-auto flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
            backendStatus === 'online'
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-white text-slate-600 border border-slate-200'
          }`}
        >
          {backendStatus === 'online' ? (
            <>
              <Cloud className="w-3 h-3" /> FastAPI 已连接
            </>
          ) : (
            <>
              <CloudOff className="w-3 h-3" /> 本地存储模式
            </>
          )}
        </span>

        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${autoBadge.cls}`}
          title="编辑或拖拽停止 1 秒后自动写入 SQLite；后端不可达时本地存储兜底并自动重试"
        >
          {autoBadge.icon}
          {autoBadge.text}
        </span>

        <label className="inline-flex items-center gap-1">
          <span className="text-slate-600">记录编号:</span>
          <input
            type="text"
            value={recordId}
            onChange={(e) => onChangeRecordId(e.target.value)}
            className="w-40 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
          />
        </label>

        <label className="inline-flex items-center gap-1">
          <span className="text-slate-600">服务地址:</span>
          <input
            type="text"
            value={backendUrl}
            onChange={(e) => onChangeBackendUrl(e.target.value)}
            className="w-44 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
          />
        </label>

        <label
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white cursor-pointer select-none"
          title="关闭后回到纯手动保存，仅点击「立即保存」才写入 SQLite"
        >
          <input
            type="checkbox"
            checked={autoSaveEnabled}
            onChange={(e) => onToggleAutoSave(e.target.checked)}
            className="accent-teal-600 cursor-pointer"
          />
          <span className="text-slate-700 font-medium">自动保存</span>
        </label>

        <button
          type="button"
          onClick={onCheckHealth}
          className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 font-medium cursor-pointer"
        >
          测试连接
        </button>
        <button
          type="button"
          onClick={onSave}
          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-900 text-white font-medium cursor-pointer"
          title="立即把当前整单写入 SQLite（与自动落库共用同一条链路）"
        >
          立即保存
        </button>
        <button
          type="button"
          onClick={onLoad}
          className="px-2.5 py-1 rounded border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 font-medium cursor-pointer"
        >
          从 SQLite 读取
        </button>
      </div>
    </div>
  );
}
