/* 求解器用的基本資料結構：斷面、長度、驗證。內部單位：mm、N、MPa。
   （階段 2 起會再加入建築模型相關函式。） */

/* 矩形斷面：w 沿構件局部 y 軸，t 沿局部 z 軸。 */
export function rectSection(w, t) {
  const a = Math.max(w, t), b = Math.min(w, t);
  const J = a * b ** 3 * (1 / 3 - 0.21 * (b / a) * (1 - b ** 4 / (12 * a ** 4)));
  return {
    A: w * t,
    Iz: t * w ** 3 / 12, /* 繞局部 z 軸彎曲（位移在局部 y 方向） */
    Iy: w * t ** 3 / 12, /* 繞局部 y 軸彎曲（位移在局部 z 方向） */
    J,
    Sy: w * t ** 2 / 6,
    Sz: t * w ** 2 / 6
  };
}

export function roundSection(d) {
  const I = Math.PI * d ** 4 / 64;
  return { A: Math.PI * d * d / 4, Iy: I, Iz: I, J: 2 * I, Sy: I / (d / 2), Sz: I / (d / 2) };
}

export function memberLength(model, m) {
  const a = nodeOf(model, m.n1), b = nodeOf(model, m.n2);
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function nodeOf(model, id) {
  return model.nodes.find(n => n.id === id);
}

/* 回傳錯誤文字陣列（空陣列＝可以分析）。 */
export function validateModel(model) {
  const errs = [];
  const ids = new Set();
  for (const n of model.nodes) {
    if (ids.has(n.id)) errs.push('節點編號重複：' + n.id);
    ids.add(n.id);
    if (![n.x, n.y, n.z].every(Number.isFinite)) errs.push('節點座標不是數字：' + n.id);
  }
  const mids = new Set();
  for (const m of model.members) {
    if (mids.has(m.id)) errs.push('桿件編號重複：' + m.id);
    mids.add(m.id);
    if (!ids.has(m.n1) || !ids.has(m.n2)) { errs.push('桿件 ' + m.id + ' 的節點不存在'); continue; }
    if (m.n1 === m.n2 || memberLength(model, m) < 1e-9) errs.push('桿件 ' + m.id + ' 長度為 0');
    for (const k of ['E', 'G', 'A', 'Iy', 'Iz', 'J']) {
      if (!(m[k] > 0)) errs.push('桿件 ' + m.id + ' 的 ' + k + ' 必須大於 0');
    }
  }
  for (const s of model.supports || []) {
    if (!ids.has(s.node)) errs.push('支承的節點不存在：' + s.node);
  }
  return errs;
}

/* ---- 階段 2 新增 ---- */

/* 材料 → 求解器用的斷面與彈性常數（mm、MPa）。 */
export function sectionOf(mat) {
  const s = mat.section;
  const sec = s.type === 'round' ? roundSection(s.d) : rectSection(s.w, s.t);
  return { E: mat.E, G: mat.E / (2 * (1 + (mat.nu ?? 0.3))), ...sec };
}

/* 斷面在立面內的寬度（mm）：矩形取 w、圓形取 d。用於淨空率與柱位置。 */
export function sectionWidth(mat) {
  return mat.section.type === 'round' ? mat.section.d : mat.section.w;
}

export const FACES = ['front', 'right', 'back', 'left'];
export const FACE_NAMES = { front: '前', right: '右', back: '後', left: '左' };
export const BRACE_TYPES = { none: '無', single: '單斜', X: 'X', V: 'V', invV: '倒 V', side: '邊撐' };

/* 預設設計（全部通過 ①–⑨ 的無斜撐範例）。長度 cm，L 沿 X、W 沿 Y，皆為外緣尺寸。 */
export function defaultDesign() {
  const none = () => ({ front: { type: 'none' }, right: { type: 'none' }, back: { type: 'none' }, left: { type: 'none' } });
  return {
    shape: 'square',
    setback: { mode: 'edge', corner: 'FL' }, /* corner：FL 左前、FR 右前、BL 左後、BR 右後 */
    storeys: [
      { h: 14, L: 10.8, W: 10.8 },
      { h: 11, L: 10.8, W: 10.8 },
      { h: 11, L: 9.6, W: 9.6 },
      { h: 11, L: 8.6, W: 8.6 }
    ],
    faces: [none(), none(), none(), none()],
    materials: { column: 'wood', beam: 'wood', brace: 'wood' },
    joint: 'rigid'
  };
}

/* 把任意物件整理成合法設計（夾住範圍、補預設）。用於介面輸入與存讀檔。 */
export function sanitizeDesign(o) {
  const d = defaultDesign();
  if (!o || typeof o !== 'object') return d;
  const num = (v, lo, hi, def) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : def;
  const oneOf = (v, list, def) => (list.includes(v) ? v : def);
  d.shape = oneOf(o.shape, ['square', 'rect'], d.shape);
  d.setback = {
    mode: oneOf(o.setback?.mode, ['edge', 'center'], d.setback.mode),
    corner: oneOf(o.setback?.corner, ['FL', 'FR', 'BL', 'BR'], d.setback.corner)
  };
  d.storeys = d.storeys.map((def, i) => {
    const s = Array.isArray(o.storeys) ? o.storeys[i] || {} : {};
    const L = num(s.L, 2, 30, def.L);
    return { h: num(s.h, 3, 40, def.h), L, W: d.shape === 'square' ? L : num(s.W, 2, 30, def.W) };
  });
  d.faces = d.faces.map((def, i) => {
    const out = {};
    for (const f of FACES) {
      const sp = (Array.isArray(o.faces) && o.faces[i] && o.faces[i][f]) || {};
      const e = { type: oneOf(sp.type, Object.keys(BRACE_TYPES), 'none') };
      if (e.type === 'single') e.dir = oneOf(sp.dir, ['/', '\\'], '/');
      if (e.type === 'side') e.foot = num(sp.foot, 0.1, 15, undefined);
      out[f] = e;
    }
    return out;
  });
  d.materials = {};
  for (const g of ['column', 'beam', 'brace']) d.materials[g] = oneOf(o.materials?.[g], ['wood', 'pasta'], 'wood');
  d.joint = oneOf(o.joint, ['rigid', 'pin'], 'rigid');
  return d;
}
