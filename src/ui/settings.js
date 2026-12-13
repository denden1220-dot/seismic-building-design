/* 教師設定頁：材料、規則、載重與分析、級數。改完按「套用」才生效；可存在這台瀏覽器、匯出／匯入設定檔、還原預設。 */
import { FIELDS, FLAG_FIELDS, currentSettings, defaultSettings, validateSettings, applySettings, resetSettings, serializeSettings, parseSettingsFile, storeSettings, clearStoredSettings, MAX_FILE_BYTES } from '../core/persist.js';

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== undefined) e.setAttribute(k, v); }
  for (const c of kids.flat()) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
};

export function createSettingsPage(root, { onApplied, storage, download }) {
  const inputs = new Map(), flagBoxes = new Map();
  const msg = el('div', { class: 'setmsg', role: 'status', 'aria-live': 'polite' });
  const paste = el('textarea', { rows: '4', 'aria-label': '貼上設定檔文字', placeholder: '把設定檔的文字貼在這裡，按「讀取貼上的文字」', maxlength: String(MAX_FILE_BYTES) });
  const say = (kind, lines) => { msg.className = 'setmsg ' + kind; msg.replaceChildren(...(Array.isArray(lines) ? lines : [lines]).map(l => el('div', {}, l))); };

  const body = el('div', { class: 'setbody' });
  const groups = [...new Set(FIELDS.map(f => f.group))];
  for (const g of groups) {
    const fs = FIELDS.filter(f => f.group === g);
    const box = el('fieldset', { class: 'setgrp' }, el('legend', {}, g));
    if (g === '木條' || g === '義麵') box.append(el('p', { class: 'hint' }, g === '木條' ? '預設的 E、強度、密度是示意值，請實測後填入並勾選下方「已實測」。' : '義麵的強度、密度請依實際品牌實測。'));
    for (const f of fs) {
      const id = 'set-' + f.path.replace(/\./g, '-');
      const inp = f.type === 'bool' ? el('input', { type: 'checkbox', id }) : el('input', { type: 'number', id, min: f.min, max: f.max, step: f.step, inputmode: 'decimal' });
      inputs.set(f.path, inp);
      box.append(el('div', { class: 'setrow' }, el('label', { for: id }, f.label), inp, el('span', { class: 'unit' }, f.unit || '')));
    }
    if (g === '木條') box.append(flagRow('woodMeasured'));
    if (g === '接點與原料') box.append(flagRow('jointMeasured'));
    if (g === '級數與地震係數') box.append(flagRow('levelsCalibrated'));
    body.append(box);
  }
  function flagRow(key) {
    const fl = FLAG_FIELDS.find(x => x.key === key);
    const cb = el('input', { type: 'checkbox', id: 'flag-' + key }); flagBoxes.set(key, cb);
    return el('div', { class: 'setrow flag' }, el('label', { for: 'flag-' + key }, fl.label), cb, el('span'));
  }

  function fill(s) {
    for (const f of FIELDS) { const i = inputs.get(f.path); if (f.type === 'bool') i.checked = !!s.values[f.path]; else i.value = String(s.values[f.path]); }
    for (const [k, cb] of flagBoxes) cb.checked = !!s.flags[k];
  }
  function collect() {
    const values = {};
    for (const f of FIELDS) {
      const i = inputs.get(f.path);
      values[f.path] = f.type === 'bool' ? i.checked : (i.value.trim() === '' ? NaN : Number(i.value));
    }
    const flags = {}; for (const [k, cb] of flagBoxes) flags[k] = cb.checked;
    return { values, flags };
  }

  const btn = (text, fn, cls) => el('button', { type: 'button', class: cls, onclick: fn }, text);
  const doApply = (persist) => {
    const r = applySettings(collect());
    if (!r.ok) { say('bad', ['沒有套用，請先改正：', ...r.errors]); return false; }
    let note = '已套用。';
    if (persist) note += storeSettings(storage) ? '已存在這台瀏覽器（下次開啟自動套用）。' : '但這個環境無法存到瀏覽器，請用「匯出設定檔」。';
    say('ok', note); onApplied(); return true;
  };
  const actions = el('div', { class: 'setact' },
    btn('套用並存在這台瀏覽器', () => doApply(true), 'primary'),
    btn('只套用（關掉網頁就失效）', () => doApply(false)),
    btn('匯出設定檔', () => { download('seismic-settings.json', serializeSettings()); say('ok', '已匯出設定檔（匯出的是目前「已套用」的設定）。'); }),
    el('label', { class: 'filebtn' }, '匯入設定檔', el('input', { type: 'file', accept: '.json,application/json', onchange: async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      if (f.size > MAX_FILE_BYTES) { say('bad', '檔案太大，不像是設定檔'); return; }
      importText(await f.text());
    } })),
    btn('還原預設值', () => { resetSettings(); clearStoredSettings(storage); fill(currentSettings()); say('ok', '已還原成工具內建的預設值，並清除這台瀏覽器的設定。'); onApplied(); })
  );
  function importText(text) {
    const r = parseSettingsFile(text);
    if (!r.ok) { say('bad', ['沒有匯入：', ...r.errors]); return; }
    fill({ values: r.values, flags: r.flags }); say('ok', '已讀入，欄位已填好。確認後請按「套用」。');
  }
  const pasteBox = el('details', { class: 'setpaste' }, el('summary', {}, '用貼上文字匯入（無法選檔時）'), paste, btn('讀取貼上的文字', () => importText(paste.value)),
    btn('顯示目前設定的文字', () => { paste.value = serializeSettings(); paste.select(); }));

  root.replaceChildren(
    el('div', { class: 'ovbar' }, el('h2', {}, '教師設定'), btn('關閉', () => close())),
    el('p', { class: 'hint' }, '改完請按「套用」。設定只存在這台電腦的這個瀏覽器；要給別台用，請匯出設定檔再匯入。'),
    actions, msg, pasteBox, body);

  function open() { fill(currentSettings()); say('', ''); root.hidden = false; root.querySelector('h2').scrollIntoView?.(); }
  function close() { root.hidden = true; }
  return { open, close, fill, collect, importText };
}
