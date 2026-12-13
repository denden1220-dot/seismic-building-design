/* 入口：狀態、重新計算、畫面切換。 */
import { defaultDesign, sanitizeDesign } from './core/model.js';
import { generate } from './core/generator.js';
import { evaluateRules } from './core/rules.js';
import { usageOf, cutPlan } from './core/materials-usage.js';
import { MATERIALS } from './config/materials.js';
import { createParamsPanel } from './ui/params-panel.js';
import { createView3D } from './ui/view3d.js';
import { buildElevation, elevationSvg } from './ui/elevation.js';
import { buildPlan, planSvg } from './ui/plan.js';
import { renderRules, renderUsage, createAnalysisPanel, lvLabel } from './ui/results.js';
import { runAnalysis, evaluateAt, scanLevels, levelC } from './core/analysis.js';
import { ANALYSIS } from './config/analysis.js';
import { RULES } from './config/rules.js';
import { SHAKE_CAL } from './config/shake-levels.js';
import { TEMPLATES, buildTemplate } from './core/templates.js';
import { serializeSave, parseSave, loadStoredSettings } from './core/persist.js';
import { buildWorksheet, worksheetHtml, worksheetTsv } from './ui/worksheet.js';
import { createSettingsPage } from './ui/settings.js';
import { FACES } from './core/model.js';

const $ = id => document.getElementById(id);
const state = { rtab: 'rules', pane: 'design', design: sanitizeDesign(defaultDesign()), view: '3d', selectedRule: null, an: { dir: 'x', sign: 1, level: 3, mode: 'struct', mag: 50, blink: true, self: true, selected: null } };
let structure, rules, A, scans, cur, curSigned;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const VIEWS = [['3d', '3D'], ['front', '前'], ['right', '右'], ['back', '後'], ['left', '左'], ['plan', '俯視']];
/* 沒有 WebGL（舊電腦、被停用）時 3D 建不起來：其餘功能照用，改看立面與俯視圖 */
let view3d, noWebgl = false;
try { view3d = createView3D($('view3d'), { onPick: id => { state.an.selected = id; if (state.rtab !== 'analysis') showRTab('analysis', { keepPane: true }); else renderAll(); } }); }
catch (e) {
  noWebgl = true; state.view = 'front';
  const n = () => {};
  view3d = { setStructure: n, setBlink: n, resetCamera: n, resize: n, redraw: n, hasOver: () => false, snapshot() { throw new Error('no webgl'); } };
  $('view3d').textContent = '這個瀏覽器無法顯示 3D（沒有 WebGL）。請改看前、右、後、左立面與俯視圖；其他功能不受影響。';
}
const viewSvg = $('viewSvg');
const toolbar = $('viewTabs');
VIEWS.filter(([id]) => !(noWebgl && id === '3d')).forEach(([id, label]) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = label; b.dataset.view = id;
  b.addEventListener('click', () => { state.view = id; showView(); });
  toolbar.append(b);
});
$('resetCam').addEventListener('click', () => view3d.resetCamera());
$('resetAll').addEventListener('click', () => { state.design = sanitizeDesign(defaultDesign()); state.selectedRule = null; params.sync(); update(); });

/* 右欄分頁（規則／用量／分析）；窄螢幕時 3D 固定在上方，下面用「參數／規則／用量／地震」切換 */
const RTABS = ['rules', 'usage', 'analysis'];
const syncNav = () => {
  $('rtabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.rtab === state.rtab)));
  $('panes').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pane ? state.pane === 'design' : (state.pane === 'result' && b.dataset.rtab === state.rtab))));
};
function showRTab(name, { keepPane = false } = {}) {
  state.rtab = name;
  for (const t of RTABS) $(t).hidden = t !== name;
  if (!keepPane) { state.pane = 'result'; document.querySelector('.layout').dataset.pane = 'result'; }
  syncNav();
  if (name === 'analysis' && structure) renderAll();
}
function showPane(name) {
  state.pane = name; document.querySelector('.layout').dataset.pane = name; syncNav();
  view3d.resize();
}
$('rtabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showRTab(b.dataset.rtab); });
$('panes').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.pane) showPane(b.dataset.pane); else showRTab(b.dataset.rtab); });

const params = createParamsPanel($('params'), state, () => update());

function highlight() {
  if (!state.selectedRule || !rules) return [];
  return rules.find(r => r.id === state.selectedRule)?.locations || [];
}

function showView() {
  toolbar.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  const is3d = state.view === '3d';
  $('view3d').hidden = !is3d; viewSvg.hidden = is3d; $('resetCam').hidden = !is3d;
  if (is3d) view3d.resize();
  else {
    const hl = highlight();
    viewSvg.innerHTML = state.view === 'plan'
      ? planSvg(buildPlan(structure, state.design, { highlight: hl }))
      : elevationSvg(buildElevation(structure, state.view, { highlight: hl }));
  }
  $('viewNote').textContent = ({
    '3d': '拖曳旋轉、滾輪或雙指縮放、右鍵或雙指平移',
    plan: '俯視圖：上＝後、下＝前；顏色越深代表越上層',
    front: '前面立面（從外面看）：藍線＝淨空寬 Xi、綠框＝4.5×5.5 cm 門洞',
    right: '右面立面（從外面看）', back: '後面立面（從外面看）', left: '左面立面（從外面看）'
  })[state.view];
}

const analysisPanel = createAnalysisPanel($('analysis'), {
  onChange: patch => {
    const was = state.an.self;
    Object.assign(state.an, patch);
    if (patch.mode === 'deform' && !state.an.magTouched) autoMag();
    if (patch.mag !== undefined) state.an.magTouched = true;
    if (patch.self !== undefined && patch.self !== was) { update(); return; }
    renderAll();
  }
});

/* 變形倍率：預設讓最大側移約為總高的 15%，之後學生可自己調 */
function autoMag() {
  if (!A?.ok) return;
  const c = evaluateAt(A, state.an.dir, levelC(A, Math.max(state.an.level, 1)), state.an.sign);
  const H = structure.layout.storeys.at(-1).z1;
  let m = 0; for (const d of c.disp.values()) m = Math.max(m, Math.hypot(d.ux, d.uy, d.uz));
  state.an.mag = m > 1e-9 ? Math.min(400, Math.max(1, Math.round(0.15 * H / m))) : 1;
}

function renderAll() {
  const an = state.an;
  const Cn = !A?.ok || an.level === 0 ? 0 : levelC(A, an.level);
  cur = A?.ok ? evaluateAt(A, an.dir, Cn, 'env') : null;
  curSigned = A?.ok ? evaluateAt(A, an.dir, Cn, an.sign) : null;
  if (an.selected && cur && !cur.members.some(m => m.id === an.selected)) an.selected = null;
  const shown = (an.mode === 'force' || an.mode === 'deform') && curSigned ? curSigned : cur; /* 3D 與數字面板用同一份結果 */
  analysisPanel.render({ an, A, scans, cur: shown, selected: an.selected });
  view3d.setStructure(structure, highlight(), { mode: cur ? an.mode : 'struct', result: shown, mag: an.mag, selectedId: an.selected, markWorst: an.mode !== 'struct' });
  showView();
}

function update() {
  structure = generate(state.design);
  rules = evaluateRules(state.design, structure);
  const nBad = rules.filter(r => !r.ok).length;
  $('rulesBadge').textContent = `${rules.filter(r => r.ok).length}／${rules.length}`;
  $('rulesBadge').className = 'badge ' + (rules.every(r => r.ok) ? 'ok' : 'bad');
  renderRules($('rules'), rules, state.selectedRule, id => { state.selectedRule = state.selectedRule === id ? null : id; renderAll(); });
  renderUsage($('usage'), usageOf(structure), cutPlan(structure), MATERIALS, structure.warnings);
  const cfg = { ...ANALYSIS, selfWeight: state.an.self };
  A = runAnalysis(structure, { cfg, jointMode: state.design.joint });
  scans = A.ok ? { x: scanLevels(A, 'x'), y: scanLevels(A, 'y') } : null;
  if (!state.an.magTouched) autoMag();
  const lvTxt = k => (scans[k].gravityFail ? '重力就壞' : scans[k].maxLevel + ' 級');
  const lvFull = k => (scans[k].gravityFail ? '重力就破壞' : lvLabel(A, scans[k].maxLevel));
  $('statusLine').innerHTML = `<span class="pill ${nBad ? 'bad' : 'ok'}">規則 ${nBad ? '✗ ' + nBad + ' 項不符' : '✓ ' + rules.length + '／' + rules.length}</span>` +
    (A.ok ? `<span class="pill ${scans.x.reachesTarget ? 'ok' : ''}" title="X 向預估最高 ${lvFull('x')}；目標 ${scans.x.target[1]} 級">X ${lvTxt('x')}</span><span class="pill ${scans.y.reachesTarget ? 'ok' : ''}" title="Y 向預估最高 ${lvFull('y')}；目標 ${scans.y.target[1]} 級">Y ${lvTxt('y')}</span>` : '<span class="pill bad">無法分析</span>');
  renderAll();
  window.__app = { showRTab, showPane, settings, get curSigned() { return curSigned; }, openSheet, state, structure, rules, get A() { return A; }, get scans() { return scans; }, get cur() { return cur; }, view3d };
}

/* 閃爍：每 0.5 秒切換一次（使用者偏好減少動態時不閃） */
let blinkOn = false;
setInterval(() => {
  if (reduceMotion || !state.an.blink || state.view !== '3d' || !view3d.hasOver()) { if (blinkOn) { blinkOn = false; view3d.setBlink(false); } return; }
  blinkOn = !blinkOn; view3d.setBlink(blinkOn);
}, 500);

/* ---------- 階段 5：範本、存讀檔、學習單、教師設定 ---------- */
const store = (() => { try { return window.localStorage; } catch { return null; } })();
const noStore = { getItem() { throw new Error('no storage'); }, setItem() { throw new Error('no storage'); }, removeItem() { throw new Error('no storage'); } };
const storage = store || noStore;

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 改用備援 */ }
  const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; } t.remove(); return ok;
}
function loadDesign(design, label) {
  state.design = design; state.selectedRule = null; state.an.selected = null;
  params.sync(); update(); flash(label);
}
function flash(text) { const n = $('toast'); n.textContent = text; n.hidden = false; clearTimeout(flash.t); flash.t = setTimeout(() => { n.hidden = true; }, 4000); }

/* 範本 */
const tplSel = $('tplSel');
TEMPLATES.forEach(t => tplSel.append(new Option(t.name, t.id)));
const showTplNote = () => { $('tplNote').textContent = TEMPLATES.find(t => t.id === tplSel.value)?.note || ''; };
tplSel.addEventListener('change', showTplNote); showTplNote();
/* 頁內確認視窗（Artifact 等沙盒會擋 confirm()） */
function askConfirm(text) {
  return new Promise(resolve => {
    const d = $('askDlg');
    const yes = Object.assign(document.createElement('button'), { type: 'button', className: 'yes primary', textContent: '繼續' });
    const no = Object.assign(document.createElement('button'), { type: 'button', className: 'no', textContent: '取消' });
    const p = document.createElement('p'); p.textContent = text;
    const row = document.createElement('div'); row.className = 'toolbtns'; row.append(yes, no);
    d.replaceChildren(p, row);
    const done = v => { d.close(); resolve(v); };
    yes.addEventListener('click', () => done(true)); no.addEventListener('click', () => done(false));
    d.addEventListener('cancel', () => resolve(false), { once: true });
    d.showModal(); no.focus();
  });
}
$('tplApply').addEventListener('click', async () => {
  if (!(await askConfirm('載入範本會取代你現在的設計。要繼續嗎？（可先用「存檔」留住目前的設計）'))) return;
  loadDesign(buildTemplate(tplSel.value), '已載入範本：' + TEMPLATES.find(t => t.id === tplSel.value).name);
});

/* 存檔／讀檔 */
const dlg = $('saveDlg');
function openSaveDlg() {
  const mk = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); } e.append(...kids); return e; };
  const text = serializeSave(state.design);
  const out = mk('textarea', { rows: '6', readonly: '', 'aria-label': '存檔文字' }); out.value = text;
  const msg = mk('p', { class: 'setmsg', role: 'status', 'aria-live': 'polite' });
  const say = (cls, t) => { msg.className = 'setmsg ' + cls; msg.textContent = t; };
  const inp = mk('textarea', { rows: '6', 'aria-label': '貼上存檔文字', placeholder: '把存檔的文字貼在這裡', maxlength: '200000' });
  const doLoad = txt => {
    const r = parseSave(txt);
    if (!r.ok) { say('bad', '沒有讀進來：' + r.errors.join('；')); return; }
    loadDesign(r.design, '已讀檔' + (r.notes.length ? '（' + r.notes.join('、') + '）' : '')); dlg.close();
  };
  dlg.replaceChildren(
    mk('h2', {}, '存檔／讀檔'),
    mk('h3', {}, '存檔'),
    mk('div', { class: 'toolbtns' },
      mk('button', { type: 'button', onclick: () => { download('seismic-building-design.json', text); say('ok', '已下載。若瀏覽器沒有反應，請改用「複製文字」。'); } }, '下載檔案'),
      mk('button', { type: 'button', onclick: async () => { const ok = await copyText(text); say(ok ? 'ok' : 'bad', ok ? '複製好了，可貼到記事本保存。' : '複製失敗，請手動選取下方文字。'); } }, '複製文字')),
    out,
    mk('h3', {}, '讀檔'),
    mk('label', { class: 'filebtn' }, '選擇檔案', mk('input', { type: 'file', accept: '.json,application/json', onchange: async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 200 * 1024) { say('bad', '檔案太大，不像是這個工具存的檔'); return; } doLoad(await f.text()); } })),
    inp,
    mk('div', { class: 'toolbtns' }, mk('button', { type: 'button', onclick: () => doLoad(inp.value) }, '讀取貼上的文字'), mk('button', { type: 'button', onclick: () => dlg.close() }, '關閉')),
    msg, mk('p', { class: 'hint' }, '讀檔會取代你現在的設計；檔案內容會先檢查，超出範圍的數字會自動夾回允許範圍。'));
  dlg.showModal();
}
$('saveLoad').addEventListener('click', openSaveDlg);

/* 學習單 */
const sheetView = $('sheetView');
function openSheet() {
  const lvl = state.an.level;
  const d = buildWorksheet({ design: state.design, structure, rules, usage: usageOf(structure), plan: cutPlan(structure), A, scans, level: lvl, materials: MATERIALS, ruleCfg: RULES, analysisCfg: ANALYSIS });
  const figs = Object.fromEntries(FACES.map(f => [f, elevationSvg(buildElevation(structure, f))]));
  try { figs.png = view3d.snapshot(); } catch { /* 沒有 WebGL 就略過 3D 圖 */ }
  sheetView.innerHTML = `<div class="ovbar noprint"><h2>學習單輸出</h2><span class="ovbtns"><button type="button" id="shPrint">列印／存成 PDF</button><button type="button" id="shCopy">複製表格（貼到 Excel）</button><button type="button" id="shClose">關閉</button></span></div><p class="hint noprint" id="shMsg" role="status" aria-live="polite">顯示的是目前的設計與分析（地震級數：滑桿目前：${lvl === 0 ? '只有重力' : lvl + ' 級'}）。要改級數，請關閉後調整分析面板的級數滑桿。若按「列印」沒反應（有些嵌入環境不允許），請改按 Ctrl＋P（Mac 是 ⌘＋P）。</p><article class="sheet">${worksheetHtml(d, figs)}</article>`;
  const fields = { cls: '#wsClass', seats: '#wsSeats', fix: '#wsFix', improve: '#wsImprove' };
  for (const [k, sel] of Object.entries(fields)) { const e = sheetView.querySelector(sel); e.value = state.sheet[k]; e.addEventListener('input', () => { state.sheet[k] = e.value; }); }
  $('shClose').addEventListener('click', closeSheet);
  $('shPrint').addEventListener('click', () => { try { window.print(); } catch { $('shMsg').textContent = '這裡不能直接列印，請按 Ctrl＋P（Mac 是 ⌘＋P）。'; } });
  $('shCopy').addEventListener('click', async () => { $('shMsg').textContent = (await copyText(worksheetTsv(d, state.sheet))) ? '已複製，到 Excel 或 Google 試算表貼上。' : '複製失敗，請改用列印。'; });
  sheetView.hidden = false; document.body.classList.add('overlay-open'); sheetView.scrollTop = 0; $('shClose').focus();
}
function closeSheet() { sheetView.hidden = true; document.body.classList.remove('overlay-open'); $('openSheet').focus(); }
state.sheet = { cls: '', seats: '', fix: '', improve: '' };
$('openSheet').addEventListener('click', openSheet);

/* 教師設定 */
function refreshNotes() {
  const l = [MATERIALS.wood.sample && '木條強度', MATERIALS.joint.sample && '接點強度', SHAKE_CAL.sample && '級數 C 值'].filter(Boolean);
  $('sampleWarn').hidden = !l.length;
  $('sampleWarn').textContent = l.length ? `${l.join('、')}目前是「示意」值，請老師實測或校正後到「教師設定」頁填寫。` : '';
}
const settings = createSettingsPage($('settingsView'), {
  storage, download,
  onApplied: () => { refreshNotes(); update(); }
});
$('openSettings').addEventListener('click', () => { settings.open(); document.body.classList.add('overlay-open'); });
$('settingsView').addEventListener('click', e => { if (e.target.closest('.ovbar button')) document.body.classList.remove('overlay-open'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!sheetView.hidden) closeSheet(); else if (!$('settingsView').hidden) { settings.close(); document.body.classList.remove('overlay-open'); } } });

const stored = loadStoredSettings(storage);
if (stored.applied) { $('settingsNote').textContent = '已套用這台瀏覽器儲存的教師設定。'; $('settingsNote').hidden = false; }
else if (!stored.ok) { $('settingsNote').textContent = '瀏覽器裡儲存的教師設定有問題，已忽略：' + stored.errors.join('；'); $('settingsNote').hidden = false; }
refreshNotes();
showRTab('rules', { keepPane: true }); showPane('design');
update();
