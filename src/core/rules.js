/* 規則引擎：每條規則回傳 { id, group, name, ok, actual, limit, text, locations }。
   長度 cm、面積 cm²。locations 供介面在 3D 與立面圖標示：{type:'storey',k} 或 {type:'face',k,face}。 */
import { RULES } from '../config/rules.js';
import { MATERIALS } from '../config/materials.js';
import { FACES, FACE_NAMES } from './model.js';
import { clearRatio, findOpening } from './opening.js';
import { cutPlan } from './materials-usage.js';

const EPS = 1e-9; /* 邊界比較的浮點容差 */
const f1 = v => (Math.round(v * 100) / 100).toString();

export function evaluateRules(design, structure, rules = RULES, materials = MATERIALS) {
  const res = [];
  const st = design.storeys;
  const add = r => res.push({ locations: [], ...r });
  const hs = st.map(s => s.h);

  /* A 高度 */
  add({ id: '①', group: 'A 高度', name: '1 樓層高', ok: hs[0] >= rules.firstStoreyMinH - EPS, actual: hs[0], limit: `≥ ${rules.firstStoreyMinH} cm`,
    text: `1 樓 ${f1(hs[0])} cm`, locations: hs[0] >= rules.firstStoreyMinH - EPS ? [] : [{ type: 'storey', k: 1 }] });
  const bad2 = hs.map((h, i) => [h, i + 1]).filter(([h, k]) => k > 1 && h < rules.otherStoreyMinH - EPS).map(([, k]) => ({ type: 'storey', k }));
  add({ id: '②', group: 'A 高度', name: '其餘各層高', ok: bad2.length === 0, actual: Math.min(...hs.slice(1)), limit: `≥ ${rules.otherStoreyMinH} cm`,
    text: `2–4 樓最矮 ${f1(Math.min(...hs.slice(1)))} cm`, locations: bad2 });
  const total = hs.reduce((a, b) => a + b, 0);
  const topShortest = rules.topNotShortest && hs[hs.length - 1] < Math.min(...hs.slice(0, -1)) - EPS;
  add({ id: '③', group: 'A 高度', name: '總高，且頂樓不可最矮', ok: total >= rules.totalMinH - EPS && !topShortest, actual: total,
    limit: `≥ ${rules.totalMinH} cm，頂樓不是最矮`, text: `總高 ${f1(total)} cm；頂樓${topShortest ? '是' : '不是'}最矮`,
    locations: topShortest ? [{ type: 'storey', k: hs.length }] : [] });
  add({ id: '④', group: 'A 高度', name: '含屋頂共 4 層樓地板', ok: st.length === rules.floors, actual: st.length, limit: `${rules.floors} 層`,
    text: `${st.length} 層樓地板（2F、3F、4F、RF）` });

  /* B 面積（外緣尺寸） */
  const o = structure.layout.storeys.map(s => s.outer);
  const w = (Math.max(...o.map(r => r.x1)) - Math.min(...o.map(r => r.x0))) / 10;
  const d = (Math.max(...o.map(r => r.y1)) - Math.min(...o.map(r => r.y0))) / 10;
  add({ id: '⑤', group: 'B 面積', name: '垂直投影長、寬', ok: w < rules.projMax - EPS && d < rules.projMax - EPS, actual: Math.max(w, d),
    limit: `皆 < ${rules.projMax} cm`, text: `投影 ${f1(w)} × ${f1(d)} cm` });
  const area = st.map(s => s.L * s.W);
  const badArea = area.map((a, i) => [a, i + 1]).filter(([a]) => a < rules.areaMin - EPS || a > rules.areaMax + EPS).map(([, k]) => ({ type: 'storey', k }));
  add({ id: '⑥', group: 'B 面積', name: '每層樓地板面積', ok: badArea.length === 0, actual: area.map(a => Math.round(a * 100) / 100),
    limit: `${rules.areaMin}–${rules.areaMax} cm²`, text: `2F ${f1(area[0])}、3F ${f1(area[1])}、4F ${f1(area[2])}、RF ${f1(area[3])} cm²`, locations: badArea });
  const r43 = area[2] / area[1] * 100, r4r = area[3] / area[2] * 100;
  const inR = r => r >= rules.setbackMin - 1e-9 && r <= rules.setbackMax + 1e-9;
  const loc7 = [];
  if (!inR(r43)) loc7.push({ type: 'storey', k: 3 });
  if (rules.rfSetbackCheck && !(area[3] < area[2] - EPS && inR(r4r))) loc7.push({ type: 'storey', k: 4 });
  add({ id: '⑦', group: 'B 面積', name: '4 樓以上退縮', ok: loc7.length === 0, actual: [Math.round(r43 * 10) / 10, Math.round(r4r * 10) / 10],
    limit: `4F／3F ${rules.setbackMin}–${rules.setbackMax}%${rules.rfSetbackCheck ? '，RF 同' : ''}`,
    text: `4F 為 3F 的 ${f1(r43)}%；RF 為 4F 的 ${f1(r4r)}%`, locations: loc7 });

  /* C 結構 */
  let minRatio = Infinity, minAt = null;
  const badClear = [];
  structure.layout.storeys.forEach(s => {
    const lim = s.k === 1 ? rules.clearMin1F : rules.clearMin;
    for (const face of FACES) {
      const c = clearRatio(structure, s.k, face, { materials });
      if (c.ratio < minRatio) { minRatio = c.ratio; minAt = `${s.k} 樓${FACE_NAMES[face]}面`; }
      if (!(c.ratio > lim + EPS)) badClear.push({ type: 'face', k: s.k, face, ratio: c.ratio });
    }
  });
  add({ id: '⑧', group: 'C 結構', name: '每層每面淨空率', ok: badClear.length === 0, actual: Math.round(minRatio * 10) / 10,
    limit: `> ${rules.clearMin}%（1 樓 > ${rules.clearMin1F}%）`, text: `最低 ${f1(minRatio)}%（${minAt}）`,
    locations: badClear.map(({ type, k, face }) => ({ type, k, face })) });
  const noDoor = [];
  structure.layout.storeys.forEach(s => {
    const has = FACES.some(face => findOpening(structure, s.k, face, { w: rules.doorW * 10, h: rules.doorH * 10, materials }).found);
    if (!has) noDoor.push({ type: 'storey', k: s.k });
  });
  add({ id: '⑨', group: 'C 結構', name: '每層至少一面有門洞', ok: noDoor.length === 0, actual: st.length - noDoor.length,
    limit: `寬 ${rules.doorW} × 高 ${rules.doorH} cm 無斜撐`, text: noDoor.length ? `${noDoor.map(l => l.k).join('、')} 樓沒有門洞` : '每層都有', locations: noDoor });

  /* 材料限制 */
  const plan = cutPlan(structure, materials);
  for (const key of ['wood', 'pasta']) {
    const p = plan[key];
    add({ id: key === 'wood' ? 'M1' : 'M2', group: '材料限制', name: `${materials[key].name}能否從原料裁出`, ok: p.feasible,
      actual: p.usedLength, limit: `${materials.stock[key].count} 條 × ${materials.stock[key].length} cm`,
      text: p.feasible ? `用 ${p.binsUsed}／${p.binsTotal} 條，共 ${f1(p.usedLength)} cm` : `有 ${p.unplaced.length} 根裁不出：${p.unplaced.map(u => u.reason).join('、')}` });
  }
  return res;
}
