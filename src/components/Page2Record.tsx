// frontend/src/components/Page2Record.tsx
import React, { useMemo } from 'react';
import { AlertCircle, Calculator, Clock } from 'lucide-react';
import {
  ALDRETE_CRITERIA,
  calculateAldreteTotal,
  getRescueWindowInfo,
  type Page2Data,
} from '../utils/recordUtils';

export interface Page2RecordProps {
  data: Page2Data;
  onChange: React.Dispatch<React.SetStateAction<Page2Data>>;
  pageNumber: number;
  totalCombinedPages: number;
  drawerOpen: boolean;
  printAll: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export default function Page2Record({
  data,
  onChange,
  pageNumber,
  totalCombinedPages,
  drawerOpen,
  printAll,
  onNotify,
}: Page2RecordProps) {
  const aldreteTotal = useMemo(
    () => calculateAldreteTotal(data.dischargePacu.aldreteBreakdown),
    [data.dischargePacu.aldreteBreakdown]
  );

  const rescueWindowInfo = useMemo(
    () => getRescueWindowInfo(data.specialIncidents.rescueEventTime),
    [data.specialIncidents.rescueEventTime]
  );

  const updateMeta = (field: keyof Page2Data['meta'], value: string) =>
    onChange((prev) => ({ ...prev, meta: { ...prev.meta, [field]: value } }));

  const updateGA = (
    updater:
      | Partial<Page2Data['generalAnesthesia']>
      | ((ga: Page2Data['generalAnesthesia']) => Page2Data['generalAnesthesia'])
  ) =>
    onChange((prev) => ({
      ...prev,
      generalAnesthesia:
        typeof updater === 'function'
          ? updater(prev.generalAnesthesia)
          : { ...prev.generalAnesthesia, ...updater },
    }));

  const updateNA = (
    updater:
      | Partial<Page2Data['neuraxialAnesthesia']>
      | ((na: Page2Data['neuraxialAnesthesia']) => Page2Data['neuraxialAnesthesia'])
  ) =>
    onChange((prev) => ({
      ...prev,
      neuraxialAnesthesia:
        typeof updater === 'function'
          ? updater(prev.neuraxialAnesthesia)
          : { ...prev.neuraxialAnesthesia, ...updater },
    }));

  const updateRB = (
    updater:
      | Partial<Page2Data['regionalBlock']>
      | ((rb: Page2Data['regionalBlock']) => Page2Data['regionalBlock'])
  ) =>
    onChange((prev) => ({
      ...prev,
      regionalBlock:
        typeof updater === 'function'
          ? updater(prev.regionalBlock)
          : { ...prev.regionalBlock, ...updater },
    }));

  const updateIP = (
    updater:
      | Partial<Page2Data['invasiveProcedures']>
      | ((ip: Page2Data['invasiveProcedures']) => Page2Data['invasiveProcedures'])
  ) =>
    onChange((prev) => ({
      ...prev,
      invasiveProcedures:
        typeof updater === 'function'
          ? updater(prev.invasiveProcedures)
          : { ...prev.invasiveProcedures, ...updater },
    }));

  const updatePacu = (
    updater:
      | Partial<Page2Data['dischargePacu']>
      | ((d: Page2Data['dischargePacu']) => Page2Data['dischargePacu'])
  ) =>
    onChange((prev) => ({
      ...prev,
      dischargePacu:
        typeof updater === 'function'
          ? updater(prev.dischargePacu)
          : { ...prev.dischargePacu, ...updater },
    }));

  const updateSpecial = (
    updater:
      | Partial<Page2Data['specialIncidents']>
      | ((s: Page2Data['specialIncidents']) => Page2Data['specialIncidents'])
  ) =>
    onChange((prev) => ({
      ...prev,
      specialIncidents:
        typeof updater === 'function'
          ? updater(prev.specialIncidents)
          : { ...prev.specialIncidents, ...updater },
    }));

  const handleApplyAldreteScore = () => {
    updatePacu({ modifiedAldreteScore: String(aldreteTotal) });
    onNotify(`已填入 Modified Aldrete 评分: ${aldreteTotal} 分`);
  };

  return (
    <div
      className={`grid grid-cols-1 gap-5 items-start ${
        drawerOpen && !printAll
          ? 'xl:grid-cols-[minmax(820px,2fr)_minmax(360px,1fr)]'
          : 'xl:grid-cols-1'
      }`}
    >
      {/* 续页表单主体（图 B.1 样式 续） */}
      <div className="w-full overflow-x-auto">
        <div className="record-sheet bg-white text-black mx-auto min-w-[820px] max-w-[980px] p-4 sm:p-6">
          <div className="print-frame">
          {/* 医院抬头与页码 */}
          <div className="relative flex items-center justify-center mb-2">
            <div className="text-center">
              <input
                type="text"
                value={data.meta.hospitalName}
                onChange={(e) => updateMeta('hospitalName', e.target.value)}
                className="text-xl sm:text-2xl font-bold tracking-[0.25em] text-center bg-transparent border-b border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none w-64"
              />
              <div className="text-base sm:text-lg font-bold tracking-[0.35em] mt-0.5">麻醉记录</div>
            </div>
            <div className="absolute right-0 bottom-0 text-xs text-slate-700 flex items-center gap-1">
              <span>
                页码: 第 {pageNumber} 页/共 {totalCombinedPages} 页
              </span>
            </div>
          </div>

          {/* 科别 / 病区 / 床号 / 病历号 */}
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs sm:text-[13px] mb-1.5 px-0.5">
            <div className="flex items-center gap-1">
              <span className="font-medium">科别:</span>
              <input
                type="text"
              value={data.meta.department}
              onChange={(e) => updateMeta('department', e.target.value)}
              autoComplete="off"
              className="w-28 border-b border-slate-600 bg-transparent focus:border-teal-600 focus:outline-none px-1 text-center"
              />
            </div>
            <div className="flex items-center gap-1">
              <span className="font-medium">病区:</span>
              <input
                type="text"
              value={data.meta.ward}
              onChange={(e) => updateMeta('ward', e.target.value)}
              autoComplete="off"
              className="w-28 border-b border-slate-600 bg-transparent focus:border-teal-600 focus:outline-none px-1 text-center"
              />
            </div>
            <div className="flex items-center gap-1">
              <span className="font-medium">床号:</span>
              <input
                type="text"
              value={data.meta.bedNo}
              onChange={(e) => updateMeta('bedNo', e.target.value)}
              autoComplete="off"
              className="w-16 border-b border-slate-600 bg-transparent focus:border-teal-600 focus:outline-none px-1 text-center"
              />
            </div>
            <div className="flex items-center gap-1">
              <span className="font-medium">病历号:</span>
              <input
                type="text"
              value={data.meta.medicalRecordNo}
              onChange={(e) => updateMeta('medicalRecordNo', e.target.value)}
              autoComplete="off"
              className="w-32 border-b border-slate-600 bg-transparent focus:border-teal-600 focus:outline-none px-1 text-center"
              />
            </div>
          </div>

          {/* 主体三栏框 + 底部特殊情况/说明框 */}
          <div className="print-flat-sides border-[1.5px] border-slate-900 text-xs leading-relaxed">
            <div className="grid grid-cols-12">
              {/* 左栏（4列）：全身麻醉 + 椎管内麻醉 */}
              <div className="col-span-4 border-r border-slate-900 p-2.5 space-y-3">
                {/* 全身麻醉 */}
                <section className="space-y-1.5">
                  <label className="flex items-center gap-1.5 font-bold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={data.generalAnesthesia.enabled}
                      onChange={(e) => updateGA({ enabled: e.target.checked })}
                      className="accent-slate-900 w-3.5 h-3.5"
                    />
                    <span>全身麻醉</span>
                  </label>

                  <div className="pl-2 space-y-1">
                    <div className="font-medium text-slate-800">诱导方法:</div>
                    <div className="flex flex-wrap gap-x-2.5 gap-y-1 pl-1">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={data.generalAnesthesia.induction.rapid}
                          onChange={(e) =>
                            updateGA((ga) => ({
                              ...ga,
                              induction: { ...ga.induction, rapid: e.target.checked },
                            }))
                          }
                          className="accent-slate-900"
                        />
                        <span>快诱导</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={data.generalAnesthesia.induction.slow}
                          onChange={(e) =>
                            updateGA((ga) => ({
                              ...ga,
                              induction: { ...ga.induction, slow: e.target.checked },
                            }))
                          }
                          className="accent-slate-900"
                        />
                        <span>慢诱导</span>
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={data.generalAnesthesia.induction.awakeIntubation}
                          onChange={(e) =>
                            updateGA((ga) => ({
                              ...ga,
                              induction: { ...ga.induction, awakeIntubation: e.target.checked },
                            }))
                          }
                          className="accent-slate-900"
                        />
                        <span>清醒气管插管</span>
                      </label>
                    </div>
                  </div>

                  {/* 气管插管 */}
                  <div className="pl-2 space-y-1 pt-0.5">
                    <label className="flex items-center gap-1 font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.generalAnesthesia.intubation.enabled}
                        onChange={(e) =>
                          updateGA((ga) => ({
                            ...ga,
                            intubation: { ...ga.intubation, enabled: e.target.checked },
                          }))
                        }
                        className="accent-slate-900"
                      />
                      <span>气管插管:</span>
                    </label>

                    <div className="pl-2 space-y-1">
                      <label className="flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={data.generalAnesthesia.intubation.tracheal}
                          onChange={(e) =>
                            updateGA((ga) => ({
                              ...ga,
                              intubation: { ...ga.intubation, tracheal: e.target.checked },
                            }))
                          }
                          className="accent-slate-900"
                        />
                        <span>气管内</span>
                      </label>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={data.generalAnesthesia.intubation.bronchial}
                            onChange={(e) =>
                              updateGA((ga) => ({
                                ...ga,
                                intubation: { ...ga.intubation, bronchial: e.target.checked },
                              }))
                            }
                            className="accent-slate-900"
                          />
                          <span>支气管内</span>
                        </label>
                        {['左', '右'].map((side) => (
                          <label
                            key={side}
                            className="inline-flex items-center gap-0.5 cursor-pointer text-[11px]"
                          >
                            <input
                              type="radio"
                              name="bronchialSide"
                              checked={data.generalAnesthesia.intubation.bronchialSide === side}
                              onChange={() =>
                                updateGA((ga) => ({
                                  ...ga,
                                  intubation: { ...ga.intubation, bronchialSide: side },
                                }))
                              }
                              className="accent-slate-900"
                            />
                            <span>{side}</span>
                          </label>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px]">
                        {['经口', '经鼻', '经气管造口'].map((route) => (
                          <label key={route} className="inline-flex items-center gap-0.5 cursor-pointer">
                            <input
                              type="radio"
                              name="intubationRoute"
                              checked={data.generalAnesthesia.intubation.route === route}
                              onChange={() =>
                                updateGA((ga) => ({
                                  ...ga,
                                  intubation: { ...ga.intubation, route },
                                }))
                              }
                              className="accent-slate-900"
                            />
                            <span>{route}</span>
                          </label>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="inline-flex items-center">
                          型号:
                          <input
                            type="text"
                            value={data.generalAnesthesia.intubation.tubeSize}
                            onChange={(e) =>
                              updateGA((ga) => ({
                                ...ga,
                                intubation: { ...ga.intubation, tubeSize: e.target.value },
                              }))
                            }
                            className="w-10 border-b border-slate-700 mx-1 text-center bg-transparent focus:outline-none focus:border-teal-600"
                          />
                        </span>
                        <span className="inline-flex items-center">
                          深度:
                          <input
                            type="text"
                            value={data.generalAnesthesia.intubation.depthCm}
                            onChange={(e) =>
                              updateGA((ga) => ({
                                ...ga,
                                intubation: { ...ga.intubation, depthCm: e.target.value },
                              }))
                            }
                            className="w-10 border-b border-slate-700 mx-1 text-center bg-transparent focus:outline-none focus:border-teal-600"
                          />
                          cm
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px]">
                        <span>套囊:</span>
                        {['有', '无'].map((c) => (
                          <label key={c} className="inline-flex items-center gap-0.5 cursor-pointer">
                            <input
                              type="radio"
                              name="cuffStatus"
                              checked={data.generalAnesthesia.intubation.cuff === c}
                              onChange={() =>
                                updateGA((ga) => ({
                                  ...ga,
                                  intubation: { ...ga.intubation, cuff: c },
                                }))
                              }
                              className="accent-slate-900"
                            />
                            <span>{c}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* 喉罩 */}
                  <div className="pl-2 flex items-center gap-1.5 pt-0.5">
                    <label className="inline-flex items-center gap-1 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.generalAnesthesia.lma.enabled}
                        onChange={(e) =>
                          updateGA((ga) => ({
                            ...ga,
                            lma: { ...ga.lma, enabled: e.target.checked },
                          }))
                        }
                        className="accent-slate-900"
                      />
                      <span>喉罩</span>
                    </label>
                    <span className="inline-flex items-center flex-1">
                      型号:
                      <input
                        type="text"
                        value={data.generalAnesthesia.lma.size}
                        onChange={(e) =>
                          updateGA((ga) => ({
                            ...ga,
                            lma: { ...ga.lma, size: e.target.value },
                          }))
                        }
                        className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                      />
                    </span>
                  </div>

                  {/* 维持方法与麻醉监护 */}
                  <div className="pl-2 flex items-center pt-0.5">
                    <span className="shrink-0 font-medium">维持方法:</span>
                    <input
                      type="text"
                      value={data.generalAnesthesia.maintenance}
                      onChange={(e) => updateGA({ maintenance: e.target.value })}
                      className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                    />
                  </div>

                  <div className="pl-2 pt-0.5">
                    <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.generalAnesthesia.mac}
                        onChange={(e) => updateGA({ mac: e.target.checked })}
                        className="accent-slate-900"
                      />
                      <span>麻醉监护</span>
                    </label>
                  </div>
                </section>

                <hr className="border-slate-300" />

                {/* 椎管内麻醉 */}
                <section className="space-y-1.5">
                  <label className="flex items-center gap-1.5 font-bold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={data.neuraxialAnesthesia.enabled}
                      onChange={(e) => updateNA({ enabled: e.target.checked })}
                      className="accent-slate-900 w-3.5 h-3.5"
                    />
                    <span>椎管内麻醉</span>
                  </label>

                  <div className="pl-2 grid grid-cols-2 gap-1 text-[11px]">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.neuraxialAnesthesia.subarachnoid}
                        onChange={(e) => updateNA({ subarachnoid: e.target.checked })}
                        className="accent-slate-900"
                      />
                      <span>腰麻</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.neuraxialAnesthesia.epidural}
                        onChange={(e) => updateNA({ epidural: e.target.checked })}
                        className="accent-slate-900"
                      />
                      <span>硬膜外麻醉</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.neuraxialAnesthesia.cse}
                        onChange={(e) => updateNA({ cse: e.target.checked })}
                        className="accent-slate-900"
                      />
                      <span>腰硬联合麻醉</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.neuraxialAnesthesia.caudal}
                        onChange={(e) => updateNA({ caudal: e.target.checked })}
                        className="accent-slate-900"
                      />
                      <span>骶麻</span>
                    </label>
                  </div>

                  <div className="pl-2 space-y-1.5 pt-0.5">
                    <div className="flex items-center">
                      <span className="shrink-0">穿刺点:</span>
                      <input
                        type="text"
                        value={data.neuraxialAnesthesia.punctureSite}
                        onChange={(e) => updateNA({ punctureSite: e.target.value })}
                        className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span>置管:</span>
                      {['是', '否'].map((yn) => (
                        <label key={yn} className="inline-flex items-center gap-0.5 cursor-pointer">
                          <input
                            type="radio"
                            name="naCatheter"
                            checked={data.neuraxialAnesthesia.catheter === yn}
                            onChange={() => updateNA({ catheter: yn })}
                            className="accent-slate-900"
                          />
                          <span>{yn}</span>
                        </label>
                      ))}
                      <span className="inline-flex items-center ml-1">
                        深度:
                        <input
                          type="text"
                          value={data.neuraxialAnesthesia.depthCm}
                          onChange={(e) => updateNA({ depthCm: e.target.value })}
                          className="w-11 border-b border-slate-700 ml-1 text-center bg-transparent focus:outline-none focus:border-teal-600"
                        />
                      </span>
                    </div>

                    <div className="flex items-center">
                      <span className="shrink-0">麻醉平面:</span>
                      <input
                        type="text"
                        value={data.neuraxialAnesthesia.blockLevel}
                        onChange={(e) => updateNA({ blockLevel: e.target.value })}
                        className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    <div className="flex items-center">
                      <span className="shrink-0">药品:</span>
                      <input
                        type="text"
                        value={data.neuraxialAnesthesia.drugs}
                        onChange={(e) => updateNA({ drugs: e.target.value })}
                        className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                      />
                    </div>
                  </div>
                </section>
              </div>

              {/* 中栏（4列）：区域阻滞 + 有创操作 + 备注 */}
              <div className="col-span-4 border-r border-slate-900 p-2.5 flex flex-col justify-between space-y-3">
                <div className="space-y-3">
                  {/* 区域阻滞 */}
                  <section className="space-y-1.5">
                    <label className="flex items-center gap-1.5 font-bold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.regionalBlock.enabled}
                        onChange={(e) => updateRB({ enabled: e.target.checked })}
                        className="accent-slate-900 w-3.5 h-3.5"
                      />
                      <span>区域阻滞</span>
                    </label>

                    <div className="pl-2 space-y-1.5">
                      <div className="flex items-center">
                        <span className="shrink-0">部位:</span>
                        <input
                          type="text"
                          value={data.regionalBlock.site}
                          onChange={(e) => updateRB({ site: e.target.value })}
                          className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                        />
                      </div>

                      <div className="flex items-center">
                        <span className="shrink-0">阻滞范围:</span>
                        <input
                          type="text"
                          value={data.regionalBlock.blockRange}
                          onChange={(e) => updateRB({ blockRange: e.target.value })}
                          className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span>置管:</span>
                        {['是', '否'].map((yn) => (
                          <label key={yn} className="inline-flex items-center gap-0.5 cursor-pointer">
                            <input
                              type="radio"
                              name="rbCatheter"
                              checked={data.regionalBlock.catheter === yn}
                              onChange={() => updateRB({ catheter: yn })}
                              className="accent-slate-900"
                            />
                            <span>{yn}</span>
                          </label>
                        ))}
                        <span className="inline-flex items-center ml-1">
                          深度:
                          <input
                            type="text"
                            value={data.regionalBlock.depthCm}
                            onChange={(e) => updateRB({ depthCm: e.target.value })}
                            className="w-11 border-b border-slate-700 ml-1 text-center bg-transparent focus:outline-none focus:border-teal-600"
                          />
                        </span>
                      </div>

                      <div className="flex items-center">
                        <span className="shrink-0">药品:</span>
                        <input
                          type="text"
                          value={data.regionalBlock.drugs}
                          onChange={(e) => updateRB({ drugs: e.target.value })}
                          className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>
                  </section>

                  <hr className="border-slate-300" />

                  {/* 有创操作 */}
                  <section className="space-y-1.5">
                    <label className="flex items-center gap-1.5 font-bold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.invasiveProcedures.enabled}
                        onChange={(e) => updateIP({ enabled: e.target.checked })}
                        className="accent-slate-900 w-3.5 h-3.5"
                      />
                      <span>有创操作</span>
                    </label>

                    <div className="pl-2 space-y-1.5">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={data.invasiveProcedures.arterialLine}
                          onChange={(e) => updateIP({ arterialLine: e.target.checked })}
                          className="accent-slate-900"
                        />
                        <span>动脉穿刺置管</span>
                      </label>

                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={data.invasiveProcedures.centralVenous}
                          onChange={(e) => updateIP({ centralVenous: e.target.checked })}
                          className="accent-slate-900"
                        />
                        <span>深静脉穿刺置管</span>
                      </label>

                      <div className="flex items-center">
                        <span className="shrink-0">其他:</span>
                        <input
                          type="text"
                          value={data.invasiveProcedures.other}
                          onChange={(e) => updateIP({ other: e.target.value })}
                          className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>
                  </section>
                </div>

                {/* 中栏备注 */}
                <div className="pt-3 border-t border-slate-200">
                  <div className="font-medium text-slate-800 mb-1">备注:</div>
                  <textarea
                    rows={4}
                    value={data.middleNotes}
                    onChange={(e) =>
                      onChange((prev) => ({ ...prev, middleNotes: e.target.value }))
                    }
                    placeholder="填写气道管理、穿刺或阻滞补充说明..."
                    className="w-full border border-slate-300 rounded p-1.5 text-xs bg-transparent focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              {/* 右栏（4列）：离室（PACU / 复苏与转归评估） */}
              <div className="col-span-4 p-2.5 space-y-2.5">
                <div className="text-center font-bold text-slate-900 tracking-[0.35em] border-b border-slate-300 pb-1">
                  离 室
                </div>

                {/* 拔管地点与时间 */}
                <div className="space-y-1 text-[11px]">
                  <div className="font-medium text-slate-800">拔管地点:</div>
                  <div className="pl-2 space-y-1">
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="extPlace"
                        checked={data.dischargePacu.extubationPlace === '手术室'}
                        onChange={() => updatePacu({ extubationPlace: '手术室' })}
                        className="accent-slate-900"
                      />
                      <span>手术室</span>
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="extPlace"
                        checked={data.dischargePacu.extubationPlace === '带气管插管回病房或ICU'}
                        onChange={() => updatePacu({ extubationPlace: '带气管插管回病房或ICU' })}
                        className="accent-slate-900"
                      />
                      <span>带气管插管回病房或ICU</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-1">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="radio"
                          name="extPlace"
                          checked={data.dischargePacu.extubationPlace === '麻醉后恢复室'}
                          onChange={() => updatePacu({ extubationPlace: '麻醉后恢复室' })}
                          className="accent-slate-900"
                        />
                        <span>麻醉后恢复室</span>
                      </label>
                      <span className="inline-flex items-center">
                        ，拔管时间:
                        <input
                          type="time"
                          value={data.dischargePacu.extubationTime}
                          onChange={(e) => updatePacu({ extubationTime: e.target.value })}
                          className="border-b border-slate-700 ml-1 bg-transparent text-[11px] focus:outline-none focus:border-teal-600"
                        />
                      </span>
                    </div>
                  </div>
                </div>

                {/* 拔管前核查 */}
                <div className="space-y-1 text-[11px] pt-1 border-t border-slate-200">
                  <div className="font-medium text-slate-800">拔管前是否完成下列工作:</div>
                  <div className="pl-1.5 space-y-1">
                    <label className="flex items-start gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.dischargePacu.preExtubationChecks.lungInflation3x}
                        onChange={(e) =>
                          updatePacu((d) => ({
                            ...d,
                            preExtubationChecks: {
                              ...d.preExtubationChecks,
                              lungInflation3x: e.target.checked,
                            },
                          }))
                        }
                        className="accent-slate-900 mt-0.5 shrink-0"
                      />
                      <span>膨肺三次（如能明视，应确认各个肺叶充分膨胀）</span>
                    </label>
                    <label className="flex items-start gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.dischargePacu.preExtubationChecks.suctionCompleted}
                        onChange={(e) =>
                          updatePacu((d) => ({
                            ...d,
                            preExtubationChecks: {
                              ...d.preExtubationChecks,
                              suctionCompleted: e.target.checked,
                            },
                          }))
                        }
                        className="accent-slate-900 mt-0.5 shrink-0"
                      />
                      <span>充分吸痰（口腔和气管内）或血性分泌物</span>
                    </label>
                    <label className="flex items-start gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.dischargePacu.preExtubationChecks.ngTubeAspirated}
                        onChange={(e) =>
                          updatePacu((d) => ({
                            ...d,
                            preExtubationChecks: {
                              ...d.preExtubationChecks,
                              ngTubeAspirated: e.target.checked,
                            },
                          }))
                        }
                        className="accent-slate-900 mt-0.5 shrink-0"
                      />
                      <span>有胃管者吸空胃管</span>
                    </label>
                  </div>
                </div>

                {/* 肌力、反射、意识、PCA、阻滞平面 */}
                <div className="space-y-1.5 text-[11px] pt-1 border-t border-slate-200">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">肌力恢复:</span>
                    {['好', '差'].map((v) => (
                      <label key={v} className="inline-flex items-center gap-0.5 cursor-pointer">
                        <input
                          type="radio"
                          name="muscleStrength"
                          checked={data.dischargePacu.muscleStrength === v}
                          onChange={() => updatePacu({ muscleStrength: v })}
                          className="accent-slate-900"
                        />
                        <span>{v}</span>
                      </label>
                    ))}
                    <span className="font-medium ml-1">咳嗽吞咽反射:</span>
                    {['有', '无'].map((v) => (
                      <label key={v} className="inline-flex items-center gap-0.5 cursor-pointer">
                        <input
                          type="radio"
                          name="coughSwallow"
                          checked={data.dischargePacu.coughSwallowReflex === v}
                          onChange={() => updatePacu({ coughSwallowReflex: v })}
                          className="accent-slate-900"
                        />
                        <span>{v}</span>
                      </label>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">意识:</span>
                    {['清醒', '嗜睡', '麻醉状态', '谵妄', '昏迷'].map((c) => (
                      <label key={c} className="inline-flex items-center gap-0.5 cursor-pointer">
                        <input
                          type="radio"
                          name="consciousness"
                          checked={data.dischargePacu.consciousness === c}
                          onChange={() => updatePacu({ consciousness: c })}
                          className="accent-slate-900"
                        />
                        <span>{c}</span>
                      </label>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-medium">患者自控镇痛:</span>
                    {['有', '无'].map((v) => (
                      <label key={v} className="inline-flex items-center gap-0.5 cursor-pointer">
                        <input
                          type="radio"
                          name="pcaStatus"
                          checked={data.dischargePacu.pca === v}
                          onChange={() => updatePacu({ pca: v })}
                          className="accent-slate-900"
                        />
                        <span>{v}</span>
                      </label>
                    ))}
                  </div>

                  <div className="flex items-center">
                    <span className="shrink-0">麻醉平面/阻滞范围:</span>
                    <input
                      type="text"
                      value={data.dischargePacu.blockLevelOrRange}
                      onChange={(e) => updatePacu({ blockLevelOrRange: e.target.value })}
                      className="w-full border-b border-slate-700 ml-1 px-1 bg-transparent focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>

                {/* 患者去向 */}
                <div className="space-y-1 text-[11px] pt-1 border-t border-slate-200">
                  <div className="font-medium text-slate-800">患者去向:</div>
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 pl-1">
                    {[
                      '麻醉后恢复室/AICU',
                      'ICU',
                      '直接回病房',
                      '门/急诊观察室',
                      '离院',
                    ].map((dest) => (
                      <label key={dest} className="inline-flex items-center gap-0.5 cursor-pointer">
                        <input
                          type="radio"
                          name="destination"
                          checked={data.dischargePacu.destination === dest}
                          onChange={() => updatePacu({ destination: dest })}
                          className="accent-slate-900"
                        />
                        <span>{dest}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Modified Aldrete 评分与离室备注 */}
                <div className="space-y-1.5 text-[11px] pt-1 border-t border-slate-200">
                  <div className="flex items-center">
                    <span className="shrink-0 font-medium">
                      麻醉后恢复评分 (Modified Aldrete score):
                    </span>
                    <input
                      type="text"
                      value={data.dischargePacu.modifiedAldreteScore}
                      onChange={(e) => updatePacu({ modifiedAldreteScore: e.target.value })}
                      placeholder="0~10"
                      className="w-12 border-b border-slate-700 ml-1 text-center font-bold bg-transparent focus:outline-none focus:border-teal-600"
                    />
                  </div>

                  <div>
                    <div className="font-medium text-slate-800 mb-0.5">备注:</div>
                    <textarea
                      rows={3}
                      value={data.dischargePacu.pacuNotes}
                      onChange={(e) => updatePacu({ pacuNotes: e.target.value })}
                      placeholder="填写复苏及转归补充说明..."
                      className="w-full border border-slate-300 rounded p-1.5 text-xs bg-transparent focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 底部特殊情况与注 1 / 注 2 */}
            <div className="border-t border-slate-900 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                  <input
                    type="radio"
                    name="specialFlag"
                    checked={!data.specialIncidents.hasSpecial}
                    onChange={() => updateSpecial({ hasSpecial: false })}
                    className="accent-slate-900"
                  />
                  <span>无特殊情况</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                  <input
                    type="radio"
                    name="specialFlag"
                    checked={data.specialIncidents.hasSpecial}
                    onChange={() => updateSpecial({ hasSpecial: true })}
                    className="accent-slate-900"
                  />
                  <span>有特殊情况（具体请说明）</span>
                </label>
              </div>

              <textarea
                rows={3}
                value={data.specialIncidents.description}
                onChange={(e) => updateSpecial({ description: e.target.value })}
                placeholder="如有并发症、特殊事件、突发情况及处理，或抢救人员姓名/职称与抢救经过，请在此详细说明..."
                className="w-full border border-slate-300 rounded p-2 text-xs bg-transparent focus:outline-none focus:border-teal-600"
              />

              <div className="text-[11px] text-slate-700 space-y-1 pt-1">
                <div>注 1：包括麻醉期间所有并发症、特殊事件及突发情况及处理。</div>
                <div>注 2：抢救时应记录参加抢救人员的姓名和职称，抢救记录可在抢救后 6h 内补齐。</div>
              </div>
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* 右侧辅助面板：Modified Aldrete 评分器 + 抢救 6h 提示 */}
      {drawerOpen && !printAll && (
        <aside className="no-print space-y-4 xl:mt-72">
          <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-1.5">
                <Calculator className="w-4 h-4 text-teal-600" />
                <h2 className="text-sm font-bold text-slate-800">Modified Aldrete 评分计算器</h2>
              </div>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                当前得分: {aldreteTotal} / 10
              </span>
            </div>

            <div className="space-y-2.5 text-xs max-h-[380px] overflow-y-auto pr-1">
              {Object.entries(ALDRETE_CRITERIA).map(([key, group]) => {
                const currentScore = data.dischargePacu.aldreteBreakdown?.[key] ?? 2;
                return (
                  <div key={key} className="bg-slate-50 border border-slate-200/80 rounded-lg p-2">
                    <div className="font-semibold text-slate-800 mb-1">{group.label}</div>
                    <div className="space-y-1">
                      {group.options.map((opt) => (
                        <label
                          key={opt.score}
                          className="flex items-start gap-1.5 cursor-pointer text-[11px]"
                        >
                          <input
                            type="radio"
                            name={`aldrete-${key}`}
                            checked={currentScore === opt.score}
                            onChange={() =>
                              updatePacu((d) => ({
                                ...d,
                                aldreteBreakdown: {
                                  ...d.aldreteBreakdown,
                                  [key]: opt.score,
                                },
                              }))
                            }
                            className="accent-teal-600 mt-0.5"
                          />
                          <span className="text-slate-700">{opt.text}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500">
                {aldreteTotal >= 9
                  ? '≥ 9 分：通常达到离室评估参考标准'
                  : '< 9 分：建议继续严密观察评估'}
              </span>
              <button
                type="button"
                onClick={handleApplyAldreteScore}
                className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                填入表单 ({aldreteTotal}分)
              </button>
            </div>

            {/* 抢救记录 6h 补齐辅助 */}
            <div className="border-t border-slate-100 pt-3 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>抢救记录 6h 补齐时限提醒（注 2）</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[11px] text-slate-600">抢救发生时间</span>
                  <input
                    type="datetime-local"
                    value={data.specialIncidents.rescueEventTime}
                    onChange={(e) => updateSpecial({ rescueEventTime: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-[11px]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-600">抢救人员及职称</span>
                  <input
                    type="text"
                    value={data.specialIncidents.rescueStaff}
                    onChange={(e) => updateSpecial({ rescueStaff: e.target.value })}
                    placeholder="如：王某(副主任医师)、李某(主管护师)"
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-[11px]"
                  />
                </label>
              </div>
              <div
                className={`text-[11px] px-2.5 py-1.5 rounded-md flex items-center gap-1.5 ${
                  rescueWindowInfo.urgent
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-slate-50 text-slate-600 border border-slate-200'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{rescueWindowInfo.text}</span>
              </div>
            </div>
          </section>
        </aside>
      )}
    </div>
  );
}