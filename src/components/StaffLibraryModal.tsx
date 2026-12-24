// frontend/src/components/StaffLibraryModal.tsx
import React, { useMemo, useState } from 'react';
import { Plus, RotateCcw, Search, Trash2, Users, X } from 'lucide-react';
import {
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  staffLibraryKey,
  type StaffMember,
  type StaffRole,
} from '../data/staffLibrary';

export interface StaffLibraryModalProps {
  open: boolean;
  onClose: () => void;
  allStaff: StaffMember[];
  customStaff: StaffMember[];
  deletedStaffKeys: string[];
  onSaveCustomStaff: (nextCustomStaff: StaffMember[]) => void;
  onSaveDeletedStaffKeys: (nextDeletedStaffKeys: string[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  initialRole?: StaffRole;
}

type StaffFormState = {
  editingId: string | null;
  name: string;
  pinyin: string;
  fullPinyin: string;
  role: StaffRole;
  title: string;
};

const createEmptyForm = (role: StaffRole = 'anesthesiologist'): StaffFormState => ({
  editingId: null,
  name: '',
  pinyin: '',
  fullPinyin: '',
  role,
  title: '',
});

export default function StaffLibraryModal({
  open,
  onClose,
  allStaff,
  customStaff,
  deletedStaffKeys,
  onSaveCustomStaff,
  onSaveDeletedStaffKeys,
  onNotify,
  initialRole = 'anesthesiologist',
}: StaffLibraryModalProps) {
  const [form, setForm] = useState<StaffFormState>(() => createEmptyForm(initialRole));
  const [filterRole, setFilterRole] = useState<'ALL' | StaffRole>('ALL');
  const [filterQuery, setFilterQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const filteredStaff = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return allStaff.filter((s) => {
      const roleOk = filterRole === 'ALL' || s.role === filterRole;
      if (!roleOk) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.pinyin.toLowerCase().includes(q) ||
        (s.fullPinyin && s.fullPinyin.toLowerCase().includes(q)) ||
        (s.title && s.title.toLowerCase().includes(q))
      );
    });
  }, [allStaff, filterRole, filterQuery]);

  if (!open) return null;

  const handleStartEdit = (member: StaffMember) => {
    setErrorMsg('');
    setForm({
      editingId: member.isCustom ? member.id : null,
      name: member.name,
      pinyin: member.pinyin,
      fullPinyin: member.fullPinyin || '',
      role: member.role,
      title: member.title || '',
    });
  };

  const handleResetForm = () => {
    setErrorMsg('');
    setForm(createEmptyForm(filterRole === 'ALL' ? 'anesthesiologist' : filterRole));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    const pinyin = form.pinyin.trim().toLowerCase();

    if (!name) {
      setErrorMsg('请填写人员姓名');
      return;
    }
    if (!pinyin) {
      setErrorMsg('请填写拼音首字母（如：zs、ly），方便术中快速输入');
      return;
    }

    const record: StaffMember = {
      id: form.editingId || `custom-staff-${Date.now()}`,
      name,
      pinyin,
      fullPinyin: form.fullPinyin.trim().toLowerCase() || undefined,
      role: form.role,
      title: form.title.trim(),
      isCustom: true,
    };

    const existsIdx = customStaff.findIndex(
      (s) =>
        s.id === record.id ||
        (s.role === record.role && s.name.trim().toLowerCase() === record.name.trim().toLowerCase())
    );

    const nextCustom =
      existsIdx >= 0
        ? customStaff.map((s, idx) => (idx === existsIdx ? record : s))
        : [record, ...customStaff];

    // 若此前删除过同名同类别人员，重新保存即视为恢复该人员
    const key = staffLibraryKey(record.role, record.name);
    if (deletedStaffKeys.includes(key)) {
      onSaveDeletedStaffKeys(deletedStaffKeys.filter((k) => k !== key));
    }
    onSaveCustomStaff(nextCustom);
    setErrorMsg('');
    setForm(createEmptyForm(form.role));
    onNotify(
      existsIdx >= 0
        ? `已更新${STAFF_ROLE_LABELS[record.role]}「${name}」`
        : `已添加${STAFF_ROLE_LABELS[record.role]}「${name}」`
    );
  };

  // 每一行（含默认人员）都可删除：默认人员记入删除键持久隐藏，自定义人员同步移出
  const handleDelete = (member: StaffMember) => {
    const key = staffLibraryKey(member.role, member.name);
    const nextCustom = customStaff.filter(
      (s) => s.id !== member.id && staffLibraryKey(s.role, s.name) !== key
    );
    if (nextCustom.length !== customStaff.length) {
      onSaveCustomStaff(nextCustom);
    }
    if (!deletedStaffKeys.includes(key)) {
      onSaveDeletedStaffKeys([...deletedStaffKeys, key]);
    }
    if (form.editingId === member.id) {
      handleResetForm();
    }
    onNotify(`已删除人员「${member.name}」`);
  };

  const handleRestoreDefaults = () => {
    if (customStaff.length === 0 && deletedStaffKeys.length === 0) return;
    onSaveCustomStaff([]);
    onSaveDeletedStaffKeys([]);
    handleResetForm();
    onNotify('已清空自定义与删除记录并恢复默认人员库');
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-teal-600" />
            <h2 className="text-sm font-bold text-slate-900">
              维护医护人员库（麻醉医师 / 麻醉护士 / 手术医师 / 手术室护士）
            </h2>
            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">
              共 {allStaff.length} 人（自定义 {customStaff.length} 人）
            </span>
          </div>
          <div className="flex items-center gap-2">
            {(customStaff.length > 0 || deletedStaffKeys.length > 0) && (
              <button
                type="button"
                onClick={handleRestoreDefaults}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认库
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              title="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 主体 */}
        <div className="grid flex-1 grid-cols-1 divide-y divide-slate-200 overflow-hidden md:grid-cols-12 md:divide-x md:divide-y-0">
          {/* 左侧新增/编辑表单 */}
          <form
            onSubmit={handleSubmit}
            className="space-y-2.5 overflow-y-auto bg-slate-50/60 p-4 text-xs md:col-span-5"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">
                {form.editingId ? '编辑自定义人员' : '新增 / 覆盖人员'}
              </span>
              {form.editingId && (
                <button
                  type="button"
                  onClick={handleResetForm}
                  className="text-[11px] text-teal-700 hover:underline cursor-pointer"
                >
                  取消编辑
                </button>
              )}
            </div>

            <label className="block">
              <span className="text-slate-600">人员类别 *</span>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
              >
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {STAFF_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-slate-600">姓名 *</span>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="如：张三"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">拼音首字母 *</span>
                <input
                  type="text"
                  value={form.pinyin}
                  onChange={(e) => setForm({ ...form, pinyin: e.target.value })}
                  placeholder="如：zs"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-slate-600">职称/备注（可选）</span>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="如：副主任医师"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">全拼（可选）</span>
                <input
                  type="text"
                  value={form.fullPinyin}
                  onChange={(e) => setForm({ ...form, fullPinyin: e.target.value })}
                  placeholder="如：zhangsan"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 py-2 font-semibold text-white transition hover:bg-teal-700 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {form.editingId ? '保存修改' : '保存到人员库'}
            </button>
          </form>

          {/* 右侧列表 */}
          <div className="flex flex-col overflow-hidden p-4 text-xs md:col-span-7">
            <div className="mb-3 flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[150px]">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="搜索姓名、拼音首字母或职称..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <select
                value={filterRole}
                onChange={(e) => setFilterRole(e.target.value as 'ALL' | StaffRole)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">全部类别</option>
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {STAFF_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
              {filteredStaff.length === 0 ? (
                <div className="py-10 text-center text-slate-400">没有匹配的人员</div>
              ) : (
                filteredStaff.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-white px-3 py-2 hover:border-slate-300"
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{member.name}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600">
                          {member.pinyin}
                        </span>
                        <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-500">
                          {STAFF_ROLE_LABELS[member.role]}
                        </span>
                        {member.title && (
                          <span className="text-[11px] text-slate-500">{member.title}</span>
                        )}
                        {member.isCustom && (
                          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                            自定义
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(member)}
                        className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(member)}
                        className="inline-flex items-center gap-0.5 rounded border border-slate-200 px-1.5 py-1 text-[11px] text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        title="删除人员"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}