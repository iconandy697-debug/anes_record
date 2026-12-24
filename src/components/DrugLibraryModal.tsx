// frontend/src/components/DrugLibraryModal.tsx
import React, { useMemo, useState } from 'react';
import { Pill, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import {
  DRUG_CATEGORIES,
  drugLibraryKey,
  type DrugPreset,
} from '../data/anesthesiaDrugs';
import { isOxygenInhalation } from '../utils/doseUnit';

export interface DrugLibraryModalProps {
  open: boolean;
  onClose: () => void;
  allDrugs: DrugPreset[];
  customDrugs: DrugPreset[];
  deletedDrugKeys: string[];
  onSaveCustomDrugs: (nextCustomDrugs: DrugPreset[]) => void;
  onSaveDeletedDrugKeys: (nextDeletedDrugKeys: string[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type DrugEditorForm = {
  editingId: string | null;
  name: string;
  pinyin: string;
  aliasText: string;
  category: DrugPreset['category'];
  defaultType: 'continuous' | 'bolus' | 'inhalation';
  defaultConcentration: string;
  defaultDose: string;
  defaultRoute: string;
  commonDosesText: string;
  concentrationOptionsText: string;
};

const createEmptyForm = (): DrugEditorForm => ({
  editingId: null,
  name: '',
  pinyin: '',
  aliasText: '',
  category: '镇静催眠',
  defaultType: 'bolus',
  defaultConcentration: '',
  defaultDose: '',
  defaultRoute: 'i.v.',
  commonDosesText: '',
  concentrationOptionsText: '',
});

export default function DrugLibraryModal({
  open,
  onClose,
  allDrugs,
  customDrugs,
  deletedDrugKeys,
  onSaveCustomDrugs,
  onSaveDeletedDrugKeys,
  onNotify,
}: DrugLibraryModalProps) {
  const [form, setForm] = useState<DrugEditorForm>(createEmptyForm);
  const [filterQuery, setFilterQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<'ALL' | DrugPreset['category']>('ALL');
  const [errorMsg, setErrorMsg] = useState('');

  const filteredDrugs = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return allDrugs.filter((d) => {
      const categoryOk = filterCategory === 'ALL' || d.category === filterCategory;
      if (!categoryOk) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.pinyin.toLowerCase().includes(q) ||
        (d.alias && d.alias.some((a) => a.toLowerCase().includes(q)))
      );
    });
  }, [allDrugs, filterQuery, filterCategory]);

  if (!open) return null;

  const handleStartEdit = (drug: DrugPreset) => {
    setErrorMsg('');
    setForm({
      editingId: drug.isCustom ? drug.id : null,
      name: drug.name,
      pinyin: drug.pinyin,
      aliasText: (drug.alias || []).join(', '),
      category: drug.category,
      defaultType: drug.defaultType,
      defaultConcentration: drug.defaultConcentration,
      defaultDose: drug.defaultDose,
      defaultRoute: drug.defaultRoute,
      commonDosesText: (drug.commonDoses || []).join(', '),
      concentrationOptionsText: (drug.concentrationOptions || []).join(', '),
    });
  };

  const handleResetForm = () => {
    setErrorMsg('');
    setForm(createEmptyForm());
  };

  const handleSubmitDrug = (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    const pinyin = form.pinyin.trim().toLowerCase();

    if (!name) {
      setErrorMsg('请填写药品名称');
      return;
    }
    if (!pinyin) {
      setErrorMsg('请填写拼音首字母（如：bbf、sftn），用于术中快速检索');
      return;
    }

    const alias = form.aliasText
      .split(/[,，;；]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const commonDoses = form.commonDosesText
      .split(/[,，;；]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);
    const concentrationOptions = form.concentrationOptionsText
      .split(/[,，;；]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);

    const record: DrugPreset = {
      id: form.editingId || `custom-${Date.now()}`,
      name,
      pinyin,
      alias,
      category: form.category,
      defaultType: form.defaultType,
      defaultConcentration: form.defaultConcentration.trim(),
      defaultDose: form.defaultDose.trim(),
      defaultRoute: form.defaultRoute.trim() || 'i.v.',
      commonDoses,
      concentrationOptions,
      isCustom: true,
    };

    const existsIdx = customDrugs.findIndex(
      (d) =>
        d.id === record.id ||
        d.name.trim().toLowerCase() === record.name.trim().toLowerCase()
    );

    const nextCustom =
      existsIdx >= 0
        ? customDrugs.map((d, i) => (i === existsIdx ? record : d))
        : [record, ...customDrugs];

    // 若此前删除过同名药品，重新保存即视为恢复该药品
    const key = drugLibraryKey(record.name);
    if (deletedDrugKeys.includes(key)) {
      onSaveDeletedDrugKeys(deletedDrugKeys.filter((k) => k !== key));
    }
    onSaveCustomDrugs(nextCustom);
    setErrorMsg('');
    setForm(createEmptyForm());
    onNotify(existsIdx >= 0 ? `已更新自定义药品「${name}」` : `已添加自定义药品「${name}」`);
  };

  // 每一行（含内置药品）都可删除：内置药品记入删除键持久隐藏，自定义药品同步移出
  const handleDelete = (drug: DrugPreset) => {
    const key = drugLibraryKey(drug.name);
    const nextCustom = customDrugs.filter(
      (d) => d.id !== drug.id && drugLibraryKey(d.name) !== key
    );
    if (nextCustom.length !== customDrugs.length) {
      onSaveCustomDrugs(nextCustom);
    }
    if (!deletedDrugKeys.includes(key)) {
      onSaveDeletedDrugKeys([...deletedDrugKeys, key]);
    }
    if (form.editingId === drug.id) {
      setForm(createEmptyForm());
    }
    onNotify(`已删除药品「${drug.name}」`);
  };

  const handleRestoreDefaults = () => {
    if (customDrugs.length === 0 && deletedDrugKeys.length === 0) return;
    onSaveCustomDrugs([]);
    onSaveDeletedDrugKeys([]);
    setForm(createEmptyForm());
    onNotify('已清空自定义与删除记录并恢复默认常用药库');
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
        {/* 弹窗头部 */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Pill className="h-4 w-4 text-teal-600" />
            <h2 className="text-sm font-bold text-slate-900">自定义维护麻醉常用药物库</h2>
            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">
              共 {allDrugs.length} 种（自定义 {customDrugs.length} 种）
            </span>
          </div>
          <div className="flex items-center gap-2">
            {(customDrugs.length > 0 || deletedDrugKeys.length > 0) && (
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
              title="关闭弹窗"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 弹窗主体：左侧新增/编辑表单，右侧药库检索列表 */}
        <div className="grid flex-1 grid-cols-1 divide-y divide-slate-200 overflow-hidden md:grid-cols-12 md:divide-x md:divide-y-0">
          {/* 左侧：新增 / 编辑 */}
          <form
            onSubmit={handleSubmitDrug}
            className="space-y-2.5 overflow-y-auto bg-slate-50/60 p-4 text-xs md:col-span-5"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800">
                {form.editingId ? '编辑自定义药品' : '新增 / 覆盖常用药品'}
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

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-slate-600">药品名称 *</span>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="如：去甲肾上腺素"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">拼音首字母 *</span>
                <input
                  type="text"
                  value={form.pinyin}
                  onChange={(e) => setForm({ ...form, pinyin: e.target.value })}
                  placeholder="如：qjssxs"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-slate-600">药物分类</span>
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value as DrugPreset['category'] })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 focus:border-teal-600 focus:outline-none"
                >
                  {DRUG_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-slate-600">默认给药方式</span>
                <select
                  value={form.defaultType}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultType: e.target.value as 'continuous' | 'bolus' | 'inhalation',
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 focus:border-teal-600 focus:outline-none"
                >
                  <option value="bolus">单次用药</option>
                  <option value="continuous">持续泵注</option>
                  <option value="inhalation">吸入</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {!isOxygenInhalation(form.name) && (
                <label className="block">
                  <span className="text-slate-600">默认浓度</span>
                  <input
                    type="text"
                    value={form.defaultConcentration}
                    onChange={(e) =>
                      setForm({ ...form, defaultConcentration: e.target.value })
                    }
                    placeholder="如：40μg/ml"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
                  />
                </label>
              )}
              <label className={`block ${isOxygenInhalation(form.name) ? 'col-span-2' : ''}`}>
                <span className="text-slate-600">
                  {isOxygenInhalation(form.name)
                    ? '默认氧流量'
                    : form.defaultType === 'inhalation'
                      ? '默认吸入浓度'
                      : form.defaultType === 'continuous'
                        ? '默认输注速度'
                        : '默认用药剂量'}
                </span>
                <input
                  type="text"
                  value={form.defaultDose}
                  onChange={(e) => setForm({ ...form, defaultDose: e.target.value })}
                  placeholder={
                    isOxygenInhalation(form.name)
                      ? '如：2'
                      : form.defaultType === 'inhalation'
                        ? '如：2%'
                        : form.defaultType === 'continuous'
                          ? '如：4'
                          : '如：10μg'
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-slate-600">默认给药途径</span>
                <input
                  type="text"
                  value={form.defaultRoute}
                  onChange={(e) => setForm({ ...form, defaultRoute: e.target.value })}
                  placeholder="如：i.v."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">别名/缩写（可选）</span>
                <input
                  type="text"
                  value={form.aliasText}
                  onChange={(e) => setForm({ ...form, aliasText: e.target.value })}
                  placeholder="逗号分隔，如 ne, 去甲"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-slate-600">常用剂量（可选，逗号分隔）</span>
                <input
                  type="text"
                  value={form.commonDosesText}
                  onChange={(e) => setForm({ ...form, commonDosesText: e.target.value })}
                  placeholder="如：25μg, 50μg, 0.1mg"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">常用浓度（可选，逗号分隔）</span>
                <input
                  type="text"
                  value={form.concentrationOptionsText}
                  onChange={(e) =>
                    setForm({ ...form, concentrationOptionsText: e.target.value })
                  }
                  placeholder="如：20μg/ml, 40μg/ml"
                  title="持续泵注药的常用配制浓度，录入时可直接点选，供按体重换算泵速"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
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
              {form.editingId ? '保存修改' : '保存到药物库'}
            </button>
          </form>

          {/* 右侧：药库列表 */}
          <div className="flex flex-col overflow-hidden p-4 text-xs md:col-span-7">
            <div className="mb-3 flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="搜索药名、拼音首字母或别名..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2.5 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <select
                value={filterCategory}
                onChange={(e) =>
                  setFilterCategory(e.target.value as 'ALL' | DrugPreset['category'])
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">全部分类</option>
                {DRUG_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
              {filteredDrugs.length === 0 ? (
                <div className="py-10 text-center text-slate-400">没有匹配的药品</div>
              ) : (
                filteredDrugs.map((drug) => (
                  <div
                    key={drug.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-white px-3 py-2 hover:border-slate-300"
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{drug.name}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600">
                          {drug.pinyin}
                        </span>
                        <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-500">
                          {drug.category}
                        </span>
                        {drug.isCustom && (
                          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                            自定义
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {drug.defaultType === 'inhalation'
                          ? '吸入'
                          : drug.defaultType === 'continuous'
                            ? '持续泵注'
                            : '单次用药'}{' '}
                        ·{' '}
                        {drug.defaultConcentration || '-'} · 默认{' '}
                        {drug.defaultDose || '-'} · {drug.defaultRoute || '-'}
                        {drug.commonDoses?.length
                          ? ` · 常用 ${drug.commonDoses.join('/')}`
                          : ''}
                        {drug.concentrationOptions?.length
                          ? ` · 浓度 ${drug.concentrationOptions.join('/')}`
                          : ''}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(drug)}
                        className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(drug)}
                        className="inline-flex items-center gap-0.5 rounded border border-slate-200 px-1.5 py-1 text-[11px] text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        title="删除药品"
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