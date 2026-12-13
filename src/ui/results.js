/* 右側：規則檢查清單（點選標示位置）、材料用量與裁切、警告。階段 4 才加分析結果。 */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const f1 = v => (Math.round(v * 10) / 10).toString();

export function renderRules(root, rules, selectedId, onSelect) {
  const groups = [...new Set(rules.map(r => r.group))];
  const nOk = rules.filter(r => r.ok).length;
  const parts = [`<h2>比賽規則檢查 <span class="count ${nOk === rules.length ? 'ok' : 'bad'}">${nOk}／${rules.length} 項符合</span></h2>`];
  for (const g of groups) {
    parts.push(`<h3>${esc(g)}</h3><ul class="rules">`);
    for (const r of rules.filter(x => x.group === g)) {
      const sel = selectedId === r.id;
      parts.push(`<li><button type="button" class="rule ${r.ok ? 'ok' : 'bad'}${sel ? ' sel' : ''}" data-id="${esc(r.id)}" aria-pressed="${sel}" title="規則：${esc(r.limit)}">` +
        `<span class="mark" aria-hidden="true">${r.ok ? '✓' : '✗'}</span><span class="rid">${esc(r.id)}</span>` +
        `<span class="rname">${esc(r.name)}<small>${esc(r.text)}</small>${(sel || !r.ok) ? `<small class="rlim">規則：${esc(r.limit)}</small>` : ''}</span>` +
        `<span class="sr">${r.ok ? '符合' : '不符合'}</span></button></li>`);
    }
    parts.push('</ul>');
  }
  parts.push('<p class="hint">不符合時仍可分析。點一條規則會在圖上標出位置，並顯示規則內容。</p>');
  root.innerHTML = parts.join('');
  root.querySelectorAll('button.rule').forEach(b => b.addEventListener('click', () => onSelect(b.dataset.id)));
}

export function renderUsage(root, usage, plan, materials, warnings) {
  const row = (name, u) => `<tr><th scope="row">${name}</th><td>${f1(u.frame)}</td><td>${f1(u.brace)}</td><td><b>${f1(u.total)}</b></td><td>${u.count}</td><td>${f1(u.massG)}</td></tr>`;
  const bar = (key) => {
    const p = plan[key], pct = Math.min(100, p.usedLength / p.stockLength * 100);
    return `<div class="stock"><span>${materials[key].name}：用 ${f1(p.usedLength)} / ${f1(p.stockLength)} cm（${p.binsUsed}／${p.binsTotal} 條）</span>` +
      `<div class="bar${p.feasible ? '' : ' over'}"><i style="width:${pct}%"></i></div>${p.feasible ? '' : `<b class="bad">有 ${p.unplaced.length} 根裁不出</b>`}</div>`;
  };
  const cut = key => plan[key].bins.filter(b => b.cuts.length).map((b, i) =>
    `<li>第 ${i + 1} 條（${f1(b.length)} cm）：${b.cuts.map(c => f1(c.length)).join(' + ')}，餘 ${f1(b.rest)}</li>`).join('') || '<li>沒有用到</li>';
  root.innerHTML = `<h2>材料用量</h2>
<table class="usage"><thead><tr><th></th><th>樑＋柱 cm</th><th>斜撐 cm</th><th>合計 cm</th><th>根數</th><th>重 g</th></tr></thead><tbody>${row('木條', usage.wood)}${row('義麵', usage.pasta)}</tbody></table>
${bar('wood')}${bar('pasta')}
<p class="hint">用量以構件中心線長計；樓地板橫樑、轉換樑算在「樑＋柱」。膠條 ${materials.stock.glue.count} 條（第一版不計入分析）。</p>
<details><summary>裁切計畫（first-fit decreasing）</summary><h3>木條</h3><ol>${cut('wood')}</ol><h3>義麵</h3><ol>${cut('pasta')}</ol></details>
${warnings.length ? `<div class="warn"><b>結構警告</b><ul>${warnings.map(w => `<li>${esc(w.text)}</li>`).join('')}</ul></div>` : ''}`;
}

/* ---------- 階段 4：地震分析面板 ---------- */
const GROUP_NAMES = { column: '柱', beam: '樑', brace: '斜撐' };
const fN = v => (Math.round(v * 100) / 100).toString();
const pct = u => Math.round(u * 100) + '%';
/* 級數顯示：1–4 級與震度同名；5–8 級對應 5 弱、5 強、6 弱、6 強 */
/* 示意值提醒：列出哪些數值還沒實測／校正 */
export function sampleNote(A) {
  const l = [];
  if (A.materials.wood.sample) l.push('木條強度');
  if (A.materials.joint.sample) l.push(`接點強度（${A.materials.joint.strength} N）`);
  if (A.levelsSample !== false) l.push('級數 C 值（未用振動台校正）');
  return l.length ? l.join('、') + '是「示意」值。' : '';
}
export const lvLabel = (A, n) => { if (n <= 0) return '只有重力'; const name = A.levels.find(l => l.level === n).name; return n <= 4 ? `${n} 級` : `${n} 級（${name}）`; };
const posName = (c, center) => `${c.y < (center.y0 + center.y1) / 2 ? '前' : '後'}${c.x < (center.x0 + center.x1) / 2 ? '左' : '右'}`;

export function createAnalysisPanel(root, handlers) {
  root.innerHTML = `<h2>地震分析（等效靜力）</h2>
<p class="hint"><b>靜力預測，與振動台實測會有差異。</b>線性靜力，無 P-Δ、無共振與動力放大；結果偏樂觀。檢核與預估級數會同時看地震往正向與反向，取較不利者；受力圖與變形圖可切換方向。</p>
<div id="anMsg"></div><div id="anSummary"></div>
<div class="ctl" role="group" aria-label="分析設定">
  <div class="ctlrow"><span>方向</span><div class="seg" id="anDir"><button type="button" data-dir="x">X 向</button><button type="button" data-dir="y">Y 向</button></div></div>
  <div class="ctlrow"><label for="anLevel">級數</label><input type="range" id="anLevel" min="0" max="8" step="1" value="3"><output id="anLevelOut"></output></div>
  <div class="ctlrow"><span>顯示</span><div class="seg" id="anMode">
    <button type="button" data-mode="struct">結構</button><button type="button" data-mode="force">受力</button><button type="button" data-mode="util">利用率</button><button type="button" data-mode="deform">變形</button></div></div>
  <div class="ctlrow" id="anSignRow"><span>地震往</span><div class="seg" id="anSign"><button type="button" data-sign="1">正向 ＋</button><button type="button" data-sign="-1">反向 －</button></div></div>
  <div class="ctlrow" id="anMagRow"><label for="anMag">變形倍率</label><input type="range" id="anMag" min="1" max="400" step="1" value="50"><output id="anMagOut"></output></div>
  <div class="ctlrow chk"><label><input type="checkbox" id="anBlink" checked> 利用率 &gt; 1 的構件閃爍</label><label><input type="checkbox" id="anSelf" checked> 含構件自重</label></div>
</div>
<div id="anLegend" class="legend"></div>
<div id="anLevels"></div><div id="anNow"></div><div id="anWeights"></div><div id="anMember"></div>`;
  const q = s => root.querySelector(s);
  q('#anDir').addEventListener('click', e => { const b = e.target.closest('button'); if (b) handlers.onChange({ dir: b.dataset.dir }); });
  q('#anMode').addEventListener('click', e => { const b = e.target.closest('button'); if (b) handlers.onChange({ mode: b.dataset.mode }); });
  q('#anSign').addEventListener('click', e => { const b = e.target.closest('button'); if (b) handlers.onChange({ sign: +b.dataset.sign }); });
  q('#anLevel').addEventListener('input', e => handlers.onChange({ level: +e.target.value }));
  q('#anMag').addEventListener('input', e => handlers.onChange({ mag: +e.target.value }));
  q('#anBlink').addEventListener('change', e => handlers.onChange({ blink: e.target.checked }));
  q('#anSelf').addEventListener('change', e => handlers.onChange({ self: e.target.checked }));
  root.addEventListener('click', e => {
    const tr = e.target.closest('tr[data-level]'); if (tr) handlers.onChange({ level: +tr.dataset.level });
  });

  return { render(d) {
    const { an, A, scans, cur, selected } = d;
    const dirName = k => (k === 'x' ? 'X 向' : 'Y 向');
    q('#anDir').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dir === an.dir)));
    q('#anMode').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === an.mode)));
    if (document.activeElement !== q('#anLevel')) q('#anLevel').value = an.level;
    q('#anBlink').checked = an.blink; q('#anSelf').checked = an.self;
    q('#anSign').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.sign === an.sign)));
    q('#anSignRow').hidden = !(an.mode === 'force' || an.mode === 'deform');
    q('#anMagRow').hidden = an.mode !== 'deform';
    if (document.activeElement !== q('#anMag')) q('#anMag').value = an.mag;
    q('#anMagOut').textContent = '×' + an.mag;
    const lv = A?.ok ? lvLabel(A, an.level) + (an.level ? `，C＝${Math.round(cur.C * 1000) / 1000}` : '') : '';
    q('#anLevelOut').textContent = lv;
    const msg = q('#anMsg');
    if (!A?.ok) {
      msg.innerHTML = `<div class="warn"><b>無法分析：</b>${esc(A?.message || '')}${A?.unstableNodes?.length ? `<br>會移動的節點：${A.unstableNodes.slice(0, 8).join('、')}` : ''}</div>`;
      for (const id of ['#anSummary', '#anLevels', '#anNow', '#anWeights', '#anMember', '#anLegend']) q(id).innerHTML = '';
      return;
    }
    msg.innerHTML = sampleNote(A) ? `<p class="hint warnline">${esc(sampleNote(A))}預估級數僅供示範。</p>` : '';
    /* 總覽：X、Y 預估最高級數與目標 */
    q('#anSummary').innerHTML = '<table class="usage sum"><thead><tr><th></th><th>預估最高級數</th><th>目標</th><th>最先壞的</th></tr></thead><tbody>' + ['x', 'y'].map(k => {
      const s = scans[k];
      const lvName = s.gravityFail ? '重力就破壞' : lvLabel(A, s.maxLevel);
      const mark = s.reachesTarget ? '<b class="ok">✓ 達標</b>' : s.reachesTargetStart ? '<b class="warnt">△ 未達上限</b>' : '<b class="bad">✗ 未達</b>';
      const ff = s.firstFail ? `${esc(s.firstFail.id)}（${GROUP_NAMES[s.firstFail.member.group]}，${esc(s.firstFail.modeName)}）` : '最高級也沒壞';
      return `<tr><th scope="row">${dirName(k)}</th><td>${lvName}</td><td>${s.target[0]}–${s.target[1]} 級 ${mark}</td><td>${ff}</td></tr>`;
    }).join('') + '</tbody></table><p class="hint">達標＝預估最高級數 ≥ 目標上限。最高級數：從只有重力起，連續沒有任何構件利用率超過 100% 的最高級。</p>';
    /* 逐級加載表 */
    const s = scans[an.dir];
    q('#anLevels').innerHTML = `<h3>${dirName(an.dir)}逐級加載</h3><table class="usage lv"><thead><tr><th>級數</th><th>C</th><th>最大利用率</th><th></th><th>最危險構件</th></tr></thead><tbody>` + s.rows.map(r =>
      `<tr data-level="${r.level}" class="${r.level === an.level ? 'cur' : ''}${r.ok ? '' : ' fail'}" tabindex="0"><th scope="row">${esc(lvLabel(A, r.level))}</th><td>${fN(r.C)}</td><td>${pct(r.maxUtil)}</td><td class="${r.ok ? 'ok' : 'bad'}">${r.ok ? '✓' : '✗'}</td><td>${esc(r.worst.id)} ${esc(r.worst.modeName)}</td></tr>`).join('') + '</tbody></table>';
    /* 目前級數：層剪力、柱軸壓力、最危險 */
    const maxSh = Math.max(1e-9, ...cur.shears.map(x => x.shearN));
    const bars = cur.shears.slice().reverse().map(x => `<div class="bar2"><span>${x.k} 樓</span><div><i style="width:${(x.shearN / maxSh * 100).toFixed(1)}%"></i></div><b>${fN(x.shearN)} N</b></div>`).join('');
    const colRows = cur.columns.slice().reverse().map(c => {
      const ctr = A.structure.layout.storeys[c.k - 1].center;
      const cells = c.cols.slice().sort((a, b) => a.y - b.y || a.x - b.x).map(x => `<td>${posName(x, ctr)} ${x.compression >= 0 ? fN(x.compression) : '拉 ' + fN(-x.compression)}</td>`).join('');
      return `<tr><th scope="row">${c.k} 樓</th>${cells}</tr>`;
    }).join('');
    const w = cur.worst;
    q('#anNow').innerHTML = `<h3>${dirName(an.dir)}　${esc(lv)}</h3><p class="hint">${cur.sign === 'env' ? '取地震往正向、反向中較不利者。' : (cur.sign === 1 ? '目前顯示地震往正向 ＋。' : '目前顯示地震往反向 －。')}</p>
<div class="worst ${w.failed ? 'bad' : 'okbox'}"><b>最危險：${esc(w.id)}（${GROUP_NAMES[w.member.group]}，${w.member.storey} 樓）</b> 利用率 ${pct(w.util)}，${w.failed ? '會' : '主要是'}${esc(w.modeName)}${w.failed ? '' : '（還沒壞）'}。${cur.failed.length > 1 ? `共 ${cur.failed.length} 根構件超過 100%。` : ''}</div>
<details><summary>層剪力與各層柱軸壓力</summary><h3>層剪力（N）</h3><div class="bars">${bars}</div>
<h3>各層柱軸壓力（N，壓為正）</h3><table class="usage cols"><tbody>${colRows}</tbody></table></details>`;
    const wt = A.weights;
    q('#anWeights').innerHTML = `<details><summary>各層層重（地震用的質量）</summary><table class="usage"><thead><tr><th>樓板</th><th>配重 N</th><th>自重 N</th><th>合計 N</th><th>g</th></tr></thead><tbody>` +
      wt.levels.map(l => `<tr><th scope="row">${l.name}</th><td>${fN(l.floorN)}</td><td>${fN(l.selfN)}</td><td>${fN(l.totalN)}</td><td>${Math.round(l.totalN / A.cfg.gravity * 1000)}</td></tr>`).join('') +
      `<tr><th scope="row">合計</th><td colspan="2"></td><td><b>${fN(wt.totalN)}</b></td><td>${Math.round(wt.totalN / A.cfg.gravity * 1000)}</td></tr></tbody></table><p class="hint">地震水平力 F＝C×W×(w·h)/Σ(w·h)，h 為節點高度。</p></details>`;
    /* 圖例 */
    q('#anLegend').innerHTML = ({
      struct: '',
      force: '<span class="sw" style="background:#d32f2f"></span>受拉 <span class="sw" style="background:#1f5fbf"></span>受壓 <span class="sw" style="background:#c4c9ce"></span>近 0；線寬 ∝ |軸力|',
      util: '<span class="grad"></span>利用率 0% → 100%；<span class="sw" style="background:#d32f2f"></span>&gt; 100% 破壞（閃爍）',
      deform: '灰線＝原位置；彩色＝變形後（利用率顏色），倍率 ×' + an.mag
    })[an.mode];
    /* 選取的構件 */
    const mem = selected ? cur.members.find(m => m.id === selected) : null;
    q('#anMember').innerHTML = mem ? `<h3>構件 ${esc(mem.id)}</h3><table class="usage mem"><tbody>
<tr><th scope="row">位置</th><td>${mem.member.storey} 樓 ${GROUP_NAMES[mem.member.group]}${mem.member.face ? '（' + ({ front: '前', right: '右', back: '後', left: '左' })[mem.member.face] + '面）' : ''}，${esc(A.materials[mem.member.material].name)}，長 ${fN(mem.member.length / 10)} cm</td></tr>
<tr><th scope="row">地震方向</th><td>${mem.sign === -1 ? '反向 －' : '正向 ＋'}${cur.sign === 'env' ? '（兩向中較不利者）' : ''}</td></tr>
<tr><th scope="row">軸力 N</th><td>${fN(mem.N)} N（${mem.N >= 0 ? '受拉' : '受壓'}）</td></tr>
<tr><th scope="row">剪力 V／彎矩 M</th><td>${fN(mem.V)} N ／ ${fN(mem.M / 10)} N·cm</td></tr>
<tr><th scope="row">應力</th><td>最大拉 ${fN(Math.max(0, mem.sigT))} MPa，最大壓 ${fN(Math.max(0, mem.sigC))} MPa</td></tr>
<tr><th scope="row">利用率</th><td>拉斷 ${pct(mem.parts.tension)}｜壓碎 ${pct(mem.parts.compress)}｜挫屈 ${pct(mem.parts.buckle)}（Pcr ${fN(mem.Pcr)} N）｜接點 ${pct(mem.parts.joint)}<br><b class="${mem.failed ? 'bad' : 'ok'}">最大 ${pct(mem.util)}：${esc(mem.modeName)}${mem.failed ? '，破壞' : ''}</b></td></tr></tbody></table>` : '<p class="hint">在 3D 視圖點一根構件，看它的軸力、剪力、彎矩、應力與利用率。</p>';
  } };
}
