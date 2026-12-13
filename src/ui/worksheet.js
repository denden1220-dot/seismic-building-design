/* 學習單輸出：buildWorksheet 只整理資料（可在 node 測試）；worksheetHtml 產生 HTML；worksheetTsv 產生可貼 Excel 的表格。
   章節與欄位順序對照 w3 結構設計.docx：界定問題→蒐集資訊→發展方案→預測分析→測試修正→最佳化。 */
import { FACES, FACE_NAMES } from '../core/model.js';
import { clearRatio } from '../core/opening.js';
import { evaluateAt, levelC } from '../core/analysis.js';
import { lvLabel, sampleNote } from './results.js';

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const r1 = v => Math.round(v * 10) / 10;
const r2 = v => Math.round(v * 100) / 100;
const GROUP = { column: '柱', beam: '樑', brace: '斜撐' };
const SETBACK_CORNER = { FL: '左前角', FR: '右前角', BL: '左後角', BR: '右後角' };

export function buildWorksheet({ design, structure, rules, usage, plan, A, scans, level, materials, ruleCfg, analysisCfg }) {
  const stock = materials.stock;
  const goal = {
    floors: ruleCfg.floors, massG: analysisCfg.floorMassG, targets: analysisCfg.targets,
    stock: { wood: stock.wood, pasta: stock.pasta, glue: stock.glue }
  };
  const overall = {
    shape: design.shape === 'square' ? '正方形' : '長方形',
    setback: design.setback.mode === 'center' ? '置中縮' : `靠邊縮（靠${SETBACK_CORNER[design.setback.corner]}）`
  };
  const pcs = structure.pieces;
  const storeys = structure.layout.storeys.map(s => {
    const sd = design.storeys[s.k - 1];
    const lenOf = isPer => r1(pcs.filter(p => p.group === 'beam' && p.storey === s.k && (p.kind === 'perimeter') === isPer).reduce((a, p) => a + p.length, 0) / 10);
    const clear = Object.fromEntries(FACES.map(f => {
      const c = clearRatio(structure, s.k, f, { materials });
      const lim = s.k === 1 ? ruleCfg.clearMin1F : ruleCfg.clearMin;
      return [f, { ratio: r1(c.ratio), ok: c.ratio > lim + 1e-9 }];
    }));
    return { k: s.k, h: sd.h, L: sd.L, W: sd.W, beamPerimeter: lenOf(true), beamTransfer: lenOf(false), clear };
  });
  const totalH = r1(design.storeys.reduce((a, s) => a + s.h, 0));
  const feasible = { wood: plan.wood.feasible, pasta: plan.pasta.feasible };
  const dev = { usage, storeys, totalH, feasible, plan };

  let predict = { ok: false, message: A?.message || '無法分析' };
  if (A?.ok) {
    const dirs = {};
    for (const dir of ['x', 'y']) {
      const sc = scans[dir];
      const cur = evaluateAt(A, dir, level === 0 ? 0 : levelC(A, level), 'env');
      const ctrs = structure.layout.storeys;
      dirs[dir] = {
        name: dir === 'x' ? 'X 向' : 'Y 向',
        maxLevel: sc.gravityFail ? '重力就破壞' : lvLabel(A, sc.maxLevel),
        target: sc.target, reaches: sc.reachesTarget,
        firstFail: sc.firstFail ? { id: sc.firstFail.id, group: GROUP[sc.firstFail.member.group], storey: sc.firstFail.member.storey, mode: sc.firstFail.modeName } : null,
        shears: cur.shears.map(s => ({ k: s.k, N: r2(s.shearN) })),
        columns: cur.columns.map(c => {
          const ctr = ctrs[c.k - 1].center;
          return { k: c.k, cols: c.cols.slice().sort((a, b) => a.y - b.y || a.x - b.x).map(x => ({ pos: `${x.y < (ctr.y0 + ctr.y1) / 2 ? '前' : '後'}${x.x < (ctr.x0 + ctr.x1) / 2 ? '左' : '右'}`, N: r2(x.compression) })) };
        })
      };
    }
    predict = {
      ok: true, level, levelName: lvLabel(A, level),
      weights: A.weights.levels.map(l => ({ name: l.name, floorN: r2(l.floorN), selfN: r2(l.selfN), totalN: r2(l.totalN), g: Math.round(l.totalN / A.cfg.gravity * 1000) })),
      totalN: r2(A.weights.totalN), totalG: A.weights.levels.reduce((a, l) => a + Math.round(l.totalN / A.cfg.gravity * 1000), 0), dirs,
      sampleNote: sampleNote(A)
    };
  }
  return { goal, overall, dev, predict, rulesOk: rules.filter(r => r.ok).length, rulesTotal: rules.length, failedRules: rules.filter(r => !r.ok).map(r => `${r.id} ${r.name}`) };
}

const table = (head, rows) => `<table class="ws"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join('')}</tr>`).join('')}</tbody></table>`;

export function worksheetHtml(d, figures = {}) {
  const g = d.goal, u = d.dev.usage, st = d.dev.storeys;
  const mk = ok => (ok ? '✓' : '✗');
  const parts = [];
  parts.push(`<header class="wshead"><h1>工程設計專題 學習紀錄</h1>
<p class="wsline"><label>班級組別 <input id="wsClass" type="text" maxlength="40" autocomplete="off"></label> <label>座號 <input id="wsSeats" type="text" maxlength="40" autocomplete="off"></label></p>
<p class="wsnote"><b>靜力預測，與振動台實測會有差異。</b>${d.predict.sampleNote ? esc(d.predict.sampleNote) : ''}</p></header>`);
  parts.push(`<section><h2>一、界定問題</h2><ul>
<li><b>目標：</b>${g.floors} 層樓，每層荷載 ${g.massG} g；X 方向耐震 ${g.targets.x[0]}–${g.targets.x[1]} 級，Y 方向耐震 ${g.targets.y[0]}–${g.targets.y[1]} 級。</li>
<li><b>限制：</b>膠條 ×${g.stock.glue.count}、木條 ×${g.stock.wood.count} 條（${g.stock.wood.length} cm）、義麵 ×${g.stock.pasta.count} 條（約 ${g.stock.pasta.length} cm）。</li>
<li><b>比賽規則：</b>${d.rulesOk}／${d.rulesTotal} 項符合${d.failedRules.length ? '；未符合：' + esc(d.failedRules.join('、')) : ''}。</li></ul></section>`);
  parts.push(`<section><h2>二、蒐集資訊：整體設計</h2><ul><li><b>俯視形狀：</b>${esc(d.overall.shape)}</li><li><b>退縮：</b>${esc(d.overall.setback)}</li></ul></section>`);
  const feas = d.dev.feasible;
  parts.push(`<section><h2>三、發展方案</h2>
<p>樑加柱部分（包含樓地板的橫樑）：木條 <b>${u.wood.frame}</b> cm、義麵 <b>${u.pasta.frame}</b> cm。</p>
<p>斜撐部分：木條 <b>${u.wood.brace}</b> cm、義麵 <b>${u.pasta.brace}</b> cm。</p>
<p>裁切：木條 ${feas.wood ? '裁得出來' : '<b class="bad">有裁不出的料</b>'}，義麵 ${feas.pasta ? '裁得出來' : '<b class="bad">有裁不出的料</b>'}。</p>
${table(['樓層', '高 cm', '長 cm', '寬 cm', '周邊橫樑 cm', '轉換／補底樑 cm', '前淨空率 %', '右淨空率 %', '後淨空率 %', '左淨空率 %'],
    st.map(s => [`${s.k} 樓`, s.h, s.L, s.W, s.beamPerimeter, s.beamTransfer, ...FACES.map(f => `${s.clear[f].ratio} ${mk(s.clear[f].ok)}`)]))}
<p>總高 <b>${d.dev.totalH}</b> cm。</p>
<p class="wsfig">${FACES.map(f => figures[f] ? `<span class="wsf"><b>${FACE_NAMES[f]}面</b>${figures[f]}</span>` : '').join('')}${/^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(figures.png || '') ? `<span class="wsf"><b>3D</b><img alt="3D 結構截圖" src="${/^data:image\/png;base64,[A-Za-z0-9+\/=]+$/.test(figures.png) ? figures.png : ''}"></span>` : ''}</p></section>`);
  if (d.predict.ok) {
    const p = d.predict;
    parts.push(`<section><h2>四、預測分析（取代 Rhino 成本與 Autodesk Robot 預測）</h2>
<p>成本（材料）：木條 <b>${u.wood.total}</b> cm（${u.wood.count} 根、約 ${u.wood.massG} g）；義麵 <b>${u.pasta.total}</b> cm（${u.pasta.count} 根、約 ${u.pasta.massG} g）。</p>
<h3>各層層重</h3>${table(['樓板', '配重 N', '自重 N', '合計 N', '約 g'], [...p.weights.map(w => [w.name, w.floorN, w.selfN, w.totalN, w.g]), ['合計', '', '', p.totalN, p.totalG]])}
<h3>預估級數與毀損處</h3>${table(['方向', '預估最高級數', '目標', '最先壞的構件'], ['x', 'y'].map(k => { const x = p.dirs[k]; return [x.name, x.maxLevel, `${x.target[0]}–${x.target[1]} 級 ${x.reaches ? '✓ 達標' : '✗ 未達標'}`, x.firstFail ? `${x.firstFail.id}（${x.firstFail.storey} 樓${x.firstFail.group}，${x.firstFail.mode}）` : '最高級也沒壞']; }))}
<h3>層剪力與各層柱壓力（${esc(p.levelName)}）</h3>
${['x', 'y'].map(k => { const x = p.dirs[k]; return `<p><b>${x.name}</b></p>` + table(['樓層', '層剪力 N', '柱壓力 N（壓為正）'], x.columns.slice().reverse().map(c => [`${c.k} 樓`, x.shears.find(s => s.k === c.k)?.N ?? '', c.cols.map(q => `${q.pos} ${q.N}`).join('　')])); }).join('')}
<p class="wsnote">這是線性等效靜力預測，無共振與動力放大，結果偏樂觀。</p></section>`);
  } else parts.push(`<section><h2>四、預測分析</h2><p class="bad">目前無法分析：${esc(d.predict.message)}</p></section>`);
  parts.push(`<section class="wsfill"><h2>五、測試修正</h2><p>振動台實測結果與紅筆修正：</p><textarea id="wsFix" rows="8" maxlength="3000" aria-label="測試修正：紅筆修正"></textarea></section>
<section class="wsfill"><h2>六、最佳化</h2><p>如何改善設計：</p><textarea id="wsImprove" rows="8" maxlength="3000" aria-label="最佳化：如何改善設計"></textarea></section>`);
  return parts.join('');
}

/* TSV（Excel 貼上）。儲存格中的 Tab／換行換成空白，避免破壞表格；開頭是 = + - @ 的文字加單引號（防試算表公式注入）。 */
const cell = v => { const s = String(v ?? '').replace(/[\t\r\n]+/g, ' '); return /^[\s"'=+\-@]*[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? "'" + s : s; };
export function worksheetTsv(d, info = {}) {
  const rows = [];
  const add = (...c) => rows.push(c.map(cell).join('\t'));
  add('工程設計專題 學習紀錄'); add('班級組別', info.cls || '', '座號', info.seats || ''); add();
  add('一、界定問題'); add('層數', d.goal.floors); add('每層荷載 g', d.goal.massG); add('X 向目標級', d.goal.targets.x[0], d.goal.targets.x[1]); add('Y 向目標級', d.goal.targets.y[0], d.goal.targets.y[1]);
  add('規則符合', `${d.rulesOk}/${d.rulesTotal}`, d.failedRules.join('、')); add();
  add('二、整體設計'); add('俯視形狀', d.overall.shape); add('退縮', d.overall.setback); add();
  const u = d.dev.usage;
  add('三、發展方案'); add('', '樑加柱 cm', '斜撐 cm', '合計 cm', '根數', '重 g');
  add('木條', u.wood.frame, u.wood.brace, u.wood.total, u.wood.count, u.wood.massG); add('義麵', u.pasta.frame, u.pasta.brace, u.pasta.total, u.pasta.count, u.pasta.massG); add();
  add('樓層', '高 cm', '長 cm', '寬 cm', '周邊橫樑 cm', '轉換／補底樑 cm', '前淨空率 %', '右淨空率 %', '後淨空率 %', '左淨空率 %');
  for (const s of d.dev.storeys) add(`${s.k} 樓`, s.h, s.L, s.W, s.beamPerimeter, s.beamTransfer, ...FACES.map(f => s.clear[f].ratio));
  add('總高 cm', d.dev.totalH); add();
  if (d.predict.ok) {
    const p = d.predict;
    add('四、預測分析'); add('樓板', '配重 N', '自重 N', '合計 N', '約 g'); for (const w of p.weights) add(w.name, w.floorN, w.selfN, w.totalN, w.g); add('合計', '', '', p.totalN, p.totalG); add();
    add('方向', '預估最高級數', '目標起', '目標訖', '達標', '最先壞的構件');
    for (const k of ['x', 'y']) { const x = p.dirs[k]; add(x.name, x.maxLevel, x.target[0], x.target[1], x.reaches ? '是' : '否', x.firstFail ? `${x.firstFail.id} ${x.firstFail.storey} 樓${x.firstFail.group} ${x.firstFail.mode}` : '最高級也沒壞'); }
    add(); add(`層剪力與柱壓力（${p.levelName}）`);
    for (const k of ['x', 'y']) { const x = p.dirs[k]; add(x.name, '樓層', '層剪力 N', '柱壓力 N（壓為正）'); for (const c of x.columns.slice().reverse()) add('', `${c.k} 樓`, x.shears.find(s => s.k === c.k)?.N ?? '', c.cols.map(q => `${q.pos} ${q.N}`).join(' ')); }
  } else add('四、預測分析', '無法分析：' + d.predict.message);
  add(); add('五、測試修正', info.fix || ''); add('六、最佳化', info.improve || '');
  return rows.join('\n');
}
