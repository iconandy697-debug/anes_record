// frontend/src/components/ToastBanner.tsx
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export interface ToastMessage {
  id: number;
  msg: string;
  type: 'success' | 'error';
}

interface ToastBannerProps {
  toast: ToastMessage | null;
}

export default function ToastBanner({ toast }: ToastBannerProps) {
  if (!toast) return null;

  return (
    <div
      role={toast.type === 'error' ? 'alert' : 'status'}
      className={`no-print fixed bottom-5 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium shadow-lg ${
        toast.type === 'error' ? 'bg-rose-600 text-white' : 'bg-slate-900 text-white'
      }`}
    >
      {toast.type === 'error' ? (
        <AlertCircle className="w-4 h-4 shrink-0" />
      ) : (
        <CheckCircle2 className="w-4 h-4 shrink-0 text-teal-300" />
      )}
      {toast.msg}
    </div>
  );
}
