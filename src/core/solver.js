/* 2026-12-10 複製自 成績/抗震盃結構分析/src/core/solver.js（本專案自行撰寫，兩邊之後各自演進，不互相引用）。
   3D 空間構架直接勁度法求解器（每節點 6 自由度：ux uy uz rx ry rz）。
   純 ES module，不依賴 Node API。單位：mm、N、MPa。
   自己撰寫（Euler-Bernoulli 梁，含軸向與扭轉），公式見 測試\solver.test.js 的手算驗證。
   座標：Z 向上。局部軸：x 沿桿件；非垂直桿 y＝Z×x（水平），垂直桿 y＝全域 Y；z＝x×y。 */
import { validateModel, nodeOf, memberLength } from './model.js';

const TOL_PIVOT = 1e-10;
const DOF_NAMES = ['ux', 'uy', 'uz', 'rx', 'ry', 'rz'];

/* 12×12 局部勁度（扁平 Float64Array）。局部 DOF：[u v w rx ry rz]×2 */
export function localStiffness(E, G, A, Iy, Iz, J, L) {
  const k = new Float64Array(144);
  const set = (i, j, v) => { k[i * 12 + j] = v; k[j * 12 + i] = v; };
  const ea = E * A / L, gj = G * J / L;
  set(0, 0, ea); set(6, 6, ea); set(0, 6, -ea);
  set(3, 3, gj); set(9, 9, gj); set(3, 9, -gj);
  /* xy 平面彎曲：v(1,7)、rz(5,11)，用 Iz */
  const a1 = 12 * E * Iz / L ** 3, a2 = 6 * E * Iz / L ** 2, a3 = 4 * E * Iz / L, a4 = 2 * E * Iz / L;
  set(1, 1, a1); set(7, 7, a1); set(1, 7, -a1);
  set(1, 5, a2); set(1, 11, a2); set(7, 5, -a2); set(7, 11, -a2);
  set(5, 5, a3); set(11, 11, a3); set(5, 11, a4);
  /* xz 平面彎曲：w(2,8)、ry(4,10)，用 Iy（符號相反） */
  const b1 = 12 * E * Iy / L ** 3, b2 = 6 * E * Iy / L ** 2, b3 = 4 * E * Iy / L, b4 = 2 * E * Iy / L;
  set(2, 2, b1); set(8, 8, b1); set(2, 8, -b1);
  set(2, 4, -b2); set(2, 10, -b2); set(8, 4, b2); set(8, 10, b2);
  set(4, 4, b3); set(10, 10, b3); set(4, 10, b4);
  return k;
}

/* 全域→局部的 3×3 旋轉（列＝局部軸在全域的分量）。roll 為繞局部 x 軸旋轉角（度）。 */
export function memberAxes(p1, p2, rollDeg = 0) {
  const L = Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z);
  const ex = [(p2.x - p1.x) / L, (p2.y - p1.y) / L, (p2.z - p1.z) / L];
  let ey, ez;
  if (Math.abs(ex[2]) > 0.999999) {
    /* 近垂直：以全域 Y 為參考，正交化 */
    ez = cross(ex, [0, 1, 0]);
    const n = Math.hypot(ez[0], ez[1], ez[2]);
    ez = ez.map(v => v / n);
    ey = cross(ez, ex);
  } else {
    /* Z × ex */
    ey = [-ex[1], ex[0], 0];
    const n = Math.hypot(ey[0], ey[1]);
    ey = ey.map(v => v / n);
    ez = cross(ex, ey);
  }
  if (rollDeg) {
    const c = Math.cos(rollDeg * Math.PI / 180), s = Math.sin(rollDeg * Math.PI / 180);
    const ey2 = ey.map((v, i) => c * v + s * ez[i]);
    const ez2 = ey.map((v, i) => -s * v + c * ez[i]);
    ey = ey2; ez = ez2;
  }
  return { L, R: [ex, ey, ez] };
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/* 全域位移向量（長 12）→局部。 */
function toLocal(R, ug) {
  const ul = new Float64Array(12);
  for (let b = 0; b < 4; b++) {
    for (let i = 0; i < 3; i++) {
      let s = 0;
      for (let j = 0; j < 3; j++) s += R[i][j] * ug[b * 3 + j];
      ul[b * 3 + i] = s;
    }
  }
  return ul;
}

/* K_global = Tᵀ k T，T 為 4 個 R 的對角塊。 */
function toGlobalStiffness(k, R) {
  const kt = new Float64Array(144);
  const T = (i, j) => (Math.floor(i / 3) === Math.floor(j / 3) ? R[i % 3][j % 3] : 0);
  const tmp = new Float64Array(144);
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      let s = 0;
      for (let m = 0; m < 12; m++) { const t = T(m, j); if (t !== 0) s += k[i * 12 + m] * t; }
      tmp[i * 12 + j] = s;
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      let s = 0;
      for (let m = 0; m < 12; m++) { const t = T(m, i); if (t !== 0) s += t * tmp[m * 12 + j]; }
      kt[i * 12 + j] = s;
    }
  }
  return kt;
}

/* 小矩陣解 A x = B（A: n×n，B: n×m），高斯消去（部分選主元）。 */
function smallSolve(A, B, n, m) {
  const a = A.map(r => r.slice()), b = B.map(r => r.slice());
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]]; [b[c], b[p]] = [b[p], b[c]];
    const d = a[c][c];
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / d;
      for (let j = c; j < n; j++) a[r][j] -= f * a[c][j];
      for (let j = 0; j < m; j++) b[r][j] -= f * b[c][j];
    }
  }
  const x = Array.from({ length: n }, () => new Array(m).fill(0));
  for (let r = n - 1; r >= 0; r--) {
    for (let j = 0; j < m; j++) {
      let s = b[r][j];
      for (let c = r + 1; c < n; c++) s -= a[r][c] * x[c][j];
      x[r][j] = s / a[r][r];
    }
  }
  return x;
}

/* 端點釋放（鉸接）：釋放該端扭轉與彎曲轉角，靜態凝聚。回傳 {k, rel, A, kba, kbbInvKba}。 */
function applyReleases(k, relIdx) {
  if (!relIdx.length) return { k, rel: relIdx, recover: null };
  const keep = [];
  for (let i = 0; i < 12; i++) if (!relIdx.includes(i)) keep.push(i);
  const nb = relIdx.length, na = keep.length;
  const Kbb = relIdx.map(i => relIdx.map(j => k[i * 12 + j]));
  const Kba = relIdx.map(i => keep.map(j => k[i * 12 + j]));
  const X = smallSolve(Kbb, Kba, nb, na); /* Kbb⁻¹ Kba */
  const kc = new Float64Array(144);
  for (let ia = 0; ia < na; ia++) {
    for (let ja = 0; ja < na; ja++) {
      let s = k[keep[ia] * 12 + keep[ja]];
      for (let ib = 0; ib < nb; ib++) s -= k[keep[ia] * 12 + relIdx[ib]] * X[ib][ja];
      kc[keep[ia] * 12 + keep[ja]] = s;
    }
  }
  return { k: kc, rel: relIdx, recover: { keep, X } };
}

/* 鉸接端＝球鉸：釋放該端的扭轉與兩個彎曲轉角（局部 3,4,5 或 9,10,11） */
function releaseIdx(m) {
  const rel = [];
  if (m.pinStart) rel.push(3, 4, 5);
  if (m.pinEnd) rel.push(9, 10, 11);
  return rel;
}

/* 單一桿件的局部勁度（含釋放）與資料。 */
function buildMember(model, m) {
  const p1 = nodeOf(model, m.n1), p2 = nodeOf(model, m.n2);
  const { L, R } = memberAxes(p1, p2, m.roll || 0);
  /* 兩端都鉸接＝桁架桿：只有軸向勁度（其餘剪力、彎曲、扭轉精確為 0，避免浮點殘差造成假穩定） */
  if (m.pinStart && m.pinEnd) {
    const k = new Float64Array(144), ea = m.E * m.A / L;
    k[0] = ea; k[72 + 6] = ea; k[6] = -ea; k[72] = -ea;
    return { m, L, R, kFull: k, kc: k, recover: null, kg: toGlobalStiffness(k, R) };
  }
  const kFull = localStiffness(m.E, m.G, m.A, m.Iy, m.Iz, m.J, L);
  const rel = releaseIdx(m);
  const c = applyReleases(kFull, rel);
  return { m, L, R, kFull, kc: c.k, recover: c.recover, kg: toGlobalStiffness(c.k, R) };
}

/* 模型：{ nodes:[{id,x,y,z}], members:[{id,n1,n2,E,G,A,Iy,Iz,J,roll?,pinStart?,pinEnd?}],
          supports:[{node, fixed:[ux,uy,uz,rx,ry,rz]（布林，或字串陣列如 ['ux','uy']）}] }
   載重：{ nodal:[{node,fx,fy,fz,mx,my,mz}] }（N、N·mm） */
function solveCore(model, loadList) {
  const errors = validateModel(model);
  if (errors.length) return { ok: false, errors, unstable: false };
  const nn = model.nodes.length, nd = 6 * nn;
  const idx = new Map(model.nodes.map((n, i) => [n.id, i]));

  /* 組裝全域勁度 */
  const K = Array.from({ length: nd }, () => new Float64Array(nd));
  const mems = model.members.map(m => buildMember(model, m));
  for (const mb of mems) {
    const i1 = idx.get(mb.m.n1), i2 = idx.get(mb.m.n2);
    const map = [];
    for (let d = 0; d < 6; d++) map.push(6 * i1 + d);
    for (let d = 0; d < 6; d++) map.push(6 * i2 + d);
    mb.map = map;
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) K[map[i]][map[j]] += mb.kg[i * 12 + j];
  }

  /* 載重向量（可多組載重，共用同一次勁度分解） */
  const Fs = [];
  for (const loads of loadList) {
    const F = new Float64Array(nd);
    for (const l of loads.nodal || []) {
      const i = idx.get(l.node);
      if (i === undefined) return { ok: false, errors: ['載重的節點不存在：' + l.node], unstable: false };
      F[6 * i] += l.fx || 0; F[6 * i + 1] += l.fy || 0; F[6 * i + 2] += l.fz || 0;
      F[6 * i + 3] += l.mx || 0; F[6 * i + 4] += l.my || 0; F[6 * i + 5] += l.mz || 0;
    }
    Fs.push(F);
  }

  /* 支承 */
  const fixed = new Uint8Array(nd);
  for (const s of model.supports || []) {
    const i = idx.get(s.node);
    const f = s.fixed || [1, 1, 1, 1, 1, 1];
    for (let d = 0; d < 6; d++) {
      const on = typeof f[0] === 'string' ? f.includes(DOF_NAMES[d]) : !!f[d];
      if (on) fixed[6 * i + d] = 1;
    }
  }

  /* 轉角自由度完全沒勁度（只接鉸接桿的節點）：自動鎖住，不算不穩定 */
  /* 平移與轉角的勁度量級不同（N/mm 與 N·mm/rad），分開比較 */
  let maxT = 0, maxR = 0;
  for (let i = 0; i < nd; i++) { if (i % 6 < 3) maxT = Math.max(maxT, K[i][i]); else maxR = Math.max(maxR, K[i][i]); }
  const scaleOf = i => (i % 6 < 3 ? maxT : maxR);
  const auto = [];
  for (let i = 0; i < nd; i++) {
    if (!fixed[i] && i % 6 >= 3 && K[i][i] <= 1e-12 * maxR) { fixed[i] = 2; auto.push(i); }
  }

  let free, nf, L, flagged, flaggedDofs;
  for (let pass = 0; ; pass++) {
  free = [];
  for (let i = 0; i < nd; i++) if (!fixed[i]) free.push(i);
  nf = free.length;

  /* 輕量 Cholesky（LLᵀ），遇到近零主元就標成「會自由移動」並略過 */
  L = Array.from({ length: nf }, () => new Float64Array(nf));
  flagged = new Uint8Array(nf);
  for (let i = 0; i < nf; i++) {
    const orig = K[free[i]][free[i]];
    for (let j = 0; j <= i; j++) {
      let s = K[free[i]][free[j]];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (!(s > TOL_PIVOT * orig) || orig <= 1e-12 * scaleOf(free[i])) { flagged[i] = 1; L[i][i] = 1; } else L[i][i] = Math.sqrt(s);
      } else if (flagged[j]) {
        L[i][j] = 0;
      } else {
        L[i][j] = s / L[j][j];
      }
    }
    if (flagged[i]) for (let j = 0; j < i; j++) L[i][j] = 0;
  }

  flaggedDofs = [];
  for (let i = 0; i < nf; i++) if (flagged[i]) flaggedDofs.push(free[i]);
  if (flaggedDofs.length) {
    const lockable = [];
    /* 找出整個機構（零模態）牽涉哪些節點：令被標記的自由度＝1，解其餘自由度的跟動量 */
    const moving = new Set(flaggedDofs.map(d => Math.floor(d / 6)));
    for (let fi = 0; fi < nf; fi++) {
      if (!flagged[fi]) continue;
      const yv = new Float64Array(nf), xv = new Float64Array(nf);
      for (let i = 0; i < nf; i++) {
        let s = flagged[i] ? 0 : -K[free[i]][free[fi]];
        for (let k = 0; k < i; k++) s -= L[i][k] * yv[k];
        yv[i] = s / L[i][i];
      }
      for (let i = nf - 1; i >= 0; i--) {
        let s = yv[i];
        for (let k = i + 1; k < nf; k++) s -= L[k][i] * xv[k];
        xv[i] = flagged[i] ? (i === fi ? 1 : 0) : s / L[i][i];
      }
      let transMove = false;
      for (let i = 0; i < nf; i++) if (free[i] % 6 < 3 && Math.abs(xv[i]) > 0.05 && Number.isFinite(xv[i])) { moving.add(Math.floor(free[i] / 6)); transMove = true; }
      if (!transMove && free[fi] % 6 >= 3) lockable.push(free[fi]);
    }
    /* 只有轉角、平移完全不動的零模態（例如兩端鉸接斜桿在切分點的軸向自轉）：無能量、不傳力，鎖住後重算 */
    if (pass < 20 && lockable.length === flaggedDofs.length) { for (const d of lockable) fixed[d] = 2; continue; }
    const nodes = [...moving].map(i => model.nodes[i].id);
    return {
      ok: false, unstable: true, unstableNodes: nodes,
      unstableDofs: flaggedDofs.map(d => ({ node: model.nodes[Math.floor(d / 6)].id, dof: DOF_NAMES[d % 6] })),
      message: '這個結構會變形倒塌，試著加斜撐'
    };
  }
  break;
  }

  return Fs.map(F => {
    /* 解 K u = F */
    const y = new Float64Array(nf), x = new Float64Array(nf);
    for (let i = 0; i < nf; i++) {
      let s = F[free[i]];
      for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
      y[i] = s / L[i][i];
    }
    for (let i = nf - 1; i >= 0; i--) {
      let s = y[i];
      for (let k = i + 1; k < nf; k++) s -= L[k][i] * x[k];
      x[i] = s / L[i][i];
    }
    const u = new Float64Array(nd);
    for (let i = 0; i < nf; i++) u[free[i]] = x[i];
    if (!u.every(Number.isFinite)) return { ok: false, unstable: true, unstableNodes: [], message: '這個結構會變形倒塌，試著加斜撐' };

    /* 反力 */
    const reactions = [];
    for (let i = 0; i < nd; i++) {
      if (fixed[i] === 1) {
        let s = -F[i];
        for (let j = 0; j < nd; j++) s += K[i][j] * u[j];
        reactions.push({ node: model.nodes[Math.floor(i / 6)].id, dof: DOF_NAMES[i % 6], value: s });
      }
    }

    /* 桿件端力（局部座標，作用在桿端上的力；N 以受拉為正） */
    const memberForces = mems.map(mb => {
      const ug = new Float64Array(12);
      for (let i = 0; i < 12; i++) ug[i] = u[mb.map[i]];
      const ul = toLocal(mb.R, ug);
      if (mb.recover) {
        const { keep, X } = mb.recover;
        const rel = releaseIdx(mb.m);
        for (let ib = 0; ib < rel.length; ib++) {
          let s = 0;
          for (let ia = 0; ia < keep.length; ia++) s -= X[ib][ia] * ul[keep[ia]];
          ul[rel[ib]] = s;
        }
      }
      const f = new Float64Array(12);
      for (let i = 0; i < 12; i++) { let s = 0; for (let j = 0; j < 12; j++) s += mb.kFull[i * 12 + j] * ul[j]; f[i] = s; }
      return {
        id: mb.m.id, length: mb.L,
        N: (f[6] - f[0]) / 2,
        end1: { N: -f[0], Vy: f[1], Vz: f[2], T: f[3], My: f[4], Mz: f[5] },
        end2: { N: f[6], Vy: f[7], Vz: f[8], T: f[9], My: f[10], Mz: f[11] },
        localDisp: Array.from(ul)
      };
    });

    const displacements = {};
    model.nodes.forEach((n, i) => {
      displacements[n.id] = { ux: u[6 * i], uy: u[6 * i + 1], uz: u[6 * i + 2], rx: u[6 * i + 3], ry: u[6 * i + 4], rz: u[6 * i + 5] };
    });
    return { ok: true, unstable: false, displacements, reactions, memberForces, autoRestrained: auto.length };
  });
}

/* 多組載重：只分解一次勁度，回傳每組載重的結果陣列（失敗時每組都是同一個失敗物件）。 */
export function solveMany(model, loadList) {
  const r = solveCore(model, loadList);
  return Array.isArray(r) ? r : loadList.map(() => r);
}

export function solve(model, loads = {}) {
  return solveMany(model, [loads])[0];
}

export { memberLength };
