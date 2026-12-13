/* 俯視圖：各層外緣、柱、樑（含轉換樑）、投影包絡與尺寸。buildPlan 為純資料。長度 mm；畫面上方＝後（+Y）。 */
import { MATERIALS } from '../config/materials.js';
import { RULES } from '../config/rules.js';

export function buildPlan(structure, design, { rules = RULES, highlight = [] } = {}) {
  const lay = structure.layout.storeys;
  const env = {
    x0: Math.min(...lay.map(s => s.outer.x0)), x1: Math.max(...lay.map(s => s.outer.x1)),
    y0: Math.min(...lay.map(s => s.outer.y0)), y1: Math.max(...lay.map(s => s.outer.y1))
  };
  const storeys = lay.map(s => ({
    k: s.k, outer: s.outer, center: s.center,
    area: design.storeys[s.k - 1].L * design.storeys[s.k - 1].W,
    hl: highlight.some(l => (l.type === 'storey' || l.type === 'face') && l.k === s.k)
  }));
  const beams = structure.pieces.filter(p => p.group === 'beam').map(p => ({ k: p.storey, kind: p.kind, a: [p.a[0], p.a[1]], b: [p.b[0], p.b[1]] }));
  const cols = structure.pieces.filter(p => p.group === 'column').map(p => ({ k: p.storey, x: p.a[0], y: p.a[1] }));
  return { env, storeys, beams, cols, dc: structure.layout.dc, projW: (env.x1 - env.x0) / 10, projD: (env.y1 - env.y0) / 10, limit: rules.projMax };
}

const f1 = v => (Math.round(v * 10) / 10).toString();
export function planSvg(p) {
  const m = 34;
  const W = p.env.x1 - p.env.x0 + 2 * m + 60, H = p.env.y1 - p.env.y0 + 2 * m + 62;
  const X = x => x - p.env.x0 + m, Y = y => p.env.y1 - y + m;
  const o = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(W)} ${f1(H)}" class="elev plan" role="img" aria-label="俯視圖">`];
  const shades = ['p1', 'p2', 'p3', 'p4'];
  for (const s of p.storeys.slice().reverse()) {
    o.push(`<rect x="${f1(X(s.outer.x0))}" y="${f1(Y(s.outer.y1))}" width="${f1(s.outer.x1 - s.outer.x0)}" height="${f1(s.outer.y1 - s.outer.y0)}" class="slab ${shades[s.k - 1]}${s.hl ? ' hl' : ''}"/>`);
  }
  for (const b of p.beams) o.push(`<line x1="${f1(X(b.a[0]))}" y1="${f1(Y(b.a[1]))}" x2="${f1(X(b.b[0]))}" y2="${f1(Y(b.b[1]))}" class="pbeam ${b.kind}"/>`);
  for (const c of p.cols) o.push(`<rect x="${f1(X(c.x - p.dc / 2))}" y="${f1(Y(c.y + p.dc / 2))}" width="${f1(p.dc)}" height="${f1(p.dc)}" class="pcol"/>`);
  o.push(`<rect x="${f1(X(p.env.x0))}" y="${f1(Y(p.env.y1))}" width="${f1(p.env.x1 - p.env.x0)}" height="${f1(p.env.y1 - p.env.y0)}" class="env"/>`);
  o.push(`<text x="${f1(X((p.env.x0 + p.env.x1) / 2))}" y="${f1(Y(p.env.y0) + 16)}" text-anchor="middle" class="lbl">投影寬 ${f1(p.projW)} cm</text>`);
  o.push(`<text x="${f1(X(p.env.x1) + 10)}" y="${f1(Y((p.env.y0 + p.env.y1) / 2))}" class="lbl">深 ${f1(p.projD)} cm</text>`);
  const legend = p.storeys.map(s => `${['2F', '3F', '4F', 'RF'][s.k - 1]} 樓板 ${f1((s.outer.x1 - s.outer.x0) / 10)}×${f1((s.outer.y1 - s.outer.y0) / 10)} = ${f1(s.area)} cm²`);
  legend.forEach((t, i) => o.push(`<text x="${f1(m)}" y="${f1(Y(p.env.y0) + 28 + i * 8)}" class="lbl sub">${t}</text>`));
  o.push(`<text x="${f1(W - 8)}" y="12" text-anchor="end" class="lbl sub">上＝後　下＝前</text>`);
  o.push('</svg>');
  return o.join('');
}
