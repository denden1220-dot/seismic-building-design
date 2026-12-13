/* 範本：給學生一個起點。每個範本都是完整設計（會再經 sanitizeDesign 整理）。 */
import { defaultDesign, sanitizeDesign, FACES } from './model.js';

const allFaces = spec => Array.from({ length: 4 }, () => Object.fromEntries(FACES.map(f => [f, { ...spec }])));

export const TEMPLATES = [
  { id: 'none', name: '無斜撐（基準）', note: '四根柱加樓板橫樑，沒有任何斜撐。先看它能撐到幾級，再決定哪裡要加強。',
    build() { return defaultDesign(); } },
  { id: 'allX', name: '全部 X 斜撐', note: '每層、每個面都加 X 斜撐。最硬，但斜撐會擋住淨空率與門洞，木條也用得多。',
    build() { const d = defaultDesign(); d.faces = allFaces({ type: 'X' }); return d; } },
  { id: 'side', name: '邊撐', note: '每層、每個面都加邊撐（貼著柱的小斜撐）。淨空率影響小，但要注意門洞是否被擋。',
    build() { const d = defaultDesign(); d.faces = allFaces({ type: 'side' }); return d; } },
  { id: 'setback', name: '退縮示範（置中縮）', note: '樓層一層比一層小並置中，下兩層的四個面加 X 斜撐。看退縮如何產生轉換樑與影響受力。',
    build() {
      const d = defaultDesign();
      d.setback = { mode: 'center', corner: 'FL' };
      d.faces = allFaces({ type: 'none' });
      for (const i of [0, 1]) for (const f of FACES) d.faces[i][f] = { type: 'X' };
      return d;
    } }
];

export function buildTemplate(id) {
  const t = TEMPLATES.find(x => x.id === id);
  return t ? sanitizeDesign(t.build()) : null;
}
