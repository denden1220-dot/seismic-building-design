/* 桿件檢核。單位 N、mm、MPa。
   四種「需求／容量」：拉斷（σ 最大拉應力 / 抗拉）、壓碎（σ 最大壓應力 / 抗壓）、挫屈（|N| / Pcr）、接點（|N| / 接點強度）。
   彎曲（剛接）：σ = N/A ± M/S；矩形斷面兩軸彎曲取相加（保守），圓形取合成彎矩。 */
import { MATERIALS } from '../config/materials.js';
import { ANALYSIS } from '../config/analysis.js';

export const MODE_NAMES = { tension: '拉斷', compress: '壓碎', buckle: '挫屈', joint: '接點脫落' };

/* 桿件力向量（線性疊加用）：[N, e1.Vy, e1.Vz, e1.T, e1.My, e1.Mz, e2.Vy, e2.Vz, e2.T, e2.My, e2.Mz] */
export const forceVec = f => [f.N, f.end1.Vy, f.end1.Vz, f.end1.T, f.end1.My, f.end1.Mz, f.end2.Vy, f.end2.Vz, f.end2.T, f.end2.My, f.end2.Mz];
export const combineVec = (g, e, c) => g.map((v, i) => v + c * e[i]);

export function checkMember(m, v, { materials = MATERIALS, cfg = ANALYSIS, jointMode = 'rigid', jointStrength = materials.joint.strength } = {}) {
  const mat = materials[m.material];
  const N = v[0];
  const V = Math.max(Math.hypot(v[1], v[2]), Math.hypot(v[6], v[7]));
  const round = mat.section.type === 'round';
  /* 彎矩沿桿長線性變化，最大彎曲應力一定在某一端：兩端各自算兩軸合成後取大者（不可把兩端的 My、Mz 最大值混著加） */
  const sigBAt = (my, mz) => (round ? Math.hypot(my, mz) / m.Sy : Math.abs(my) / m.Sy + Math.abs(mz) / m.Sz);
  const b1 = sigBAt(v[4], v[5]), b2 = sigBAt(v[9], v[10]);
  const sigB = Math.max(b1, b2); /* MPa */
  const [My, Mz] = b1 >= b2 ? [Math.abs(v[4]), Math.abs(v[5])] : [Math.abs(v[9]), Math.abs(v[10])];
  const sigN = N / m.A;
  const sigT = sigN + sigB, sigC = -sigN + sigB; /* 最大拉、最大壓（壓為正） */
  const Imin = Math.min(m.Iy, m.Iz);
  const K = cfg.K[jointMode === 'pin' ? 'pin' : 'rigid'];
  const Pcr = Math.PI ** 2 * m.E * Imin / (K * m.length) ** 2;
  const u = {
    tension: sigT > 0 ? sigT / mat.ft : 0,
    compress: sigC > 0 ? sigC / mat.fc : 0,
    buckle: N < 0 ? -N / Pcr : 0,
    joint: Math.abs(N) / jointStrength
  };
  let mode = 'tension';
  for (const k of Object.keys(u)) if (u[k] > u[mode]) mode = k;
  return { id: m.id, N, V, M: Math.max(My, Mz), My, Mz, sigT, sigC, sigN, sigB, Pcr, util: u[mode], mode, modeName: MODE_NAMES[mode], parts: u, failed: u[mode] > 1 };
}
