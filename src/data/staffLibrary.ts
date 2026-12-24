// frontend/src/data/staffLibrary.ts

export type StaffRole =
  | 'anesthesiologist' // 麻醉医师
  | 'anesthesiaNurse'  // 麻醉护士
  | 'surgeon'          // 手术医师
  | 'orNurse';         // 手术室护士（器械/巡回）

export interface StaffMember {
  id: string;
  name: string;        // 姓名
  pinyin: string;      // 拼音首字母（小写）
  fullPinyin?: string; // 全拼（可选）
  role: StaffRole;     // 所属角色
  title?: string;      // 职称/备注
  department?: string; // 科室/组别
  isCustom?: boolean;  // 是否自定义
}

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  anesthesiologist: '麻醉医师',
  anesthesiaNurse: '麻醉护士',
  surgeon: '手术医师',
  orNurse: '手术室护士',
};

export const STAFF_ROLES: StaffRole[] = [
  'anesthesiologist',
  'anesthesiaNurse',
  'surgeon',
  'orNurse',
];

const CUSTOM_STAFF_STORAGE_KEY = 'anesthesia_custom_staff_v1';
const DELETED_STAFF_STORAGE_KEY = 'anesthesia_deleted_staff_v1';
const RECENT_STAFF_STORAGE_KEY = 'anesthesia_recent_staff_v1';
const MAX_RECENT_STAFF = 8;

type RecentStaffMap = Partial<Record<StaffRole, string[]>>;

function normalizeSearchText(value: string): string {
  return value.trim().toLowerCase().replace(/[\s._\-/·,，]/g, '');
}

function isSubsequence(query: string, target: string): boolean {
  if (!query || !target) return false;
  let index = 0;
  for (const ch of target) {
    if (ch === query[index]) index += 1;
    if (index >= query.length) return true;
  }
  return false;
}

function readRecentStaffMap(): RecentStaffMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(RECENT_STAFF_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const map: RecentStaffMap = {};
    for (const role of STAFF_ROLES) {
      const list = (parsed as Record<string, unknown>)[role];
      if (!Array.isArray(list)) continue;
      map[role] = list.map((item) => String(item || '').trim()).filter(Boolean).slice(0, MAX_RECENT_STAFF);
    }
    return map;
  } catch {
    return {};
  }
}

export function loadRecentStaffNames(role?: StaffRole): string[] {
  const map = readRecentStaffMap();
  if (!role) return STAFF_ROLES.flatMap((item) => map[item] || []);
  return map[role] || [];
}

export function rememberStaffName(role: StaffRole | undefined, name: string): string[] {
  const clean = name.trim();
  if (!role || !clean || typeof window === 'undefined') return loadRecentStaffNames(role);
  const map = readRecentStaffMap();
  const nextForRole = [clean, ...(map[role] || []).filter((item) => item !== clean)].slice(0, MAX_RECENT_STAFF);
  map[role] = nextForRole;
  try {
    window.localStorage.setItem(RECENT_STAFF_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 忽略存储配额异常
  }
  return nextForRole;
}

function staffMatchScore(member: StaffMember, query: string): number {
  const name = normalizeSearchText(member.name);
  const pinyin = normalizeSearchText(member.pinyin);
  const fullPinyin = normalizeSearchText(member.fullPinyin || '');
  const title = normalizeSearchText(member.title || '');

  if (pinyin === query) return 0;
  if (name === query) return 1;
  if (fullPinyin === query) return 2;
  if (pinyin.startsWith(query)) return 3;
  if (name.startsWith(query)) return 4;
  if (fullPinyin.startsWith(query)) return 5;
  if (pinyin.includes(query)) return 6;
  if (fullPinyin.includes(query)) return 7;
  if (name.includes(query)) return 8;
  if (title.includes(query)) return 9;
  if (query.length >= 2 && /^[a-z0-9]+$/.test(query) && (isSubsequence(query, pinyin) || isSubsequence(query, fullPinyin))) {
    return 10;
  }
  return Number.POSITIVE_INFINITY;
}

export const DEFAULT_STAFF_LIBRARY: StaffMember[] = [
  // 麻醉医师
  { id: 'st-anes-1', name: '张伟', pinyin: 'zw', fullPinyin: 'zhangwei', role: 'anesthesiologist', title: '主任医师' },
  { id: 'st-anes-2', name: '李明', pinyin: 'lm', fullPinyin: 'liming', role: 'anesthesiologist', title: '副主任医师' },
  { id: 'st-anes-3', name: '王芳', pinyin: 'wf', fullPinyin: 'wangfang', role: 'anesthesiologist', title: '主治医师' },
  { id: 'st-anes-4', name: '陈静', pinyin: 'cj', fullPinyin: 'chenjing', role: 'anesthesiologist', title: '主治医师' },

  // 麻醉护士
  { id: 'st-anurn-1', name: '赵敏', pinyin: 'zm', fullPinyin: 'zhaomin', role: 'anesthesiaNurse', title: '主管护师' },
  { id: 'st-anurn-2', name: '孙丽', pinyin: 'sl', fullPinyin: 'sunli', role: 'anesthesiaNurse', title: '护师' },
  { id: 'st-anurn-3', name: '周磊', pinyin: 'zl', fullPinyin: 'zhoulei', role: 'anesthesiaNurse', title: '护师' },

  // 手术医师
  { id: 'st-surg-1', name: '刘洋', pinyin: 'ly', fullPinyin: 'liuyang', role: 'surgeon', title: '主任医师' },
  { id: 'st-surg-2', name: '黄强', pinyin: 'hq', fullPinyin: 'huangqiang', role: 'surgeon', title: '副主任医师' },
  { id: 'st-surg-3', name: '杨帆', pinyin: 'yf', fullPinyin: 'yangfan', role: 'surgeon', title: '主治医师' },

  // 手术室护士（用于器械护士、巡回护士）
  { id: 'st-orn-1', name: '吴梅', pinyin: 'wm', fullPinyin: 'wumei', role: 'orNurse', title: '副主任护师' },
  { id: 'st-orn-2', name: '徐婷', pinyin: 'xt', fullPinyin: 'xuting', role: 'orNurse', title: '主管护师' },
  { id: 'st-orn-3', name: '朱琳', pinyin: 'zl', fullPinyin: 'zhulin', role: 'orNurse', title: '护师' },
  { id: 'st-orn-4', name: '马超', pinyin: 'mc', fullPinyin: 'machao', role: 'orNurse', title: '护师' },
];

export function loadCustomStaff(): StaffMember[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_STAFF_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.name === 'string' && item.name.trim())
      .map((item, idx) => ({
        id: String(item.id || `custom-staff-${idx}`),
        name: String(item.name).trim(),
        pinyin: String(item.pinyin || '').trim().toLowerCase(),
        fullPinyin: item.fullPinyin ? String(item.fullPinyin).trim().toLowerCase() : undefined,
        role: STAFF_ROLES.includes(item.role) ? item.role : 'anesthesiologist',
        title: item.title ? String(item.title).trim() : '',
        department: item.department ? String(item.department).trim() : '',
        isCustom: true,
      }));
  } catch {
    return [];
  }
}

export function saveCustomStaff(staffList: StaffMember[]): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = staffList.map((s) => ({ ...s, isCustom: true }));
    window.localStorage.setItem(CUSTOM_STAFF_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // 忽略存储配额异常
  }
}

// 人员库唯一键：同类别同姓名视为同一人（覆盖/删除都按此键匹配）
export const staffLibraryKey = (role: StaffRole, name: string): string =>
  `${role}::${name.trim().toLowerCase()}`;

export function loadDeletedStaffKeys(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_STAFF_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => String(item || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function saveDeletedStaffKeys(keys: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DELETED_STAFF_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // 忽略存储配额异常
  }
}

export function mergeStaffLibrary(
  customStaff: StaffMember[],
  deletedKeys: string[] = []
): StaffMember[] {
  const deleted = new Set(deletedKeys);
  const customMap = new Map<string, StaffMember>();
  for (const s of customStaff) {
    const key = staffLibraryKey(s.role, s.name);
    if (deleted.has(key)) continue;
    customMap.set(key, { ...s, isCustom: true });
  }

  const mergedDefaults = DEFAULT_STAFF_LIBRARY.map((def) => {
    const key = staffLibraryKey(def.role, def.name);
    if (deleted.has(key)) return null;
    const override = customMap.get(key);
    if (override) {
      customMap.delete(key);
      return override;
    }
    return { ...def, isCustom: false };
  }).filter((member): member is StaffMember => member !== null);

  return [...Array.from(customMap.values()), ...mergedDefaults];
}

/**
 * 严格按角色检索，不会跨角色混入；excludeNames 可排除已被其他字段占用的姓名（如器械/巡回护士互斥）。
 * 没输入时最近使用排在最前；有关键词时先按姓名、首字母、全拼匹配，同分再让最近使用靠前。
 */
export function searchStaff(
  keyword: string,
  staffList: StaffMember[] = DEFAULT_STAFF_LIBRARY,
  role?: StaffRole,
  recentNames: string[] = [],
  excludeNames: string[] = []
): StaffMember[] {
  const excluded = new Set(
    excludeNames.map((name) => String(name || '').trim().toLowerCase()).filter(Boolean)
  );
  const scopedPool = staffList.filter(
    (s) => (!role || s.role === role) && !excluded.has(s.name.trim().toLowerCase())
  );
  const query = normalizeSearchText(keyword);
  const recentIndex = (member: StaffMember) => {
    const index = recentNames.indexOf(member.name);
    return index === -1 ? 1000 : index;
  };

  return scopedPool
    .map((member) => ({
      member,
      score: query ? staffMatchScore(member, query) : 0,
      recent: recentIndex(member),
    }))
    .filter((item) => !query || item.score < Number.POSITIVE_INFINITY)
    .sort((a, b) => {
      if (!query && a.recent !== b.recent) return a.recent - b.recent;
      if (a.score !== b.score) return a.score - b.score;
      if (a.recent !== b.recent) return a.recent - b.recent;
      return a.member.name.localeCompare(b.member.name, 'zh');
    })
    .slice(0, 12)
    .map((item) => item.member);
}