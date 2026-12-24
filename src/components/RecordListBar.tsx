// frontend/src/components/RecordListBar.tsx
import { RefreshCw, Trash2 } from 'lucide-react';
import type { RecordSummaryItem } from '../api/recordsApi';

interface RecordListBarProps {
  open: boolean;
  currentRecordId: string;
  records: RecordSummaryItem[];
  loading: boolean;
  onRefresh: () => void;
  onSelectRecord: (recordId: string) => void;
  onDeleteRecord: (recordId: string) => void;
}

export default function RecordListBar({
  open,
  currentRecordId,
  records,
  loading,
  onRefresh,
  onSelectRecord,
  onDeleteRecord,
}: RecordListBarProps) {
  if (!open) return null;

  return (
    <div className="no-print border-t border-slate-200 bg-slate-50/80 px-3 sm:px-5 py-2">
      <div className="max-w-none mx-auto space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-slate-700">
            SQLite 已存记录（共 {records.length} 条，点击卡片加载，右侧图标可删除）
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 font-medium cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? '刷新中...' : '刷新列表'}
          </button>
        </div>

        {records.length === 0 ? (
          <div className="rounded border border-dashed border-slate-300 bg-white px-3 py-2 text-slate-500">
            暂无已存记录。你可以先点保存到 SQLite，再点刷新列表。
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {records.map((item) => {
              const isSelected = item.id === currentRecordId;
              return (
                <div
                  key={item.id}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 transition ${
                    isSelected
                      ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-600'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectRecord(item.id)}
                    className="text-left cursor-pointer"
                  >
                    <div className="font-mono text-[11px] font-semibold truncate max-w-[200px]">
                      {item.id}
                    </div>
                    <div className="text-[11px] text-slate-600 flex items-center gap-2 mt-0.5">
                      <span>{item.patient_name || '未填姓名'}</span>
                      {item.record_date && <span>· {item.record_date}</span>}
                      {item.status && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700">
                          {item.status}
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    title={`删除记录 ${item.id}`}
                    aria-label={`删除记录 ${item.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRecord(item.id);
                    }}
                    className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}