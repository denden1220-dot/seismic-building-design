/* 靜力分析：重力、X、Y 單位地震各解一次（共用同一次勁度分解），之後任何級數都用線性疊加
   （桿力＝重力＋C×單位地震），所以逐級加載與拖滑桿都不必再解。線性靜力，無 P-Δ、無動力放大。 */
import { MATERIALS } from '../config/materials.js';
import { ANALYSIS } from '../config/analysis.js';
import { SHAKE_LEVELS, SHAKE_CAL, coeffC } from '../config/shake-levels.js';
import { solveMany } from './solver.js';
import { nodeWeights, gravityLoads, quakePattern, storeyShears, LEVEL_NAMES } from './loads.js';
import { checkMember, forceVec, combineVec } from './checks.js';

export function runAnalysis(structure, { materials = MATERIALS, cfg = ANALYSIS, levels = SHAKE_LEVELS, jointMode = 'rigid' } = {}) {
  const bad = structure.warnings?.find(x => x.type === 'tooSmall');
  if (bad) return { ok: false, unstable: false, unstableNodes: [], message: bad.text };
  const unsound = structure.warnings?.find(x => x.type === 'floating' || x.type === 'overhang');
  if (unsound) return { ok: false, unstable: true, unstableNodes: [], message: unsound.text + '（上層柱腳沒有下層樑可以支撐，結構不成立，請先調整尺寸或退縮）' };
  const w = nodeWeights(structure, materials, cfg);
  const px = quakePattern(structure, w.nodeW, 'x'), py = quakePattern(structure, w.nodeW, 'y');
  const [rG, rX, rY] = solveMany(structure.model, [gravityLoads(w.nodeW), { nodal: px.nodal }, { nodal: py.nodal }]);
  for (const r of [rG, rX, rY]) {
    if (!r.ok) return { ok: false, unstable: !!r.unstable, unstableNodes: r.unstableNodes || [], message: r.message || (r.errors || []).join('；') };
  }
  const vec = r => new Map(r.memberForces.map(f => [f.id, forceVec(f)]));
  return {
    ok: true, structure, materials, cfg, levels, jointMode, weights: w, levelsSample: SHAKE_CAL.sample,
    patterns: { x: px, y: py },
    cases: { G: rG, x: rX, y: rY },
    vecs: { G: vec(rG), x: vec(rX), y: vec(rY) }
  };
}

export const levelC = (a, level) => coeffC(level, a.levels, a.cfg.amplification);

/* 某方向、某地震係數 C 的完整結果。
   sign：1＝地震往正向（預設，供受力圖與變形圖）、-1＝往反向（G − C·E）、'env'＝正反兩向取較不利者（供檢核、逐級加載與學習單）。
   實際振動台會來回晃，所以判斷壞不壞要用 'env'：單斜撐在一個方向受拉、另一個方向受壓挫屈。 */
export function evaluateAt(a, dir, C, sign = 1) {
  const signs = sign === 'env' ? (C > 0 ? [1, -1] : [1]) : [sign];
  const per = signs.map(sg => ({ sg, rows: a.structure.model.members.map(m => {
    const v = combineVec(a.vecs.G.get(m.id), a.vecs[dir].get(m.id), sg * C);
    return { ...checkMember(m, v, { materials: a.materials, cfg: a.cfg, jointMode: a.jointMode }), member: m, sign: sg };
  }) }));
  const members = per[0].rows.map((r, i) => per.reduce((best, p) => (p.rows[i].util > best.util ? p.rows[i] : best), r));
  const s0 = signs[0];
  const disp = new Map(a.structure.model.nodes.map(n => {
    const g = a.cases.G.displacements[n.id], e = a.cases[dir].displacements[n.id];
    return [n.id, { ux: g.ux + s0 * C * e.ux, uy: g.uy + s0 * C * e.uy, uz: g.uz + s0 * C * e.uz }];
  }));
  let worst = members[0];
  for (const m of members) if (m.util > worst.util) worst = m;
  const shears = storeyShears(a.structure, a.patterns[dir], C, dir);
  /* 各層柱軸力（壓力為正）：每根柱取其分段中絕對值最大的軸力；'env' 時取正反兩向中壓力較大者 */
  const colComp = new Map();
  for (const p of per) {
    const colN = new Map();
    for (const r of p.rows) {
      if (r.member.group !== 'column') continue;
      const key = r.member.pieceId, cur = colN.get(key);
      if (!cur || Math.abs(r.N) > Math.abs(cur.N)) colN.set(key, { storey: r.member.storey, N: r.N, pieceId: key });
    }
    for (const [key, c] of colN) {
      const prev = colComp.get(key);
      if (!prev || -c.N > prev.compression) colComp.set(key, { storey: c.storey, pieceId: key, compression: -c.N });
    }
  }
  const columns = a.structure.layout.storeys.map(s => ({
    k: s.k, cols: [...colComp.values()].filter(c => c.storey === s.k).map(c => {
      const p = a.structure.pieces.find(x => x.id === c.pieceId);
      return { pieceId: c.pieceId, x: p.a[0], y: p.a[1], compression: c.compression };
    })
  }));
  return { dir, C, sign, members, worst, maxUtil: worst.util, disp, shears, columns, failed: members.filter(m => m.failed) };
}

/* 逐級加載：級數 0（只有重力）到最高級。maxLevel＝從 0 連續都沒破壞的最高級；
   cCap＝第一個破壞的臨界 C（二分法，最高級也沒破壞則為 null）；firstFail＝臨界 C 剛過時最先壞的構件。 */
export function scanLevels(a, dir, { maxLevelNo = Math.max(...a.levels.map(l => l.level)) } = {}) {
  const rows = [];
  for (let lv = 0; lv <= maxLevelNo; lv++) {
    const C = lv === 0 ? 0 : levelC(a, lv);
    const r = evaluateAt(a, dir, C, 'env');
    rows.push({ level: lv, name: lv === 0 ? '只有重力' : a.levels.find(l => l.level === lv).name, C, maxUtil: r.maxUtil, ok: r.maxUtil <= 1, worst: r.worst });
  }
  let maxLevel = -1;
  for (const r of rows) { if (r.ok) maxLevel = r.level; else break; }
  const gravityFail = maxLevel < 0;
  let cCap = null, firstFail = null;
  const nextRow = rows.find(r => r.level === maxLevel + 1);
  if (gravityFail) { cCap = 0; firstFail = evaluateAt(a, dir, 0, 'env').worst; }
  else if (nextRow) {
    let lo = rows[maxLevel].C, hi = nextRow.C;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (evaluateAt(a, dir, mid, 'env').maxUtil <= 1) lo = mid; else hi = mid; }
    cCap = (lo + hi) / 2;
    firstFail = evaluateAt(a, dir, hi, 'env').worst;
  }
  const [t0, t1] = a.cfg.targets[dir];
  return {
    dir, rows, maxLevel: Math.max(maxLevel, 0), gravityFail, cCap, firstFail,
    target: [t0, t1], reachesTarget: !gravityFail && maxLevel >= t1, reachesTargetStart: !gravityFail && maxLevel >= t0
  };
}
