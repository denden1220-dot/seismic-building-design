/* 材料庫。教師可改。單位：E、強度 MPa；密度 g/cm³；斷面尺寸 mm；接點強度 N。
   sample: true 代表「示意值」，介面要標示並提醒教師填寫（SPEC §7）。 */
export const MATERIALS = {
  wood: {
    name: '木條', short: '木',
    E: 9000, ft: 60, fc: 30, density: 0.5, nu: 0.3,
    section: { type: 'rect', w: 3, t: 3 }, /* Den 2026-12-13：改 3×3 mm（12-10 原為 5×5） */
    sample: true /* E、強度、密度尚待老師實測填入 */
  },
  pasta: {
    name: '義麵', short: '麵',
    E: 3500, ft: 15, fc: 20, density: 1.5, nu: 0.3,
    section: { type: 'round', d: 1.8 },
    sample: false
  },
  joint: { name: '熱熔膠接點', strength: 20, sample: true },
  /* 可用材料：count 條（可有小數，0.5 條＝半條），每條長度 cm */
  stock: {
    wood: { count: 8.5, length: 100 },
    pasta: { count: 8, length: 25 },
    glue: { count: 2 } /* 膠條：第一版只顯示，不入分析 */
  },
  kerf: 0 /* 鋸口損耗 cm（每刀） */
};
