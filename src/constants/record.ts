// frontend/src/constants/record.ts
import type { StandardEventType } from '../types/record';

// ==================== 本地存储与接口常量 ====================
export const STORAGE_KEY_FULL = 'anesthesia_record_full_v1';
export const STORAGE_KEY_PAGE1_LEGACY = 'anesthesia_record_page1_v1';
export const STORAGE_KEY_PAGE2_LEGACY = 'anesthesia_record_page2_v1';

// 公网演示不填环境变量时为空（禁用后端请求）；本地/内网可设 VITE_API_BASE_URL
const rawBackendUrl =
  typeof import.meta !== 'undefined' && import.meta.env
    ? String(import.meta.env.VITE_API_BASE_URL ?? '').trim()
    : '';

export const DEFAULT_BACKEND_URL = rawBackendUrl.replace(/\/+$/, '');
export const BACKEND_ENABLED = DEFAULT_BACKEND_URL.length > 0;

export function isDemoReadonlyMode(): boolean {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const readonlyParam = params.get('readonly');
    if (readonlyParam === '1') return true;
    if (readonlyParam === '0') return false;
    if (params.get('demo') === '1') return true;
  }
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    return String(import.meta.env.VITE_DEMO_READONLY ?? '').toLowerCase() === 'true';
  }
  return false;
}

// ==================== SQLite 自动防抖落库 ====================
export const AUTO_SAVE_DEBOUNCE_MS = 1000;
export const AUTO_SAVE_RETRY_BASE_MS = 1000;
export const AUTO_SAVE_RETRY_MAX_MS = 30000;
export const AUTO_SAVE_ENABLED_KEY = 'anesthesia_autosave_enabled_v1';

// ==================== 分页与时间刻度常量 ====================
export const PAGE_MINUTES = 270;
export const MAX_PAGES = 8;
export const MAX_MINUTES = PAGE_MINUTES * MAX_PAGES;
export const STEP_MIN = 5;

export const CUSTOM_MONITOR_SLOT_COUNT = 2;

// ==================== SVG 网格与备注排版常量 ====================
export const LEFT_COL_W = 20;
export const SUB_LABEL_W = 72;
export const AXIS_L_X = LEFT_COL_W + SUB_LABEL_W;
export const GRID_X_DEFAULT = AXIS_L_X + 16;
export const GRID_W_DEFAULT = 918;
export const AXIS_R_DEFAULT = GRID_X_DEFAULT + GRID_W_DEFAULT;
export const VB_W = AXIS_R_DEFAULT;

export const TIME_H = 34;
export const REM_FONT = 11;
export const REM_LINE_H = 15;
export const REM_GAP = 14;
export const REM_MIN_H = 110;
export const REM_MAX_LINES = 12;
export const REM_COLS = 3;
export const REM_COL_GAP = 16;

// ==================== 临床图例与评分配置 ====================
export const EVENT_SYMBOLS: Record<
  StandardEventType,
  { code: string; label: string; color: string }
> = {
  anesthesia_start: { code: 'X', label: '麻醉开始', color: '#0f172a' },
  intubation: { code: '⊖', label: '插管', color: '#0f172a' },
  surgery_start: { code: '⊙', label: '手术开始', color: '#0f172a' },
  surgery_end: { code: '⊗', label: '手术结束', color: '#0f172a' },
  extubation: { code: '⊘', label: '拔管', color: '#0f172a' },
  spontaneous_breathing: { code: '。', label: '自主呼吸', color: '#0f172a' },
  free_note: { code: '@', label: '自由备注', color: '#0f172a' },
};

export function getEventSymbol(type: string) {
  return EVENT_SYMBOLS[type as StandardEventType];
}

export const ALDRETE_CRITERIA: Record<
  string,
  {
    label: string;
    options: Array<{ score: number; text: string }>;
  }
> = {
  activity: {
    label: '肌力 / 肢体活动 (Activity)',
    options: [
      { score: 2, text: '2分：能自主活动四肢或遵指令活动' },
      { score: 1, text: '1分：仅能活动两肢或轻微活动' },
      { score: 0, text: '0分：不能活动四肢' },
    ],
  },
  respiration: {
    label: '呼吸 (Respiration)',
    options: [
      { score: 2, text: '2分：能深呼吸及自由咳嗽' },
      { score: 1, text: '1分：呼吸困难或呼吸受限' },
      { score: 0, text: '0分：呼吸暂停 / 窒息' },
    ],
  },
  circulation: {
    label: '循环 / 血压 (Circulation)',
    options: [
      { score: 2, text: '2分：血压在术前基础值 ±20% 以内' },
      { score: 1, text: '1分：血压在术前基础值 ±20%~49% 以内' },
      { score: 0, text: '0分：血压较术前基础值变化 ≥50%' },
    ],
  },
  consciousness: {
    label: '意识 (Consciousness)',
    options: [
      { score: 2, text: '2分：完全清醒、定向力正常' },
      { score: 1, text: '1分：呼之能应 / 唤醒后可保持清醒' },
      { score: 0, text: '0分：对刺激无反应' },
    ],
  },
  oxygen: {
    label: '氧饱和度 (Oxygen Saturation)',
    options: [
      { score: 2, text: '2分：不吸氧可维持 SpO2 > 92%' },
      { score: 1, text: '1分：需吸氧维持 SpO2 > 90%' },
      { score: 0, text: '0分：吸氧下 SpO2 < 90%' },
    ],
  },
};