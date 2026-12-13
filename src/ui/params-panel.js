/* 左側參數面板：整體、逐層尺寸、逐面斜撐、材料與接點。直接改 state.design，改完呼叫 onChange。 */
import { FACES, FACE_NAMES, BRACE_TYPES } from '../core/model.js';

const STOREY_LABEL = ['1 樓（底板→2F）', '2 樓（2F→3F）', '3 樓（3F→4F）', '4 樓（4F→RF）'];
const MAT = { wood: '木條', pasta: '義麵' };

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) e.append(c instanceof Node ? c : document.createTextNode(c));
  return e;
}
const select = (opts, value, onchange, label) => {
  const s = el('select', { 'aria-label': label, onchange: ev => onchange(ev.target.value) }, Object.entries(opts).map(([v, t]) => el('option', { value: v }, t)));
  s.value = value;
  return s;
};
const numInput = (value, min, max, step, onvalue, label) => {
  const i = el('input', { type: 'number', min, max, step, value, 'aria-label': label, inputmode: 'decimal' });
  i.addEventListener('input', () => {
    const v = parseFloat(i.value);
    if (Number.isFinite(v) && v >= min && v <= max) { i.classList.remove('bad'); onvalue(v); } else i.classList.add('bad');
  });
  return i;
};

export function createParamsPanel(root, state, onChange) {
  const d = () => state.design;
  const refs = { storeys: [], faces: [] };
  const fire = () => onChange();
  root.replaceChildren();

  /* 整體 */
  const shape = select({ square: '正方形', rect: '長方形' }, d().shape, v => { d().shape = v; if (v === 'square') d().storeys.forEach(s => { s.W = s.L; }); sync(); fire(); }, '俯視形狀');
  const mode = select({ edge: '靠邊縮', center: '置中縮' }, d().setback.mode, v => { d().setback.mode = v; sync(); fire(); }, '退縮方式');
  const corner = select({ FL: '左前', FR: '右前', BL: '左後', BR: '右後' }, d().setback.corner, v => { d().setback.corner = v; fire(); }, '靠哪一角');
  const cornerRow = el('label', { class: 'row' }, el('span', {}, '靠邊縮：靠哪一角'), corner);
  root.append(el('section', { class: 'card' },
    el('h2', {}, '整體'),
    el('label', { class: 'row' }, el('span', {}, '俯視形狀'), shape),
    el('label', { class: 'row' }, el('span', {}, '退縮方式'), mode),
    cornerRow));

  /* 材料與接點 */
  const mats = {};
  const matRows = [['column', '柱'], ['beam', '樑'], ['brace', '斜撐']].map(([g, name]) => {
    mats[g] = select(MAT, d().materials[g], v => { d().materials[g] = v; fire(); }, name + '材料');
    return el('label', { class: 'row' }, el('span', {}, name), mats[g]);
  });
  const joint = select({ rigid: '剛接（熱熔膠黏接，視為剛）', pin: '鉸接' }, d().joint, v => { d().joint = v; fire(); }, '接點');
  root.append(el('section', { class: 'card' }, el('h2', {}, '材料與接點'), matRows,
    el('label', { class: 'row' }, el('span', {}, '接點'), joint),
    el('div', { class: 'hint' }, '真實的熱熔膠接點介於剛接與鉸接之間；鉸接不加斜撐會變成機構。')));

  /* 全部斜撐一次設定（老師示範、快速試）：套到所有層、所有面 */
  const allSel = select(BRACE_TYPES, 'none', () => {}, '全部斜撐型式');
  const applyAll = el('button', { type: 'button', onclick: () => {
    const t = allSel.value;
    d().faces.forEach(fc => FACES.forEach(f => { fc[f] = t === 'single' ? { type: t, dir: '/' } : { type: t }; }));
    sync(); fire();
  } }, '套用到所有層、所有面');
  root.append(el('section', { class: 'card' }, el('h2', {}, '斜撐一次設定'), el('div', { class: 'row' }, allSel, applyAll)));

  /* 逐層 */
  for (let i = 3; i >= 0; i--) {
    const r = {};
    const area = el('span', { class: 'area' });
    const sum = el('span', { class: 'bsum' }); const dims = el('span', { class: 'dims' });
    r.h = numInput(d().storeys[i].h, 3, 40, 0.5, v => { d().storeys[i].h = v; fire(); }, `${STOREY_LABEL[i]} 層高 cm`);
    r.L = numInput(d().storeys[i].L, 2, 30, 0.1, v => { d().storeys[i].L = v; if (d().shape === 'square') d().storeys[i].W = v; sync(); fire(); }, `${STOREY_LABEL[i]} 樓板長 cm`);
    r.W = numInput(d().storeys[i].W, 2, 30, 0.1, v => { d().storeys[i].W = v; fire(); }, `${STOREY_LABEL[i]} 樓板寬 cm`);
    r.area = area; r.sum = sum; r.dims = dims;
    const faces = {};
    const faceRows = FACES.map(f => {
      const type = select(BRACE_TYPES, d().faces[i][f].type, v => {
        const sp = { type: v };
        if (v === 'single') sp.dir = '/';
        d().faces[i][f] = sp; sync(); fire();
      }, `${STOREY_LABEL[i]} ${FACE_NAMES[f]}面斜撐`);
      const dir = select({ '/': '／ 左下→右上', '\\': '＼ 左上→右下' }, d().faces[i][f].dir || '/', v => { d().faces[i][f].dir = v; fire(); }, '單斜方向');
      const foot = numInput(d().faces[i][f].foot ?? '', 0.1, 15, 0.1, v => { d().faces[i][f].foot = v; fire(); }, '邊撐腳距 cm');
      foot.placeholder = '腳距 cm';
      faces[f] = { type, dir, foot };
      return el('div', { class: 'face' }, el('span', { class: 'fname' }, FACE_NAMES[f]), type, dir, foot);
    });
    r.faces = faces;
    refs.storeys[i] = r;
    root.append(el('details', { class: 'card storey', ...(i === 0 ? { open: 'open' } : {}) },
      el('summary', {}, el('h2', {}, STOREY_LABEL[i]), el('span', { class: 'sumline' }, dims, ' ｜ ', sum)),
      el('div', { class: 'row3' },
        el('label', {}, '層高 cm', r.h),
        el('label', {}, '長 cm', r.L),
        el('label', {}, '寬 cm', r.W)),
      el('div', { class: 'faces' }, el('div', { class: 'ftitle' }, '各面斜撐（從外面看）'), el('div', { class: 'facegrid' }, faceRows))));
  }

  function sync() {
    const dd = d();
    shape.value = dd.shape; mode.value = dd.setback.mode; corner.value = dd.setback.corner;
    cornerRow.style.display = dd.setback.mode === 'edge' ? '' : 'none';
    dd.storeys.forEach((s, i) => {
      const r = refs.storeys[i];
      for (const k of ['h', 'L', 'W']) if (document.activeElement !== r[k]) { r[k].value = s[k]; r[k].classList.remove('bad'); }
      r.W.disabled = dd.shape === 'square';
      r.area.textContent = (Math.round(s.L * s.W * 100) / 100) + ' cm²';
      r.dims.textContent = `高 ${s.h}｜${s.L}×${s.W} cm`;
      const used = FACES.filter(f => dd.faces[i][f].type !== 'none');
      r.sum.textContent = used.length ? '斜撐 ' + used.map(f => FACE_NAMES[f] + BRACE_TYPES[dd.faces[i][f].type]).join('、') : '無斜撐';
      for (const f of FACES) {
        const sp = dd.faces[i][f], x = r.faces[f];
        x.type.value = sp.type;
        x.dir.style.display = sp.type === 'single' ? '' : 'none';
        x.dir.value = sp.dir || '/';
        x.foot.style.display = sp.type === 'side' ? '' : 'none';
        if (document.activeElement !== x.foot) x.foot.value = sp.foot ?? '';
      }
    });
    for (const g of Object.keys(mats)) mats[g].value = dd.materials[g];
    joint.value = dd.joint;
  }
  /* 一次只展開一層（手風琴），避免左欄過長 */
  const storeyCards = [...root.querySelectorAll('details.storey')];
  storeyCards.forEach(c => c.addEventListener('toggle', () => { if (c.open) storeyCards.forEach(o => { if (o !== c) o.open = false; }); }));
  sync();
  return { sync };
}
