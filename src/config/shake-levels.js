/* 振動台級數 → 等效地震係數 C。教師可校正。
   預設：級數 1–8 對應氣象署現行震度 1、2、3、4、5弱、5強、6弱、6強（假設，見 SPEC §14-R1）；
   C ＝ 該級 PGA 上限（gal）÷ 980，再乘 amplification（放大係數，預設 1.0，靜力預測不含動力放大）。 */
export const G_GAL = 980;
export const SHAKE_LEVELS = [
  { level: 1, name: '1 級', pgaMin: 0.8, pgaMax: 2.5 },
  { level: 2, name: '2 級', pgaMin: 2.5, pgaMax: 8 },
  { level: 3, name: '3 級', pgaMin: 8, pgaMax: 25 },
  { level: 4, name: '4 級', pgaMin: 25, pgaMax: 80 },
  { level: 5, name: '5 弱', pgaMin: 80, pgaMax: 140 },
  { level: 6, name: '5 強', pgaMin: 140, pgaMax: 250 },
  { level: 7, name: '6 弱', pgaMin: 250, pgaMax: 440 },
  { level: 8, name: '6 強', pgaMin: 440, pgaMax: 800 }
];
export const SHAKE_SAMPLE = true; /* 示意值：尚未用學校振動台校正（舊名，保留） */
export const SHAKE_CAL = { sample: true }; /* 教師設定頁勾「已校正」會改成 false */

export function coeffC(level, levels = SHAKE_LEVELS, amplification = 1) {
  if (level <= 0) return 0;
  const row = levels.find(l => l.level === level);
  if (!row) throw new Error('沒有這個級數：' + level);
  return row.pgaMax / G_GAL * amplification;
}
