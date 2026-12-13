/* 比賽規則參數。教師可改。長度 cm、面積 cm²、比例 %。 */
export const RULES = {
  floors: 4,
  firstStoreyMinH: 13,   /* ① */
  otherStoreyMinH: 8,    /* ② */
  totalMinH: 45,         /* ③ */
  topNotShortest: true,  /* ③ 頂樓不可是最矮（嚴格小於其他層最小值才算違規） */
  projMax: 11,           /* ⑤ 長、寬皆須小於 */
  areaMin: 70, areaMax: 121, /* ⑥ */
  setbackMin: 70, setbackMax: 85, /* ⑦ 4F 樓板面積為 3F 的 %（含端點） */
  rfSetbackCheck: true,  /* ⑦ RF 樓板要比 4F 樓板小，且比例同上（可關） */
  clearMin: 40,          /* ⑧ 淨空率須大於 %（嚴格大於） */
  clearMin1F: 60,        /* ⑧ 1 樓 */
  doorW: 4.5, doorH: 5.5 /* ⑨ 門洞 寬 × 高 */
};
