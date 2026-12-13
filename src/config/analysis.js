/* 載重與檢核設定（階段 5 的設定頁會改這些）。長度 mm、力 N。 */
export const ANALYSIS = {
  floorMassG: 600,        /* 每層樓地板配重 g（2F、3F、4F、RF 各一處） */
  selfWeight: true,       /* 含構件自重 */
  gravity: 9.80665,       /* m/s² */
  amplification: 1.0,     /* 動力放大係數（靜力預測為 1） */
  K: { rigid: 0.7, pin: 1.0 }, /* 挫屈有效長度係數：剛接、鉸接 */
  targets: { x: [1, 5], y: [5, 8] }, /* 目標級數 [起, 訖]；達標＝最高可承受級數 ≥ 訖 */
  nearZero: 0.02          /* 受力圖：|N| 小於最大值的這個比例視為近 0 */
};
