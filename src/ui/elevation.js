/* 立面圖：每層畫出該面的柱、頂樑、斜撐（真實斷面寬），標示層高、淨空寬 Xi、淨空率、門洞。
   buildElevation 只產生資料（可在 node 測試）；elevationSvg 把資料畫成 SVG 字串。長度單位 mm。 */
import { MATERIALS } from '../config/materials.js';
import { RULES } from '../config/rules.js';
import { faceFrame } from '../core/generator.js';
import { sectionWidth, FACE_NAMES } from '../core/model.js';
import { clearRatio, findOpening } from '../core/opening.js';

/* 畫面水平座標 s：從該面外面看，右邊為正。 */
export const screenS = (face, x, y) => ({ front: x, right: y, back: -x, left: -y })[face];

export function buildElevation(structure, face, { materials = MATERIALS, rules = RULES, highlight = [] } = {}) {
  const dc = structure.layout.dc;
  const items = [];
  const storeys = [];
  let sMin = Infinity, sMax = -Infinity;
  const zTop = structure.layout.storeys.at(-1).z1;
  for (const s of structure.layout.storeys) {
    const f = faceFrame(s.center, face);
    const p0 = f.at(0), s0 = screenS(face, p0[0], p0[1]);
    const s1 = s0 + f.len;
    sMin = Math.min(sMin, s0 - dc / 2); sMax = Math.max(sMax, s1 + dc / 2);
    const lim = s.k === 1 ? rules.clearMin1F : rules.clearMin;
    const cr = clearRatio(structure, s.k, face, { materials });
    const door = findOpening(structure, s.k, face, { w: rules.doorW * 10, h: rules.doorH * 10, materials });
    const hl = highlight.some(l => (l.type === 'storey' && l.k === s.k) || (l.type === 'face' && l.k === s.k && l.face === face));
    const hlStorey = highlight.some(l => l.type === 'storey' && l.k === s.k);
    const hlFace = highlight.some(l => l.type === 'face' && l.k === s.k && l.face === face);
    const st = { k: s.k, s0, s1, z0: s.z0, z1: s.z1, h: s.h, ratio: cr.ratio, ratioOk: cr.ratio > lim, limit: lim, gaps: [], gapZ: cr.z, door, hl, hlStorey, hlFace };
    /* gaps 以外緣座標（0＝外緣左端）給出；轉成 s 座標：外緣左端 s＝s0 − dc/2 */
    st.gaps = cr.gaps.map(([a, b]) => [s0 - dc / 2 + a, s0 - dc / 2 + b]);
    st.door.h = rules.doorH * 10;
    st.doorS = door.found ? [s0 - dc / 2 + door.u0, s0 - dc / 2 + door.u1] : null;
    storeys.push(st);
    items.push({ type: 'col', s: s0, z0: s.z0, z1: s.z1, w: dc, k: s.k });
    items.push({ type: 'col', s: s1, z0: s.z0, z1: s.z1, w: dc, k: s.k });
    items.push({ type: 'beam', s0, s1, z: s.z1, w: sectionWidth(materials[structure.pieces.find(p => p.group === 'beam')?.material || 'wood']), k: s.k });
    for (const m of structure.model.members) {
      if (m.group !== 'brace' || m.storey !== s.k || m.face !== face) continue;
      const a = structure.model.nodes.find(n => n.id === m.n1), b = structure.model.nodes.find(n => n.id === m.n2);
      items.push({ type: 'brace', s1: screenS(face, a.x, a.y), z1: a.z, s2: screenS(face, b.x, b.y), z2: b.z, w: sectionWidth(materials[m.material]), k: s.k });
    }
  }
  return { face, name: FACE_NAMES[face], sMin, sMax, zTop, dc, items, storeys };
}

const f1 = v => (Math.round(v * 10) / 10).toString();
const cm = mm => f1(mm / 10);

export function elevationSvg(e) {
  const mL = 95, mR = 150, mT = 18, mB = 22;
  const W = e.sMax - e.sMin + mL + mR, H = e.zTop + mT + mB;
  const X = s => s - e.sMin + mL, Y = z => e.zTop - z + mT;
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(W)} ${f1(H)}" class="elev" role="img" aria-label="${e.name}面立面圖">`);
  o.push(`<rect x="${X(e.sMin) - 6}" y="${Y(0)}" width="${f1(e.sMax - e.sMin + 12)}" height="4" class="ground"/>`);
  for (const st of e.storeys) {
    const cls = st.hlStorey ? ' hl' : '';
    o.push(`<rect x="${f1(X(e.sMin) - 40)}" y="${f1(Y(st.z1))}" width="${f1(e.sMax - e.sMin + 80 + mR - 40)}" height="${f1(st.h)}" class="band${cls}"/>`);
  }
  for (const it of e.items) {
    if (it.type === 'col') o.push(`<rect x="${f1(X(it.s - it.w / 2))}" y="${f1(Y(it.z1))}" width="${f1(it.w)}" height="${f1(it.z1 - it.z0)}" class="m col"/>`);
    if (it.type === 'beam') o.push(`<rect x="${f1(X(it.s0 - 0))}" y="${f1(Y(it.z + it.w / 2))}" width="${f1(it.s1 - it.s0)}" height="${f1(it.w)}" class="m beam"/>`);
    if (it.type === 'brace') o.push(`<line x1="${f1(X(it.s1))}" y1="${f1(Y(it.z1))}" x2="${f1(X(it.s2))}" y2="${f1(Y(it.z2))}" stroke-width="${f1(it.w)}" class="m brace"/>`);
  }
  for (const st of e.storeys) {
    /* 層高標註 */
    const xh = X(e.sMin) - 36;
    o.push(`<line x1="${f1(xh)}" y1="${f1(Y(st.z0))}" x2="${f1(xh)}" y2="${f1(Y(st.z1))}" class="dim"/>`);
    o.push(`<text x="${f1(xh - 4)}" y="${f1(Y((st.z0 + st.z1) / 2))}" class="lbl" text-anchor="end" dominant-baseline="middle">${st.k} 樓 層高 ${cm(st.h)} cm</text>`);
    /* 淨空寬 Xi（最窄高度處） */
    const zy = Y(st.z0 + st.gapZ);
    st.gaps.filter(([a, b]) => b - a >= 2).forEach(([a, b], i) => {
      o.push(`<line x1="${f1(X(a))}" y1="${f1(zy)}" x2="${f1(X(b))}" y2="${f1(zy)}" class="xi"/>`);
      if (b - a > 6) o.push(`<text x="${f1(X((a + b) / 2))}" y="${f1(zy - 2)}" class="xit" text-anchor="middle">X${i + 1}=${cm(b - a)}</text>`);
    });
    /* 門洞 */
    if (st.doorS) o.push(`<rect x="${f1(X(st.doorS[0]))}" y="${f1(Y(st.z0 + st.door.h))}" width="${f1(st.doorS[1] - st.doorS[0])}" height="${f1(st.door.h)}" class="door"/>`);
    /* 淨空率 */
    const xr = X(e.sMax) + 8;
    o.push(`<text x="${f1(xr)}" y="${f1(Y((st.z0 + st.z1) / 2) - 4)}" class="lbl ${st.ratioOk ? 'ok' : 'bad'}">淨空率 ${f1(st.ratio)}% ${st.ratioOk ? '✓' : '✗'}</text>`);
    o.push(`<text x="${f1(xr)}" y="${f1(Y((st.z0 + st.z1) / 2) + 9)}" class="lbl sub">需 > ${st.limit}%；${st.door.found ? '有門洞' : '無門洞'}</text>`);
    if (st.hlFace) o.push(`<rect x="${f1(X(st.s0 - e.dc / 2))}" y="${f1(Y(st.z1))}" width="${f1(st.s1 - st.s0 + e.dc)}" height="${f1(st.h)}" class="hlbox"/>`);
  }
  o.push('</svg>');
  return o.join('');
}
