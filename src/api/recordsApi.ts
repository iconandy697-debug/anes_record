// frontend/src/api/recordsApi.ts
import type { FullAnesthesiaRecord } from '../utils/recordUtils';
import { isDemoReadonlyMode } from '../constants/record';

export interface RecordSummaryItem {
  id: string;
  patient_name?: string;
  medical_record_no?: string;
  record_date?: string;
  status?: string;
  updated_at?: string;
}

function cleanBaseUrl(baseUrl: string): string {
  return (baseUrl ?? '').trim().replace(/\/+$/, '');
}

export async function pingBackend(baseUrl: string): Promise<boolean> {
  const url = cleanBaseUrl(baseUrl);
  if (!url) return false;
  try {
    const res = await fetch(`${url}/api/health`, { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function listBackendRecords(baseUrl: string): Promise<RecordSummaryItem[]> {
  const url = cleanBaseUrl(baseUrl);
  if (!url) return [];
  const res = await fetch(`${url}/api/records`, { method: 'GET' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchBackendRecord(
  baseUrl: string,
  recordId: string
): Promise<unknown> {
  const url = cleanBaseUrl(baseUrl);
  if (!url) throw new Error('Backend disabled (demo mode)');
  const res = await fetch(`${url}/api/records/${encodeURIComponent(recordId)}`, {
    method: 'GET',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function saveBackendRecord(
  baseUrl: string,
  record: FullAnesthesiaRecord,
  status: string = 'draft',
  signal?: AbortSignal
): Promise<unknown> {
  const url = cleanBaseUrl(baseUrl);
  if (!url || isDemoReadonlyMode()) {
    // 纯展示/只读模式：跳过落库，保持调用方无报错
    return { ok: true, skipped: true, id: record.recordId || '' };
  }
  const res = await fetch(`${url}/api/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      id: record.recordId || '',
      status,
      payload: record,
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function deleteBackendRecord(
  baseUrl: string,
  recordId: string
): Promise<unknown> {
  const url = cleanBaseUrl(baseUrl);
  if (!url || isDemoReadonlyMode()) {
    return { ok: true, skipped: true, id: recordId };
  }
  const res = await fetch(`${url}/api/records/${encodeURIComponent(recordId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}