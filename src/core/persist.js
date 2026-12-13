/* 存讀檔（設計）與教師設定（材料、規則、分析、級數）。
   原則：不信任任何讀進來的內容——先驗證型別與範圍，全部通過才套用；錯誤以文字陣列回報。 */
import { sanitizeDesign } from './model.js';
import { MATERIALS } from '../config/materials.js';
import { RULES } from '../config/rules.js';
import { ANALYSIS } from '../config/analysis.js';
import { SHAKE_LEVELS, SHAKE_CAL } from '../config/shake-levels.js';

export const APP_ID = 'seismic-building-design';
export const SAVE_VERSION = 1;
export const MAX_FILE_BYTES = 200 * 1024;

/* ---------- 設計存讀檔 ---------- */
export function serializeSave(design, extra = {}) {
  return JSON.stringify({ app: APP_ID, kind: 'design', version: SAVE_VERSION, savedAt: new Date().toISOString(), design: sanitizeDesign(design), ...extra }, null, 2);
}

/* 回傳 { ok, design, notes[], errors[] }。notes＝有欄位被調整或補預設。 */
export function parseSave(text) {
  const errors = [], notes = [];
  if (typeof text !== 'string' || !text.trim()) return { ok: false, errors: ['檔案是空的'], notes };
  if (text.length > MAX_FILE_BYTES) return { ok: false, errors: ['檔案太大（超過 200 KB），不像是這個工具存的檔'], notes };
  let o;
  try { o = JSON.parse(text); } catch { return { ok: false, errors: ['不是有效的 JSON 檔'], notes }; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ok: false, errors: ['檔案內容格式不對'], notes };
  if (o.app !== APP_ID) errors.push('這不是「抗震建築設計與分析」存的檔');
  else if (o.kind !== 'design') errors.push('這個檔案不是設計檔（可能是設定檔，請到教師設定頁匯入）');
  else if (!Number.isInteger(o.version) || o.version < 1 || o.version > SAVE_VERSION) errors.push('檔案版本太新，請更新工具');
  if (!o.design || typeof o.design !== 'object' || Array.isArray(o.design)) errors.push('找不到 design 欄位');
  if (errors.length) return { ok: false, errors, notes };
  const design = sanitizeDesign(o.design);
  /* 對照：被夾住或補預設的欄位，提醒使用者 */
  const raw = o.design;
  if (Array.isArray(raw.storeys) && raw.storeys.some((s, i) => i < 4 && s && (s.h !== design.storeys[i].h || s.L !== design.storeys[i].L))) notes.push('有些尺寸超出範圍，已夾到允許的範圍內');
  if (!Array.isArray(raw.storeys) || raw.storeys.length !== 4) notes.push('樓層資料不足 4 層，缺的用預設值補上');
  return { ok: true, design, notes, errors };
}

/* ---------- 教師設定 ---------- */
const ROOT = { materials: MATERIALS, rules: RULES, analysis: ANALYSIS, levels: SHAKE_LEVELS };
const num = (path, label, unit, min, max, step, group, int = false) => ({ path, label, unit, min, max, step, group, type: 'number', int });
const bool = (path, label, group) => ({ path, label, group, type: 'bool' });

export const FIELDS = [
  ...['wood', 'pasta'].flatMap(k => {
    const g = k === 'wood' ? '木條' : '義麵';
    return [
      num(`materials.${k}.E`, '楊氏模數 E', 'MPa', 100, 100000, 100, g),
      num(`materials.${k}.ft`, '抗拉強度', 'MPa', 0.1, 1000, 1, g),
      num(`materials.${k}.fc`, '抗壓強度', 'MPa', 0.1, 1000, 1, g),
      num(`materials.${k}.density`, '密度', 'g/cm³', 0.05, 10, 0.05, g),
      ...(k === 'wood' ? [num('materials.wood.section.w', '斷面寬', 'mm', 1, 15, 0.5, g), num('materials.wood.section.t', '斷面厚', 'mm', 1, 15, 0.5, g)]
        : [num('materials.pasta.section.d', '直徑', 'mm', 0.5, 10, 0.1, g)])
    ];
  }),
  num('materials.joint.strength', '每個接點強度', 'N', 0.1, 2000, 1, '接點與原料'),
  num('materials.stock.wood.count', '木條數量', '條', 0.5, 50, 0.5, '接點與原料'),
  num('materials.stock.wood.length', '木條每條長度', 'cm', 10, 300, 1, '接點與原料'),
  num('materials.stock.pasta.count', '義麵數量', '條', 0.5, 100, 0.5, '接點與原料'),
  num('materials.stock.pasta.length', '義麵每條長度', 'cm', 5, 100, 1, '接點與原料'),
  num('materials.stock.glue.count', '膠條數量', '條', 0, 20, 1, '接點與原料', true),
  num('materials.kerf', '鋸口損耗（每刀）', 'cm', 0, 2, 0.05, '接點與原料'),
  num('rules.firstStoreyMinH', '① 1 樓最低層高', 'cm', 1, 60, 0.5, '比賽規則'),
  num('rules.otherStoreyMinH', '② 其他樓層最低層高', 'cm', 1, 60, 0.5, '比賽規則'),
  num('rules.totalMinH', '③ 總高最低', 'cm', 5, 200, 1, '比賽規則'),
  bool('rules.topNotShortest', '③ 頂樓不可是最矮', '比賽規則'),
  num('rules.projMax', '⑤ 長、寬上限（須小於）', 'cm', 5, 60, 0.5, '比賽規則'),
  num('rules.areaMin', '⑥ 樓板面積下限', 'cm²', 1, 2000, 1, '比賽規則'),
  num('rules.areaMax', '⑥ 樓板面積上限', 'cm²', 1, 2000, 1, '比賽規則'),
  num('rules.setbackMin', '⑦ 退縮比例下限', '%', 1, 100, 1, '比賽規則'),
  num('rules.setbackMax', '⑦ 退縮比例上限', '%', 1, 100, 1, '比賽規則'),
  bool('rules.rfSetbackCheck', '⑦ 屋頂板也要檢查退縮', '比賽規則'),
  num('rules.clearMin', '⑧ 淨空率下限（須大於）', '%', 0, 100, 1, '比賽規則'),
  num('rules.clearMin1F', '⑧ 1 樓淨空率下限', '%', 0, 100, 1, '比賽規則'),
  num('rules.doorW', '⑨ 門洞寬', 'cm', 1, 20, 0.1, '比賽規則'),
  num('rules.doorH', '⑨ 門洞高', 'cm', 1, 20, 0.1, '比賽規則'),
  num('analysis.floorMassG', '每層樓板配重', 'g', 0, 20000, 10, '載重與分析'),
  num('analysis.amplification', '動力放大係數', '', 0.1, 10, 0.1, '載重與分析'),
  num('analysis.K.rigid', '挫屈有效長度係數 K（剛接）', '', 0.5, 2.5, 0.05, '載重與分析'),
  num('analysis.K.pin', '挫屈有效長度係數 K（鉸接）', '', 0.5, 2.5, 0.05, '載重與分析'),
  num('analysis.targets.x.0', 'X 向目標起', '級', 1, 8, 1, '載重與分析', true),
  num('analysis.targets.x.1', 'X 向目標訖', '級', 1, 8, 1, '載重與分析', true),
  num('analysis.targets.y.0', 'Y 向目標起', '級', 1, 8, 1, '載重與分析', true),
  num('analysis.targets.y.1', 'Y 向目標訖', '級', 1, 8, 1, '載重與分析', true),
  ...SHAKE_LEVELS.map((l, i) => num(`levels.${i}.pgaMax`, (l.name === `${l.level} 級` ? l.name : `${l.level} 級（${l.name}）`) + '加速度上限', 'gal', 0.1, 5000, 0.1, '級數與地震係數'))
];
export const FLAG_FIELDS = [
  { key: 'woodMeasured', label: '木條強度與密度已實測（取消「示意值」提醒）' },
  { key: 'jointMeasured', label: '接點強度已實測（取消「示意值」提醒）' },
  { key: 'levelsCalibrated', label: '級數加速度上限已用學校振動台校正（取消「示意值」提醒）' }
];

const walk = (path) => path.split('.');
export function getPath(path) {
  return walk(path).reduce((o, k) => (o == null ? undefined : o[k]), ROOT);
}
function setPath(path, v) {
  const ks = walk(path); const last = ks.pop();
  ks.reduce((o, k) => o[k], ROOT)[last] = v;
}

const cloneValues = () => Object.fromEntries(FIELDS.map(f => [f.path, getPath(f.path)]));
const DEFAULT_VALUES = cloneValues();
const readFlags = () => ({ woodMeasured: !MATERIALS.wood.sample, jointMeasured: !MATERIALS.joint.sample, levelsCalibrated: !SHAKE_CAL.sample });
const DEFAULT_FLAGS = readFlags();
const DEFAULT_PGA_MIN0 = SHAKE_LEVELS[0].pgaMin;

export const defaultSettings = () => ({ values: { ...DEFAULT_VALUES }, flags: { ...DEFAULT_FLAGS } });
export const currentSettings = () => ({ values: cloneValues(), flags: readFlags() });

export function serializeSettings() {
  return JSON.stringify({ app: APP_ID, kind: 'settings', version: SAVE_VERSION, savedAt: new Date().toISOString(), ...currentSettings() }, null, 2);
}

/* 驗證一組 {values, flags}（部分欄位可省略，省略者維持目前值）。回傳 { ok, errors[], values, flags }。 */
export function validateSettings(input) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['設定內容格式不對'] };
  const cur = currentSettings();
  const values = { ...cur.values }, flags = { ...cur.flags };
  const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  if (input.values !== undefined && !isObj(input.values)) errors.push('values 欄位格式不對（要是物件）');
  if (input.flags !== undefined && !isObj(input.flags)) errors.push('flags 欄位格式不對（要是物件）');
  const given = isObj(input.values) ? input.values : {};
  for (const f of FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(given, f.path)) continue;
    const v = given[f.path];
    if (f.type === 'bool') {
      if (typeof v !== 'boolean') errors.push(`${f.label}：要是「是／否」`); else values[f.path] = v;
    } else if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(`${f.label}：要是數字`);
    else if (f.int && !Number.isInteger(v)) errors.push(`${f.label}：要是整數`);
    else if (v < f.min || v > f.max) errors.push(`${f.label}：${v} 超出範圍 ${f.min}–${f.max}${f.unit ? ' ' + f.unit : ''}`);
    else values[f.path] = v;
  }
  for (const fl of FLAG_FIELDS) {
    const v = isObj(input.flags) ? input.flags[fl.key] : undefined;
    if (v === undefined) continue;
    if (typeof v !== 'boolean') errors.push(`${fl.label}：要是「是／否」`); else flags[fl.key] = v;
  }
  const chk = (c, msg) => { if (!c) errors.push(msg); };
  chk(values['rules.areaMin'] <= values['rules.areaMax'], '⑥ 面積下限不可大於上限');
  chk(values['rules.setbackMin'] <= values['rules.setbackMax'], '⑦ 退縮比例下限不可大於上限');
  chk(values['analysis.targets.x.0'] <= values['analysis.targets.x.1'], 'X 向目標起不可大於訖');
  chk(values['analysis.targets.y.0'] <= values['analysis.targets.y.1'], 'Y 向目標起不可大於訖');
  for (let i = 1; i < SHAKE_LEVELS.length; i++) chk(values[`levels.${i}.pgaMax`] > values[`levels.${i - 1}.pgaMax`], `${SHAKE_LEVELS[i].level} 級加速度上限必須比 ${SHAKE_LEVELS[i - 1].level} 級大`);
  chk(values['levels.0.pgaMax'] > DEFAULT_PGA_MIN0, `1 級加速度上限必須大於 ${DEFAULT_PGA_MIN0} gal`);
  return { ok: errors.length === 0, errors, values, flags };
}

/* 套用（先驗證，全部通過才改）。回傳驗證結果。 */
export function applySettings(input) {
  const r = validateSettings(input);
  if (!r.ok) return r;
  for (const f of FIELDS) setPath(f.path, r.values[f.path]);
  SHAKE_LEVELS.forEach((l, i) => { if (i > 0) l.pgaMin = SHAKE_LEVELS[i - 1].pgaMax; });
  MATERIALS.wood.sample = !r.flags.woodMeasured;
  MATERIALS.joint.sample = !r.flags.jointMeasured;
  SHAKE_CAL.sample = !r.flags.levelsCalibrated;
  return r;
}

export function resetSettings() { return applySettings(defaultSettings()); }

/* 讀設定檔文字 */
export function parseSettingsFile(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, errors: ['檔案是空的'] };
  if (text.length > MAX_FILE_BYTES) return { ok: false, errors: ['檔案太大，不像是設定檔'] };
  let o; try { o = JSON.parse(text); } catch { return { ok: false, errors: ['不是有效的 JSON 檔'] }; }
  if (!o || typeof o !== 'object' || o.app !== APP_ID) return { ok: false, errors: ['這不是「抗震建築設計與分析」存的檔'] };
  if (o.kind !== 'settings') return { ok: false, errors: ['這個檔案不是設定檔（可能是設計檔，請用「讀檔」）'] };
  if (!Number.isInteger(o.version) || o.version < 1 || o.version > SAVE_VERSION) return { ok: false, errors: ['檔案版本太新，請更新工具'] };
  return validateSettings(o);
}

/* 瀏覽器儲存（storage 以參數傳入，方便測試；失敗不拋錯） */
export const STORE_KEY = APP_ID + ':settings:v1';
export function loadStoredSettings(storage) {
  try {
    const t = storage.getItem(STORE_KEY);
    if (!t) return { ok: true, applied: false, errors: [] };
    const r = parseSettingsFile(t);
    if (!r.ok) return { ok: false, applied: false, errors: r.errors };
    const a = applySettings(r);
    return { ok: a.ok, applied: a.ok, errors: a.errors || [] };
  } catch (e) { return { ok: false, applied: false, errors: ['瀏覽器不允許讀取儲存資料'] }; }
}
export function storeSettings(storage) {
  try { storage.setItem(STORE_KEY, serializeSettings()); return true; } catch { return false; }
}
export function clearStoredSettings(storage) { try { storage.removeItem(STORE_KEY); return true; } catch { return false; } }
