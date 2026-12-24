// frontend/src/data/anesthesiaDrugs.ts

export interface DrugPreset {
  id: string;
  name: string;               // 药品/液体/血制品标准名称
  pinyin: string;             // 拼音首字母（小写）
  alias?: string[];           // 别名/英文缩写/商品名
  category:
    | '镇静催眠'
    | '镇痛'
    | '肌松'
    | '血管活性'
    | '局麻药'
    | '晶体与胶体液'
    | '血液与血浆'
    | '拮抗及其他';
  defaultConcentration: string; // 默认浓度或血型提示
  defaultType: 'continuous' | 'bolus' | 'inhalation'; // 默认给药方式（吸入麻醉单独标注，仍按时间段描记）
  defaultDose: string;        // 默认剂量、用量/单位或输注速度
  defaultRoute: string;       // 默认途径
  commonDoses?: string[];     // 常用剂量候选（含单位），用于剂量框下方的快捷按钮
  concentrationOptions?: string[]; // 常用浓度候选，用于浓度框下方的快捷按钮
  isCustom?: boolean;         // 是否为用户自定义药物
}

export const DRUG_CATEGORIES: DrugPreset['category'][] = [
  '镇静催眠',
  '镇痛',
  '肌松',
  '血管活性',
  '局麻药',
  '晶体与胶体液',
  '血液与血浆',
  '拮抗及其他',
];

export const BLOOD_TYPE_OPTIONS = [
  '',
  'O型',
  'A型',
  'B型',
  'AB型',
  'Rh(D)阳性',
  'Rh(D)阴性',
] as const;

const CUSTOM_DRUGS_STORAGE_KEY = 'anesthesia_custom_drugs_v1';
const DELETED_DRUGS_STORAGE_KEY = 'anesthesia_deleted_drugs_v1';
const RECENT_DRUGS_STORAGE_KEY = 'anesthesia_recent_drugs_v1';
const MAX_RECENT_DRUGS = 12;

export type DrugLibraryScope = 'medication' | 'infusion' | 'transfusion' | 'plasma';

export type DrugGroup = 'drug' | 'fluid' | 'blood';

export function drugGroup(drug: DrugPreset): DrugGroup {
  if (drug.category === '晶体与胶体液') return 'fluid';
  if (drug.category === '血液与血浆') return 'blood';
  return 'drug';
}

export function isPlasmaItem(drug: DrugPreset): boolean {
  if (drug.category !== '血液与血浆') return false;
  const blob = `${drug.name} ${(drug.alias || []).join(' ')}`.toLowerCase();
  return blob.includes('血浆') || blob.includes('ffp') || /(^|[^a-z])fp([^a-z]|$)/.test(blob);
}

export function drugGroupLabel(drug: DrugPreset): string {
  const group = drugGroup(drug);
  if (group === 'fluid') return '液体';
  if (group === 'blood') return isPlasmaItem(drug) ? '血浆' : '血制品';
  return '药品';
}

function normalizeSearchText(value: string): string {
  return value.trim().toLowerCase().replace(/[\s._\-/·,，()（）]/g, '');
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

function drugMatchScore(drug: DrugPreset, query: string): number {
  const name = normalizeSearchText(drug.name);
  const pinyin = normalizeSearchText(drug.pinyin);
  const aliases = (drug.alias || []).map((alias) => normalizeSearchText(alias)).filter(Boolean);

  if (pinyin === query) return 0;
  if (name === query) return 1;
  if (aliases.some((alias) => alias === query)) return 2;
  if (pinyin.startsWith(query)) return 3;
  if (name.startsWith(query)) return 4;
  if (aliases.some((alias) => alias.startsWith(query))) return 5;
  if (pinyin.includes(query)) return 6;
  if (name.includes(query)) return 7;
  if (aliases.some((alias) => alias.includes(query))) return 8;
  if (query.length >= 2 && /^[a-z0-9]+$/.test(query) && isSubsequence(query, pinyin)) return 9;
  if (query.length >= 2 && isSubsequence(query, name)) return 11;
  return Number.POSITIVE_INFINITY;
}

function scopeRank(drug: DrugPreset, scope: DrugLibraryScope): number {
  const group = drugGroup(drug);
  const plasma = isPlasmaItem(drug);
  if (scope === 'medication') {
    if (group === 'drug') return 0;
    if (group === 'fluid') return 1;
    return 2;
  }
  if (scope === 'infusion') {
    if (group === 'fluid') return 0;
    if (group === 'drug') return 1;
    return 2;
  }
  if (scope === 'transfusion') {
    if (group === 'blood' && !plasma) return 0;
    if (group === 'fluid') return 1;
    if (plasma) return 2;
    return 3;
  }
  if (plasma) return 0;
  if (group === 'blood') return 1;
  if (group === 'fluid') return 2;
  return 3;
}

export function loadRecentDrugNames(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_DRUGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => String(item || '').trim()).filter(Boolean).slice(0, MAX_RECENT_DRUGS);
  } catch {
    return [];
  }
}

export function rememberDrugName(name: string): string[] {
  const clean = name.trim();
  const current = loadRecentDrugNames();
  if (!clean || typeof window === 'undefined') return current;
  const next = [clean, ...current.filter((item) => item !== clean)].slice(0, MAX_RECENT_DRUGS);
  try {
    window.localStorage.setItem(RECENT_DRUGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 忽略存储配额异常
  }
  return next;
}

export interface SearchDrugsOptions {
  recentNames?: string[];
  scope?: DrugLibraryScope;
  limit?: number;
}

// 常用剂量候选：id → 剂量文本数组（含单位，点击后直接写入表单 doseText）
const COMMON_DOSES_BY_ID: Record<string, string[]> = {
  // 镇静催眠
  'd-01': ['25', '80', '120', '150'],
  'd-02': ['10mg', '16mg', '20mg'],
  'd-03': ['1mg', '2mg', '3mg'],
  'd-04': ['0.3', '0.4', '0.6'],
  'd-05': ['5mg', '10mg', '20mg'],
  'd-06': ['20mg', '25mg', '40mg'],
  'd-07': ['1%', '2%', '3%'],
  // 镇痛
  'd-08': ['25μg', '50μg'],
  'd-09': ['10', '15', '20'],
  'd-10': ['0.05mg', '0.1mg', '0.2mg'],
  'd-11': ['2.5mg', '5mg', '10mg'],
  'd-12': ['5mg', '10mg'],
  'd-13': ['5mg', '10mg'],
  'd-14': ['50mg', '100mg'],
  'd-15': ['40mg'],
  'd-16': ['10mg', '15mg', '25mg'],
  // 肌松
  'd-17': ['50mg', '100mg'],
  'd-18': ['10mg', '20mg'],
  'd-19': ['4mg', '6mg', '8mg'],
  'd-20': ['50mg', '100mg'],
  // 血管活性
  'd-21': ['2', '4', '8'],
  'd-22': ['20μg', '40μg', '80μg'],
  'd-23': ['3mg', '6mg', '12mg'],
  'd-24': ['0.25mg', '0.5mg', '1mg'],
  'd-25': ['5μg', '10μg', '20μg'],
  'd-26': ['0.5mg', '1mg'],
  'd-27': ['12.5mg', '25mg'],
  'd-28': ['10mg', '20mg', '50mg'],
  'd-29': ['3', '5', '10'],
  // 局麻药
  'd-30': ['40mg', '60mg', '100mg'],
  'd-31': ['10ml', '20ml'],
  // 晶体与胶体液
  'f-01': ['500ml', '1000ml', '2000ml'],
  'f-02': ['500ml', '1000ml'],
  'f-03': ['500ml', '1000ml'],
  'f-04': ['250ml', '500ml', '1000ml'],
  'f-05': ['250ml', '500ml'],
  'f-06': ['250ml', '500ml', '1000ml'],
  'f-07': ['250ml', '500ml', '1000ml'],
  'f-08': ['50ml', '100ml'],
  'f-09': ['500ml', '1000ml', '2000ml'],
  // 血液与血浆
  'b-01': ['1U', '2U', '4U'],
  'b-02': ['200ml', '400ml'],
  'b-03': ['5U', '10U'],
  'b-04': ['1治疗量'],
  'b-05': ['200ml', '300ml', '500ml'],
  'b-06': ['200ml', '400ml'],
  'b-07': ['1U', '2U'],
  // 拮抗及其他
  'd-32': ['0.5mg', '1mg', '2mg'],
  'd-33': ['100mg', '200mg'],
  'd-34': ['0.2mg', '0.3mg', '0.5mg'],
  'd-35': ['0.2mg', '0.4mg'],
  'd-36': ['5mg', '10mg'],
  'd-37': ['5mg'],
  'd-38': ['4mg', '8mg'],
};

// 常用浓度候选：id → 浓度文本数组（点击后直接写入表单 concentration）
// 按体重连续输注药需给出常用配制浓度，供计算卡换算泵速；血管活性药浓度由配置卡自动算出，不在此列。
const COMMON_CONCENTRATIONS_BY_ID: Record<string, string[]> = {
  'd-01': ['10mg/ml', '5mg/ml'], // 丙泊酚（原液 / 稀释）
  'd-04': ['4μg/ml', '8μg/ml'], // 右美托咪定（说明书配至 4μg/ml）
  'd-08': ['5μg/ml', '1μg/ml'], // 舒芬太尼
  'd-09': ['20μg/ml', '40μg/ml', '50μg/ml'], // 瑞芬太尼
  'd-18': ['2mg/ml', '1mg/ml'], // 顺式阿曲库铵
  'd-30': ['20mg/ml', '10mg/ml'], // 利多卡因
};

const BASE_DRUGS: DrugPreset[] = [
  // 镇静催眠药
  { id: 'd-01', name: '丙泊酚', pinyin: 'bbf', alias: ['propofol', '得普利麻', 'dplm'], category: '镇静催眠', defaultConcentration: '10mg/ml', defaultType: 'continuous', defaultDose: '25', defaultRoute: 'i.v.' },
  { id: 'd-02', name: '依托咪酯', pinyin: 'ytmz', alias: ['etomidate', '福尔利', 'fel'], category: '镇静催眠', defaultConcentration: '2mg/ml', defaultType: 'bolus', defaultDose: '16mg', defaultRoute: 'i.v.' },
  { id: 'd-03', name: '咪达唑仑', pinyin: 'mdzl', alias: ['midazolam', '力月西', 'lyx'], category: '镇静催眠', defaultConcentration: '1mg/ml', defaultType: 'bolus', defaultDose: '2mg', defaultRoute: 'i.v.' },
  { id: 'd-04', name: '右美托咪定', pinyin: 'ymtmd', alias: ['dexmedetomidine', 'dex', '艾贝宁', 'abn'], category: '镇静催眠', defaultConcentration: '4μg/ml', defaultType: 'continuous', defaultDose: '0.4', defaultRoute: '静脉泵注' },
  { id: 'd-05', name: '瑞马唑仑', pinyin: 'rmzl', alias: ['remimazolam', '瑞倍宁', 'rbn'], category: '镇静催眠', defaultConcentration: '1mg/ml', defaultType: 'bolus', defaultDose: '10mg', defaultRoute: 'i.v.' },
  { id: 'd-06', name: '环泊酚', pinyin: 'hbf', alias: ['ciprofol', '思舒宁', 'ssn'], category: '镇静催眠', defaultConcentration: '2.5mg/ml', defaultType: 'bolus', defaultDose: '25mg', defaultRoute: 'i.v.' },
  // 七氟烷的「药物浓度」位改录新鲜气体流量（L/min），用于折算液态消耗量；吸入浓度仍写在时段剂量里。
  { id: 'd-07', name: '七氟烷', pinyin: 'qfw', alias: ['sevoflurane', 'sevo'], category: '镇静催眠', defaultConcentration: '', defaultType: 'inhalation', defaultDose: '2%', defaultRoute: '吸入' },

  // 镇痛药
  { id: 'd-08', name: '舒芬太尼', pinyin: 'sftn', alias: ['sufentanil', 'suf'], category: '镇痛', defaultConcentration: '5μg/ml', defaultType: 'bolus', defaultDose: '25μg', defaultRoute: 'i.v.' },
  { id: 'd-09', name: '瑞芬太尼', pinyin: 'rftn', alias: ['remifentanil', 'remi'], category: '镇痛', defaultConcentration: '20μg/ml', defaultType: 'continuous', defaultDose: '15', defaultRoute: '静脉泵注' },
  { id: 'd-10', name: '芬太尼', pinyin: 'ftn', alias: ['fentanyl'], category: '镇痛', defaultConcentration: '50μg/ml', defaultType: 'bolus', defaultDose: '0.1mg', defaultRoute: 'i.v.' },
  { id: 'd-11', name: '羟考酮', pinyin: 'qkt', alias: ['oxycodone'], category: '镇痛', defaultConcentration: '1mg/ml', defaultType: 'bolus', defaultDose: '5mg', defaultRoute: 'i.v.' },
  { id: 'd-12', name: '纳布啡', pinyin: 'nbf', alias: ['nalbuphine'], category: '镇痛', defaultConcentration: '10mg/ml', defaultType: 'bolus', defaultDose: '10mg', defaultRoute: 'i.v.' },
  { id: 'd-13', name: '地佐辛', pinyin: 'dzx', alias: ['dezocine'], category: '镇痛', defaultConcentration: '5mg/ml', defaultType: 'bolus', defaultDose: '5mg', defaultRoute: 'i.v.' },
  { id: 'd-14', name: '氟比洛芬酯', pinyin: 'fblfz', alias: ['flurbiprofen', '凯纷', 'kf'], category: '镇痛', defaultConcentration: '10mg/ml', defaultType: 'bolus', defaultDose: '50mg', defaultRoute: 'i.v.' },
  { id: 'd-15', name: '帕瑞昔布钠', pinyin: 'prxbn', alias: ['parecoxib', '特耐', 'tn'], category: '镇痛', defaultConcentration: '20mg/ml', defaultType: 'bolus', defaultDose: '40mg', defaultRoute: 'i.v.' },
  { id: 'd-16', name: '艾司氯胺酮', pinyin: 'aslat', alias: ['esketamine'], category: '镇痛', defaultConcentration: '5mg/ml', defaultType: 'bolus', defaultDose: '15mg', defaultRoute: 'i.v.' },

  // 肌松药
  { id: 'd-17', name: '罗库溴铵', pinyin: 'lkxa', alias: ['rocuronium', '爱可松', 'aks'], category: '肌松', defaultConcentration: '10mg/ml', defaultType: 'bolus', defaultDose: '50mg', defaultRoute: 'i.v.' },
  { id: 'd-18', name: '顺式阿曲库铵', pinyin: 'ssaqka', alias: ['cisatracurium', '苯磺顺阿曲库铵', 'bhsaqka'], category: '肌松', defaultConcentration: '2mg/ml', defaultType: 'bolus', defaultDose: '10mg', defaultRoute: 'i.v.' },
  { id: 'd-19', name: '维库溴铵', pinyin: 'wkxa', alias: ['vecuronium'], category: '肌松', defaultConcentration: '2mg/ml', defaultType: 'bolus', defaultDose: '6mg', defaultRoute: 'i.v.' },
  { id: 'd-20', name: '琥珀胆碱', pinyin: 'hpdj', alias: ['succinylcholine', '司可林', 'skl'], category: '肌松', defaultConcentration: '50mg/ml', defaultType: 'bolus', defaultDose: '100mg', defaultRoute: 'i.v.' },

  // 血管活性药
  { id: 'd-21', name: '去甲肾上腺素', pinyin: 'qjssxs', alias: ['norepinephrine', 'ne', '去甲'], category: '血管活性', defaultConcentration: '40μg/ml', defaultType: 'continuous', defaultDose: '4', defaultRoute: '静脉泵注' },
  { id: 'd-22', name: '去氧肾上腺素', pinyin: 'qyssxs', alias: ['phenylephrine', 'pe', '新福林', 'xfl'], category: '血管活性', defaultConcentration: '40μg/ml', defaultType: 'bolus', defaultDose: '40μg', defaultRoute: 'i.v.' },
  { id: 'd-23', name: '麻黄碱', pinyin: 'mhj', alias: ['ephedrine'], category: '血管活性', defaultConcentration: '6mg/ml', defaultType: 'bolus', defaultDose: '6mg', defaultRoute: 'i.v.' },
  { id: 'd-24', name: '阿托品', pinyin: 'atp', alias: ['atropine'], category: '血管活性', defaultConcentration: '0.5mg/ml', defaultType: 'bolus', defaultDose: '0.5mg', defaultRoute: 'i.v.' },
  { id: 'd-25', name: '肾上腺素', pinyin: 'ssxs', alias: ['epinephrine', 'adrenaline'], category: '血管活性', defaultConcentration: '10μg/ml', defaultType: 'bolus', defaultDose: '10μg', defaultRoute: 'i.v.' },
  { id: 'd-26', name: '尼卡地平', pinyin: 'nkdp', alias: ['nicardipine'], category: '血管活性', defaultConcentration: '0.2mg/ml', defaultType: 'bolus', defaultDose: '0.5mg', defaultRoute: 'i.v.' },
  { id: 'd-27', name: '乌拉地尔', pinyin: 'wlde', alias: ['urapidil', '压宁定', 'ynd'], category: '血管活性', defaultConcentration: '5mg/ml', defaultType: 'bolus', defaultDose: '12.5mg', defaultRoute: 'i.v.' },
  { id: 'd-28', name: '艾司洛尔', pinyin: 'asle', alias: ['esmolol'], category: '血管活性', defaultConcentration: '10mg/ml', defaultType: 'bolus', defaultDose: '20mg', defaultRoute: 'i.v.' },
  { id: 'd-29', name: '硝酸甘油', pinyin: 'xsgy', alias: ['nitroglycerin', 'ntg'], category: '血管活性', defaultConcentration: '0.1mg/ml', defaultType: 'continuous', defaultDose: '5', defaultRoute: '静脉泵注' },

  // 局麻药
  { id: 'd-30', name: '利多卡因', pinyin: 'ldky', alias: ['lidocaine'], category: '局麻药', defaultConcentration: '20mg/ml', defaultType: 'bolus', defaultDose: '60mg', defaultRoute: 'i.v.' },
  { id: 'd-31', name: '罗哌卡因', pinyin: 'lpky', alias: ['ropivacaine', '耐乐品', 'nlp'], category: '局麻药', defaultConcentration: '0.375%', defaultType: 'bolus', defaultDose: '20ml', defaultRoute: '神经阻滞' },

  // 晶体与胶体液
  { id: 'f-01', name: '乳酸林格液', pinyin: 'llgy', alias: ['rslgy', '林格', '晶体'], category: '晶体与胶体液', defaultConcentration: '等渗晶体', defaultType: 'continuous', defaultDose: '500ml', defaultRoute: '静脉滴注' },
  { id: 'f-02', name: '复方氯化钠注射液', pinyin: 'fflhnzsy', alias: ['fflhn', '林格氏液', 'lgsy'], category: '晶体与胶体液', defaultConcentration: '等渗晶体', defaultType: 'continuous', defaultDose: '500ml', defaultRoute: '静脉滴注' },
  { id: 'f-03', name: '醋酸林格液', pinyin: 'cslgy', alias: ['cs', '晶体'], category: '晶体与胶体液', defaultConcentration: '等渗晶体', defaultType: 'continuous', defaultDose: '500ml', defaultRoute: '静脉滴注' },
  { id: 'f-04', name: '0.9%氯化钠注射液', pinyin: 'lhnzsy', alias: ['ns', '生理盐水', 'slys', '0.9ns'], category: '晶体与胶体液', defaultConcentration: '0.9%', defaultType: 'continuous', defaultDose: '500ml', defaultRoute: '静脉滴注' },
  { id: 'f-05', name: '5%葡萄糖注射液', pinyin: 'pttzsy', alias: ['gs', '糖水', 'ts', '5gs'], category: '晶体与胶体液', defaultConcentration: '5%', defaultType: 'continuous', defaultDose: '250ml', defaultRoute: '静脉滴注' },
  { id: 'f-06', name: '羟乙基淀粉130/0.4氯化钠注射液', pinyin: 'xyjdf', alias: ['hes', '万汶', 'ww', '胶体'], category: '晶体与胶体液', defaultConcentration: '6%', defaultType: 'continuous', defaultDose: '500ml', defaultRoute: '静脉滴注' },
  { id: 'f-07', name: '琥珀酰明胶注射液', pinyin: 'hpxmjzsy', alias: ['hpxmj', '佳乐施', 'jls', '胶体'], category: '晶体与胶体液', defaultConcentration: '4%', defaultType: 'continuous', defaultDose: '500ml', defaultRoute: '静脉滴注' },
  { id: 'f-08', name: '人血白蛋白', pinyin: 'rxbdb', alias: ['bdb', '白蛋白', 'albumin'], category: '晶体与胶体液', defaultConcentration: '20%', defaultType: 'continuous', defaultDose: '50ml', defaultRoute: '静脉滴注' },
  { id: 'f-09', name: '复方乳酸林格液', pinyin: 'fflslgy', alias: ['复方乳酸林格', '乳酸林格液', '复方林格', '林格', '晶体'], category: '晶体与胶体液', defaultConcentration: '等渗晶体', defaultType: 'continuous', defaultDose: '500ml', defaultRoute: '静脉滴注' },

  // 血液与血浆
  { id: 'b-01', name: '悬浮红细胞', pinyin: 'xfhxb', alias: ['红细胞', 'hxb', 'rbc', 'prbc', '去白红细胞'], category: '血液与血浆', defaultConcentration: '红细胞成分', defaultType: 'continuous', defaultDose: '2U', defaultRoute: '静脉输血' },
  { id: 'b-02', name: '新鲜冰冻血浆', pinyin: 'xxbdxj', alias: ['冰冻血浆', 'bdxj', 'ffp', '血浆'], category: '血液与血浆', defaultConcentration: '血浆成分', defaultType: 'continuous', defaultDose: '400ml', defaultRoute: '静脉输血' },
  { id: 'b-03', name: '冷沉淀', pinyin: 'lcd', alias: ['冷沉淀凝血因子', 'cryo', 'cryoprecipitate'], category: '血液与血浆', defaultConcentration: '凝血因子成分', defaultType: 'continuous', defaultDose: '10U', defaultRoute: '静脉输血' },
  { id: 'b-04', name: '单采血小板', pinyin: 'dcxxb', alias: ['血小板', 'xxb', 'plt', '机采血小板'], category: '血液与血浆', defaultConcentration: '血小板成分', defaultType: 'continuous', defaultDose: '1治疗量', defaultRoute: '静脉输血' },
  { id: 'b-05', name: '自体血回输', pinyin: 'ztxhs', alias: ['自体输血', 'ztsx', 'cell saver', '回收血'], category: '血液与血浆', defaultConcentration: '自体血', defaultType: 'continuous', defaultDose: '300ml', defaultRoute: '自体回输' },
  { id: 'b-06', name: '普通冰冻血浆', pinyin: 'ptbdxj', alias: ['fp', '血浆'], category: '血液与血浆', defaultConcentration: '血浆成分', defaultType: 'continuous', defaultDose: '400ml', defaultRoute: '静脉输血' },
  { id: 'b-07', name: '洗涤红细胞', pinyin: 'xdhxb', alias: ['washed rbc', '红细胞'], category: '血液与血浆', defaultConcentration: '红细胞成分', defaultType: 'continuous', defaultDose: '2U', defaultRoute: '静脉输血' },

  // 拮抗及其他
  { id: 'd-32', name: '新斯的明', pinyin: 'xsdm', alias: ['neostigmine'], category: '拮抗及其他', defaultConcentration: '0.5mg/ml', defaultType: 'bolus', defaultDose: '1mg', defaultRoute: 'i.v.' },
  { id: 'd-33', name: '舒更葡糖钠', pinyin: 'sgptn', alias: ['sugammadex', '布瑞亭', 'brt'], category: '拮抗及其他', defaultConcentration: '100mg/ml', defaultType: 'bolus', defaultDose: '200mg', defaultRoute: 'i.v.' },
  { id: 'd-34', name: '氟马西尼', pinyin: 'fmxn', alias: ['flumazenil'], category: '拮抗及其他', defaultConcentration: '0.1mg/ml', defaultType: 'bolus', defaultDose: '0.3mg', defaultRoute: 'i.v.' },
  { id: 'd-35', name: '纳洛酮', pinyin: 'nlt', alias: ['naloxone'], category: '拮抗及其他', defaultConcentration: '0.4mg/ml', defaultType: 'bolus', defaultDose: '0.2mg', defaultRoute: 'i.v.' },
  { id: 'd-36', name: '地塞米松', pinyin: 'dsms', alias: ['dexamethasone', 'dxm'], category: '拮抗及其他', defaultConcentration: '5mg/ml', defaultType: 'bolus', defaultDose: '5mg', defaultRoute: 'i.v.' },
  { id: 'd-37', name: '托烷司琼', pinyin: 'twsq', alias: ['tropisetron'], category: '拮抗及其他', defaultConcentration: '1mg/ml', defaultType: 'bolus', defaultDose: '5mg', defaultRoute: 'i.v.' },
  { id: 'd-38', name: '昂丹司琼', pinyin: 'adsq', alias: ['ondansetron'], category: '拮抗及其他', defaultConcentration: '2mg/ml', defaultType: 'bolus', defaultDose: '4mg', defaultRoute: 'i.v.' },

  // 吸入 / 氧疗（固定描记行用）
  { id: 'd-39', name: '氧气吸入', pinyin: 'yqxr', alias: ['氧气', '氧', 'o2', 'oxygen'], category: '镇静催眠', defaultConcentration: '', defaultType: 'inhalation', defaultDose: '2 L/min', defaultRoute: '吸入' },
];

export const COMMON_ANESTHESIA_DRUGS: DrugPreset[] = BASE_DRUGS.map((drug) => {
  const doses = COMMON_DOSES_BY_ID[drug.id];
  const concentrations = COMMON_CONCENTRATIONS_BY_ID[drug.id];
  return {
    ...drug,
    ...(doses ? { commonDoses: doses } : {}),
    ...(concentrations ? { concentrationOptions: concentrations } : {}),
  };
});

export function loadCustomDrugs(): DrugPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_DRUGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.name === 'string' && item.name.trim())
      .map((item, idx) => ({
        id: String(item.id || `custom-${idx}`),
        name: String(item.name).trim(),
        pinyin: String(item.pinyin || '').trim().toLowerCase(),
        alias: Array.isArray(item.alias)
          ? item.alias.map((a: unknown) => String(a).trim()).filter(Boolean)
          : [],
        category: DRUG_CATEGORIES.includes(item.category) ? item.category : '拮抗及其他',
        defaultConcentration: String(item.defaultConcentration || '').trim(),
        defaultType:
          item.defaultType === 'inhalation'
            ? 'inhalation'
            : item.defaultType === 'continuous'
              ? 'continuous'
              : 'bolus',
        defaultDose: String(item.defaultDose || '').trim(),
        defaultRoute: String(item.defaultRoute || 'i.v.').trim(),
        commonDoses: Array.isArray(item.commonDoses)
          ? item.commonDoses
              .map((d: unknown) => String(d || '').trim())
              .filter(Boolean)
              .slice(0, 12)
          : undefined,
        concentrationOptions: Array.isArray(item.concentrationOptions)
          ? item.concentrationOptions
              .map((c: unknown) => String(c || '').trim())
              .filter(Boolean)
              .slice(0, 12)
          : undefined,
        isCustom: true,
      }));
  } catch {
    return [];
  }
}

export function saveCustomDrugs(drugs: DrugPreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = drugs.map((d) => ({ ...d, isCustom: true }));
    window.localStorage.setItem(CUSTOM_DRUGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // 忽略存储配额异常
  }
}

// 药库唯一键：按药名（忽略大小写与首尾空格）匹配覆盖/删除
export const drugLibraryKey = (name: string): string => name.trim().toLowerCase();

export function loadDeletedDrugKeys(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_DRUGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => String(item || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function saveDeletedDrugKeys(keys: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DELETED_DRUGS_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // 忽略存储配额异常
  }
}

/**
 * 合并内置药物与自定义药物：同药名自定义优先覆盖内置预设，新增药名追加在前面方便快速调用；
 * 已删除的药名（deletedKeys）从内置与自定义中一并隐藏。
 */
export function mergeDrugLibrary(
  customDrugs: DrugPreset[],
  deletedKeys: string[] = []
): DrugPreset[] {
  const deleted = new Set(deletedKeys);
  const customByName = new Map<string, DrugPreset>();
  for (const d of customDrugs) {
    const key = drugLibraryKey(d.name);
    if (deleted.has(key)) continue;
    customByName.set(key, { ...d, isCustom: true });
  }

  const mergedBuiltins = COMMON_ANESTHESIA_DRUGS.map((builtin) => {
    const key = drugLibraryKey(builtin.name);
    if (deleted.has(key)) return null;
    const override = customByName.get(key);
    if (override) {
      customByName.delete(key);
      return override;
    }
    return { ...builtin, isCustom: false };
  }).filter((drug): drug is DrugPreset => drug !== null);

  const extraCustom = Array.from(customByName.values());
  return [...extraCustom, ...mergedBuiltins];
}

export function matchedDrugAlias(drug: DrugPreset, keyword: string): string | undefined {
  const query = normalizeSearchText(keyword);
  if (!query) return undefined;
  const name = normalizeSearchText(drug.name);
  const pinyin = normalizeSearchText(drug.pinyin);
  if (name.includes(query) || pinyin.includes(query)) return undefined;
  return (drug.alias || []).find((alias) => normalizeSearchText(alias).includes(query));
}

/** 按药名或别名精确查找药库条目；汇总时需要用同一个标准名合并不同写法的用药。 */
export function findDrugPresetByName(
  name: unknown,
  drugList: DrugPreset[] = COMMON_ANESTHESIA_DRUGS
): DrugPreset | null {
  const query = normalizeSearchText(String(name ?? ''));
  if (!query) return null;
  return (
    drugList.find((drug) => normalizeSearchText(drug.name) === query) ??
    drugList.find((drug) =>
      (drug.alias || []).some((alias) => normalizeSearchText(alias) === query)
    ) ??
    null
  );
}

/**
 * 联想排序：
 * - 没输入时只展示当前场景的类别（用药=药品，输液=液体，输血=血制品，血浆=血浆），最近使用排在最前
 * - 有关键词时按药名、拼音首字母、别名/商品名的匹配度排序，同分再让最近使用靠前
 * - 输液场景里，液体命中始终排在药品命中前面
 */
export function searchDrugs(
  keyword: string,
  drugList: DrugPreset[] = COMMON_ANESTHESIA_DRUGS,
  options: SearchDrugsOptions = {}
): DrugPreset[] {
  const query = normalizeSearchText(keyword);
  const scope = options.scope ?? 'medication';
  const limit = options.limit ?? 12;
  const recentNames = options.recentNames ?? [];
  const recentIndex = (drug: DrugPreset) => {
    const index = recentNames.indexOf(drug.name);
    return index === -1 ? 1000 : index;
  };

  return drugList
    .map((drug) => ({
      drug,
      score: query ? drugMatchScore(drug, query) : 0,
      rank: scopeRank(drug, scope),
      recent: recentIndex(drug),
    }))
    .filter((item) => (query ? item.score < Number.POSITIVE_INFINITY : item.rank === 0))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (!query && a.recent !== b.recent) return a.recent - b.recent;
      if (a.score !== b.score) return a.score - b.score;
      if (a.recent !== b.recent) return a.recent - b.recent;
      return a.drug.name.localeCompare(b.drug.name, 'zh');
    })
    .slice(0, limit)
    .map((item) => item.drug);
}