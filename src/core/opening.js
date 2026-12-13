/* 淨空率與門洞。長度 mm（內部單位）。
   一個「面」＝某樓層的一個外圍立面。立面座標：u 從外緣左端起算（0…Lo，Lo＝外緣面長），z 從該層樓板頂面起算。
   佔用區：兩根角柱（各寬 dc）＋此面所有斜撐（斜撐在高度 z 的水平截寬＝斷面寬 ÷ sinθ）。樑不扣。
   算法獨立成函式（clearRatio、findOpening），日後規則改了只動這裡。 */
import { MATERIALS } from '../config/materials.js';
import { sectionWidth } from './model.js';
import { faceFrame } from './generator.js';

/* 取出某面的斜撐線段，轉成 (u, z) 座標（u 已換算成外緣座標）。 */
export function faceProfile(structure, k, face, materials = MATERIALS) {
  const s = structure.layout.storeys[k - 1];
  const dc = structure.layout.dc;
  const f = faceFrame(s.center, face);
  const Lo = f.len + dc;
  const segs = [];
  for (const m of structure.model.members) {
    if (m.group !== 'brace' || m.storey !== k || m.face !== face) continue;
    const a = structure.model.nodes.find(n => n.id === m.n1), b = structure.model.nodes.find(n => n.id === m.n2);
    const w = sectionWidth(materials[m.material]);
    segs.push({
      u1: f.inv(a.x, a.y) + dc / 2, z1: a.z - s.z0,
      u2: f.inv(b.x, b.y) + dc / 2, z2: b.z - s.z0, w
    });
  }
  return { Lo, dc, H: s.h, segs };
}

/* 高度 z 的佔用區間（已合併、已裁到 0…Lo）。 */
export function occupiedAt(profile, z) {
  const { Lo, dc, segs } = profile;
  const iv = [[0, dc], [Lo - dc, Lo]];
  for (const g of segs) {
    const lo = Math.min(g.z1, g.z2), hi = Math.max(g.z1, g.z2);
    if (z < lo - 1e-9 || z > hi + 1e-9) continue;
    const dz = g.z2 - g.z1;
    if (Math.abs(dz) < 1e-9) continue;
    const du = g.u2 - g.u1, len = Math.hypot(du, dz);
    const uc = g.u1 + du * (z - g.z1) / dz;
    const hw = g.w / 2 * len / Math.abs(dz); /* w/(2 sinθ)，sinθ＝|dz|/len */
    iv.push([Math.max(0, uc - hw), Math.min(Lo, uc + hw)]);
  }
  iv.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [a, b] of iv) {
    if (b <= a) continue;
    if (out.length && a <= out[out.length - 1][1] + 1e-9) out[out.length - 1][1] = Math.max(out[out.length - 1][1], b);
    else out.push([a, b]);
  }
  return out;
}

const gapsOf = (occ, Lo) => {
  const gaps = []; let cur = 0;
  for (const [a, b] of occ) { if (a > cur + 1e-9) gaps.push([cur, a]); cur = Math.max(cur, b); }
  if (cur < Lo - 1e-9) gaps.push([cur, Lo]);
  return gaps;
};

const sampleZ = (H, step) => {
  const n = Math.max(1, Math.ceil(H / step));
  return Array.from({ length: n + 1 }, (_, i) => H * i / n);
};

/* 淨空率 ΣXi/ΣLi × 100：取最窄高度處（淨寬總和最小的高度）。 */
export function clearRatio(structure, k, face, { step = 0.1, materials = MATERIALS } = {}) {
  const pf = faceProfile(structure, k, face, materials);
  let best = null;
  for (const z of sampleZ(pf.H, step)) {
    const gaps = gapsOf(occupiedAt(pf, z), pf.Lo);
    const clear = gaps.reduce((s, [a, b]) => s + (b - a), 0);
    /* 淨寬相同（平台）時取最接近層中的高度，標示才不會貼在樑上 */
    if (!best || clear < best.clear - 1e-9 || (Math.abs(clear - best.clear) <= 1e-9 && Math.abs(z - pf.H / 2) < Math.abs(best.z - pf.H / 2))) best = { clear, z, gaps };
  }
  return { ratio: best.clear / pf.Lo * 100, clear: best.clear, z: best.z, gaps: best.gaps, Lo: pf.Lo };
}

/* 門洞：從樓板頂面起、寬 ≥ w、高 ≥ h（mm）的矩形範圍內，沒有斜撐與柱穿過。 */
export function findOpening(structure, k, face, { w = 45, h = 55, step = 0.1, materials = MATERIALS } = {}) {
  const pf = faceProfile(structure, k, face, materials);
  if (pf.H < h - 1e-9) return { found: false, maxGap: 0, reason: '層高不足' };
  const all = [];
  for (const z of sampleZ(h, step)) all.push(...occupiedAt(pf, z));
  all.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [a, b] of all) {
    if (merged.length && a <= merged[merged.length - 1][1] + 1e-9) merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], b);
    else merged.push([a, b]);
  }
  const gaps = gapsOf(merged, pf.Lo);
  const maxGap = gaps.reduce((m, [a, b]) => Math.max(m, b - a), 0);
  const g = gaps.find(([a, b]) => b - a >= w - 1e-9);
  return g ? { found: true, u0: g[0], u1: g[0] + w, gap: g, maxGap } : { found: false, maxGap };
}
