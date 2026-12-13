/* 載重：樓層配重、構件自重、等效靜力地震力。單位 N、mm。
   樓層 k（1…4）的樓板＝層 k 頂部（2F、3F、4F、RF）。
   配重 600 g 平均分給：層 k 的四個角柱頂＋層 k+1 的柱腳節點（去掉重複）；RF 只有四個角柱頂。 */
import { MATERIALS } from '../config/materials.js';
import { ANALYSIS } from '../config/analysis.js';

const key = (x, y, z) => Math.round(x * 1000) + '|' + Math.round(y * 1000) + '|' + Math.round(z * 1000);
export const LEVEL_NAMES = ['2F', '3F', '4F', 'RF'];

export function nodeWeights(structure, materials = MATERIALS, cfg = ANALYSIS) {
  const nodes = structure.model.nodes;
  const byKey = new Map(nodes.map(n => [key(n.x, n.y, n.z), n.id]));
  const idAt = (x, y, z) => byKey.get(key(x, y, z));
  const W = new Map(nodes.map(n => [n.id, 0]));
  const floorN = cfg.floorMassG / 1000 * cfg.gravity;
  const lay = structure.layout.storeys;
  const floorShares = []; /* 每層樓板的受載節點，供介面與測試 */
  for (const s of lay) {
    const c = s.center;
    const ids = new Set([[c.x0, c.y0], [c.x1, c.y0], [c.x1, c.y1], [c.x0, c.y1]].map(([x, y]) => idAt(x, y, s.z1)));
    const up = lay[s.k];
    if (up) for (const [x, y] of [[up.center.x0, up.center.y0], [up.center.x1, up.center.y0], [up.center.x1, up.center.y1], [up.center.x0, up.center.y1]]) ids.add(idAt(x, y, s.z1));
    ids.delete(undefined);
    for (const id of ids) W.set(id, W.get(id) + floorN / ids.size);
    floorShares.push({ k: s.k, nodes: [...ids] });
  }
  const self = new Map(nodes.map(n => [n.id, 0]));
  if (cfg.selfWeight) {
    for (const m of structure.model.members) {
      const dens = materials[m.material].density; /* g/cm³ */
      const g = m.A * m.length / 1000 * dens; /* mm³→cm³→g */
      const nN = g / 1000 * cfg.gravity;
      self.set(m.n1, self.get(m.n1) + nN / 2); self.set(m.n2, self.get(m.n2) + nN / 2);
    }
    for (const [id, v] of self) W.set(id, W.get(id) + v);
  }
  /* 各層層重：節點落在 (z0, z1] 的歸該層（z＝0 的節點直接傳給底板，不算） */
  const levels = lay.map(s => ({ k: s.k, name: LEVEL_NAMES[s.k - 1], z: s.z1, totalN: 0, floorN: 0, selfN: 0 }));
  const levelOf = z => lay.find(s => z > s.z0 + 1e-6 && z <= s.z1 + 1e-6)?.k;
  for (const n of nodes) {
    const k = levelOf(n.z);
    if (!k) continue;
    levels[k - 1].totalN += W.get(n.id); levels[k - 1].selfN += self.get(n.id);
  }
  for (const f of floorShares) levels[f.k - 1].floorN = floorN;
  const totalN = levels.reduce((a, l) => a + l.totalN, 0);
  return { nodeW: W, levels, totalN, floorShares };
}

/* 重力載重：每個節點向下 w。 */
export const gravityLoads = nodeW => ({ nodal: [...nodeW].filter(([, w]) => w > 0).map(([node, w]) => ({ node, fz: -w })) });

/* 單位地震力（C＝1）：F_n ＝ W · w_n·z_n / Σ(w·z)，z＝節點高度；dir 為 'x' 或 'y'。z＝0 的節點不受力。 */
export function quakePattern(structure, nodeW, dir) {
  const nodes = structure.model.nodes.filter(n => n.z > 1e-6);
  const W = nodes.reduce((a, n) => a + nodeW.get(n.id), 0);
  const S = nodes.reduce((a, n) => a + nodeW.get(n.id) * n.z, 0);
  const f = dir === 'x' ? 'fx' : 'fy';
  return { nodal: nodes.filter(n => nodeW.get(n.id) > 0).map(n => ({ node: n.id, [f]: W * nodeW.get(n.id) * n.z / S })), W };
}

/* 層剪力：樓層 k 的剪力＝作用在「該層底部以上」所有節點的水平力和（乘上 C）。 */
export function storeyShears(structure, pattern, C, dir) {
  const f = dir === 'x' ? 'fx' : 'fy';
  const z = new Map(structure.model.nodes.map(n => [n.id, n.z]));
  return structure.layout.storeys.map(s => ({
    k: s.k, name: LEVEL_NAMES[s.k - 1] ? `${s.k} 樓` : '', shearN: C * pattern.nodal.filter(l => z.get(l.node) > s.z0 + 1e-6).reduce((a, l) => a + l[f], 0)
  }));
}
