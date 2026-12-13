/* 參數 → 結構模型（節點、桿件）。設計輸入 cm；輸出 mm（求解器單位）。
   座標：X 向右、Y 向後、Z 向上。樓層 k（1…4）＝第 k 段柱：1 樓＝底板→2F、…、4 樓＝4F→RF。
   樓層 k 的柱在 F_k 四角，頂部（層 k 樓板）有一圈 F_k 周邊樑；樓層 k+1 的柱腳若不在下層柱頂，
   就落在下層樓板樑上（必要時自動加 Y 向「轉換樑」）。 */
import { MATERIALS } from '../config/materials.js';
import { sectionOf, sectionWidth, FACES } from './model.js';

const TOL = 1e-3;
const near = (a, b, t = TOL) => Math.abs(a - b) <= t;
const r3 = v => Math.round(v * 1000) / 1000;

/* 各樓層位置：外緣矩形 outer、柱中心線矩形 center、z0／z1（mm）。 */
export function layout(design, materials = MATERIALS) {
  const dc = sectionWidth(materials[design.materials.column]);
  const out = [];
  let z = 0;
  design.storeys.forEach((s, i) => {
    const L = s.L * 10, W = s.W * 10;
    let x0 = 0, y0 = 0;
    if (i > 0) {
      const p = out[i - 1].outer;
      if (design.setback.mode === 'center') {
        x0 = (p.x0 + p.x1) / 2 - L / 2; y0 = (p.y0 + p.y1) / 2 - W / 2;
      } else {
        const c = design.setback.corner || 'FL';
        x0 = c.endsWith('R') ? p.x1 - L : p.x0;
        y0 = c.startsWith('B') ? p.y1 - W : p.y0;
      }
    }
    const outer = { x0, y0, x1: x0 + L, y1: y0 + W };
    const center = { x0: x0 + dc / 2, y0: y0 + dc / 2, x1: x0 + L - dc / 2, y1: y0 + W - dc / 2 };
    out.push({ k: i + 1, h: s.h * 10, z0: z, z1: z + s.h * 10, outer, center });
    z += s.h * 10;
  });
  return { dc, storeys: out };
}

/* 立面座標：u 沿面由「從外面看的左端」到右端。回傳 (u → x,y) 的對應與面長。 */
export function faceFrame(center, face) {
  const { x0, y0, x1, y1 } = center;
  switch (face) {
    case 'front': return { len: x1 - x0, at: u => [x0 + u, y0], inv: (x, y) => x - x0 };
    case 'right': return { len: y1 - y0, at: u => [x1, y0 + u], inv: (x, y) => y - y0 };
    case 'back': return { len: x1 - x0, at: u => [x1 - u, y1], inv: (x, y) => x1 - x };
    case 'left': return { len: y1 - y0, at: u => [x0, y1 - u], inv: (x, y) => y1 - y };
    default: throw new Error('未知的面：' + face);
  }
}

/* 一種斜撐型式 → 線段清單，端點為 (u, t)，t＝0 樓層底、1 樓層頂；u 單位 mm。 */
export function braceLines(spec, len, h) {
  const type = spec?.type || 'none';
  const half = len / 2;
  switch (type) {
    case 'none': return [];
    case 'single': return spec.dir === '\\' ? [[[len, 0], [0, 1]]] : [[[0, 0], [len, 1]]];
    case 'X': return [[[0, 0], [len, 1]], [[len, 0], [0, 1]]];
    case 'V': return [[[0, 1], [half, 0]], [[len, 1], [half, 0]]];
    case 'invV': return [[[0, 0], [half, 1]], [[len, 0], [half, 1]]];
    case 'side': {
      const maxS = Math.max(half - 1, 0);
      let s = spec.foot != null ? spec.foot * 10 : len / 4;
      s = Math.min(Math.max(s, 0.5), maxS);
      return [[[0, 1], [s, 0]], [[len, 1], [len - s, 0]]];
    }
    default: throw new Error('未知的斜撐型式：' + type);
  }
}

export function generate(design, materials = MATERIALS) {
  const lay = layout(design, materials);
  const warnings = [];
  for (const s of lay.storeys) {
    if (s.center.x1 - s.center.x0 <= 1e-6 || s.center.y1 - s.center.y0 <= 1e-6) {
      warnings.push({ type: 'tooSmall', storey: s.k, text: `${s.k} 樓的長或寬比柱子的斷面還小，無法產生結構` });
    }
  }
  const pieces = []; /* 一根實體木條／義麵（分割前） */
  const addPiece = (group, a, b, extra = {}) => {
    const mat = design.materials[group];
    const p = { id: 'p' + (pieces.length + 1), group, material: mat, a, b, ...extra };
    p.length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    pieces.push(p);
    return p;
  };
  const extraPoints = [];

  /* 柱、周邊樑 */
  const corners = c => [[c.x0, c.y0], [c.x1, c.y0], [c.x1, c.y1], [c.x0, c.y1]];
  for (const s of lay.storeys) {
    for (const [x, y] of corners(s.center)) addPiece('column', [x, y, s.z0], [x, y, s.z1], { storey: s.k });
    const q = corners(s.center);
    for (let i = 0; i < 4; i++) {
      const [xa, ya] = q[i], [xb, yb] = q[(i + 1) % 4];
      addPiece('beam', [xa, ya, s.z1], [xb, yb, s.z1], { storey: s.k, kind: 'perimeter' });
    }
  }

  /* 轉換樑與柱腳是否落在樑上 */
  const beamsAt = z => pieces.filter(p => p.group === 'beam' && near(p.a[2], z) && near(p.b[2], z));
  const onPiece = (p, x, y, z) => {
    const [ax, ay, az] = p.a, [bx, by, bz] = p.b;
    const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz;
    const t = ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / L2;
    if (t < -1e-9 || t > 1 + 1e-9) return false;
    return Math.hypot(ax + t * dx - x, ay + t * dy - y, az + t * dz - z) <= TOL;
  };
  for (let k = 1; k < lay.storeys.length; k++) {
    const lo = lay.storeys[k - 1], up = lay.storeys[k];
    const z = lo.z1;
    const o = lo.center;
    const xs = [...new Set(corners(up.center).map(([x]) => r3(x)))];
    for (const x of xs) {
      const onEdge = near(x, o.x0) || near(x, o.x1);
      const inside = x > o.x0 - TOL && x < o.x1 + TOL;
      if (!onEdge && inside) addPiece('beam', [x, o.y0, z], [x, o.y1, z], { storey: k, kind: 'transfer' });
    }
    const lowerOuter = lo.outer, upperOuter = up.outer;
    if (upperOuter.x0 < lowerOuter.x0 - TOL || upperOuter.x1 > lowerOuter.x1 + TOL ||
        upperOuter.y0 < lowerOuter.y0 - TOL || upperOuter.y1 > lowerOuter.y1 + TOL) {
      warnings.push({ type: 'overhang', storey: k + 1, text: `${k + 1} 樓超出 ${k} 樓樓板（出挑），柱腳沒有下層樑可以支撐` });
    }
    for (const [x, y] of corners(up.center)) {
      const ok = pieces.some(p => p.group === 'beam' && near(p.a[2], z) && near(p.b[2], z) && onPiece(p, x, y, z));
      if (!ok) warnings.push({ type: 'floating', storey: k + 1, at: [x, y, z], text: `${k + 1} 樓的柱腳沒有落在 ${k} 樓樓板的樑上` });
    }
  }

  /* 斜撐 */
  const coveredBy = (z, u0pt, u1pt) => {
    /* 檢查 (u0pt→u1pt) 的軸向線段是否被同高度的樑完全覆蓋 */
    const horiz = near(u0pt[1], u1pt[1]);
    const line = horiz ? u0pt[1] : u0pt[0];
    const lo = Math.min(horiz ? u0pt[0] : u0pt[1], horiz ? u1pt[0] : u1pt[1]);
    const hi = Math.max(horiz ? u0pt[0] : u0pt[1], horiz ? u1pt[0] : u1pt[1]);
    const iv = [];
    for (const p of beamsAt(z)) {
      const ph = near(p.a[1], p.b[1]), pv = near(p.a[0], p.b[0]);
      if (horiz && ph && near(p.a[1], line)) iv.push([Math.min(p.a[0], p.b[0]), Math.max(p.a[0], p.b[0])]);
      if (!horiz && pv && near(p.a[0], line)) iv.push([Math.min(p.a[1], p.b[1]), Math.max(p.a[1], p.b[1])]);
    }
    iv.sort((a, b) => a[0] - b[0]);
    let cur = lo;
    for (const [a, b] of iv) { if (a <= cur + TOL) cur = Math.max(cur, b); }
    return cur >= hi - TOL;
  };
  for (const s of lay.storeys) {
    const fr = design.faces?.[s.k - 1];
    if (!fr) continue;
    for (const face of FACES) {
      const spec = fr[face];
      const f = faceFrame(s.center, face);
      const lines = braceLines(spec, f.len, s.h);
      if (!lines.length) continue;
      const pt = (u, t) => { const [x, y] = f.at(u); return [x, y, s.z0 + t * s.h]; };
      for (const [[u1, t1], [u2, t2]] of lines) addPiece('brace', pt(u1, t1), pt(u2, t2), { storey: s.k, face, type: spec.type });
      if (spec.type === 'X') extraPoints.push(pt(f.len / 2, 0.5));
      /* V、邊撐的腳要落在樓板樑上（1 樓腳在底板，不用樑）；沒有樑就補這一面的底樑 */
      if ((spec.type === 'V' || spec.type === 'side') && s.k > 1) {
        const [x0, y0] = f.at(0), [x1, y1] = f.at(f.len);
        if (!coveredBy(s.z0, [x0, y0], [x1, y1])) {
          addPiece('beam', [x0, y0, s.z0], [x1, y1, s.z0], { storey: s.k - 1, kind: 'face-base', face });
        }
      }
    }
  }

  /* 節點與分割 */
  const nodes = [], nodeIdx = new Map();
  const nodeAt = (x, y, z) => {
    const key = r3(x) + '|' + r3(y) + '|' + r3(z);
    if (!nodeIdx.has(key)) {
      const id = 'N' + (nodes.length + 1);
      nodeIdx.set(key, id);
      nodes.push({ id, x: r3(x), y: r3(y), z: r3(z) });
    }
    return nodeIdx.get(key);
  };
  const pts = [];
  for (const p of pieces) { pts.push(p.a, p.b); }
  for (const p of extraPoints) pts.push(p);
  for (const p of pts) nodeAt(p[0], p[1], p[2]);

  const members = [];
  const joint = design.joint === 'pin';
  for (const p of pieces) {
    const [ax, ay, az] = p.a, [bx, by, bz] = p.b;
    const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz;
    const cuts = [0, 1];
    for (const q of pts) {
      const t = ((q[0] - ax) * dx + (q[1] - ay) * dy + (q[2] - az) * dz) / L2;
      if (t <= 1e-9 || t >= 1 - 1e-9) continue;
      if (Math.hypot(ax + t * dx - q[0], ay + t * dy - q[1], az + t * dz - q[2]) <= TOL) cuts.push(t);
    }
    cuts.sort((a, b) => a - b);
    const uniq = cuts.filter((t, i) => i === 0 || t - cuts[i - 1] > 1e-9);
    const sec = sectionOf(materials[p.material]);
    for (let i = 0; i + 1 < uniq.length; i++) {
      const t1 = uniq[i], t2 = uniq[i + 1];
      const n1 = nodeAt(ax + t1 * dx, ay + t1 * dy, az + t1 * dz);
      const n2 = nodeAt(ax + t2 * dx, ay + t2 * dy, az + t2 * dz);
      if (n1 === n2) continue; /* 兩端量化後同一點（尺寸差小於 0.001 mm）：不是真的桿件，略過 */
      members.push({
        id: 'M' + (members.length + 1), n1, n2, ...sec,
        pinStart: joint && i === 0, pinEnd: joint && i === uniq.length - 2,
        group: p.group, storey: p.storey, face: p.face, pieceId: p.id, material: p.material,
        length: p.length * (t2 - t1)
      });
    }
  }
  /* 底板：z＝0 的節點全部固定 */
  const supports = nodes.filter(n => near(n.z, 0)).map(n => ({ node: n.id, fixed: [1, 1, 1, 1, 1, 1] }));
  return { model: { nodes, members, supports }, layout: lay, pieces, warnings };
}
