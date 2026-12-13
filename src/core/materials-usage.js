/* 材料用量與裁切計畫。長度單位：輸入 mm，輸出 cm。 */
import { MATERIALS } from '../config/materials.js';

const cm = mm => mm / 10;
const round2 = v => Math.round(v * 100) / 100;

/* 用量：樑加柱（含樓地板橫樑）與斜撐，各按材料。每根「實體構件」算一次完整長度（中心線長，不扣接頭）。 */
export function usageOf(structure, materials = MATERIALS) {
  const out = {};
  for (const key of ['wood', 'pasta']) out[key] = { frame: 0, brace: 0, total: 0, count: 0, massG: 0 };
  for (const p of structure.pieces) {
    const u = out[p.material];
    const len = cm(p.length);
    if (p.group === 'brace') u.brace += len; else u.frame += len;
    u.total += len; u.count += 1;
    const mat = materials[p.material], s = mat.section;
    const A = s.type === 'round' ? Math.PI * s.d * s.d / 4 : s.w * s.t; /* mm² */
    u.massG += A * p.length / 1000 * mat.density; /* mm³→cm³→g */
  }
  for (const u of Object.values(out)) for (const k of Object.keys(u)) u[k] = round2(u[k]);
  return out;
}

/* 可用的每一條原料（count 可有小數，如 8.5 條＝8 條整 ＋ 1 條半長）。 */
export function stockBins(stock) {
  const bins = [];
  const whole = Math.floor(stock.count + 1e-9);
  for (let i = 0; i < whole; i++) bins.push(stock.length);
  const frac = stock.count - whole;
  if (frac > 1e-9) bins.push(round2(stock.length * frac));
  return bins;
}

/* First-fit decreasing：構件由長到短，依序放進第一條放得下的原料。
   鋸口 kerf：同一條原料切 n 段要切 n−1 刀（第一段不扣）。裝箱用未捨入的數字累加，只有顯示才四捨五入，避免累積誤差。 */
export function firstFitDecreasing(lengths, binLengths, kerf = 0) {
  const bins = binLengths.map(len => ({ length: len, cuts: [], used: 0 }));
  const unplaced = [];
  const items = [...lengths].sort((a, b) => b.length - a.length);
  for (const it of items) {
    const bin = bins.find(b => b.used + it.length + (b.cuts.length ? kerf : 0) <= b.length + 1e-9);
    if (bin) { bin.used += it.length + (bin.cuts.length ? kerf : 0); bin.cuts.push({ id: it.id, length: round2(it.length) }); }
    else unplaced.push({ id: it.id, length: round2(it.length), reason: it.length > Math.max(0, ...binLengths) + 1e-9 ? '單根構件比原料長' : '原料不夠' });
  }
  for (const b of bins) { b.rest = round2(b.length - b.used); b.used = round2(b.used); }
  return { bins, unplaced };
}

/* 各材料裁切計畫。feasible＝所有構件都排得進去。 */
export function cutPlan(structure, materials = MATERIALS) {
  const out = {};
  for (const key of ['wood', 'pasta']) {
    const items = structure.pieces.filter(p => p.material === key).map(p => ({ id: p.id, length: cm(p.length) }));
    const stock = materials.stock[key];
    const { bins, unplaced } = firstFitDecreasing(items, stockBins(stock), materials.kerf || 0);
    const stockLen = bins.reduce((s, b) => s + b.length, 0);
    const usedLen = bins.reduce((s, b) => s + b.used, 0);
    out[key] = {
      feasible: unplaced.length === 0, bins, unplaced,
      stockLength: round2(stockLen), usedLength: round2(usedLen),
      binsUsed: bins.filter(b => b.cuts.length).length, binsTotal: bins.length
    };
  }
  return out;
}
