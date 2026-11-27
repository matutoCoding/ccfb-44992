/** CIEDE2000 色差。配方验收标准:ΔE00 < 2(D65 下)。 */
import type { Lab } from './convert';

export function deltaE2000(l1: Lab, l2: Lab): number {
  const { L: L1, a: a1, b: b1 } = l1;
  const { L: L2, a: a2, b: b2 } = l2;
  const rad = Math.PI / 180;

  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const C7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(C7 / (C7 + Math.pow(25, 7))));

  const a1p = a1 * (1 + G);
  const a2p = a2 * (1 + G);
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);

  const h1p = C1p === 0 ? 0 : ((Math.atan2(b1, a1p) * 180) / Math.PI + 360) % 360;
  const h2p = C2p === 0 ? 0 : ((Math.atan2(b2, a2p) * 180) / Math.PI + 360) % 360;

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp: number;
  if (C1p * C2p === 0) dhp = 0;
  else if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
  else dhp = h2p - h1p - Math.sign(h2p - h1p) * 360;
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);

  const LbarP = (L1 + L2) / 2;
  const CbarP = (C1p + C2p) / 2;
  let hbarP: number;
  if (C1p * C2p === 0) hbarP = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hbarP = (h1p + h2p) / 2;
  else hbarP = (h1p + h2p + (h1p + h2p < 360 ? 360 : -360)) / 2;

  const T =
    1 -
    0.17 * Math.cos((hbarP - 30) * rad) +
    0.24 * Math.cos(2 * hbarP * rad) +
    0.32 * Math.cos((3 * hbarP + 6) * rad) -
    0.2 * Math.cos((4 * hbarP - 63) * rad);

  const dTheta = 30 * Math.exp(-Math.pow((hbarP - 275) / 25, 2));
  const CbarP7 = Math.pow(CbarP, 7);
  const RC = 2 * Math.sqrt(CbarP7 / (CbarP7 + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(LbarP - 50, 2)) / Math.sqrt(20 + Math.pow(LbarP - 50, 2));
  const SC = 1 + 0.045 * CbarP;
  const SH = 1 + 0.015 * CbarP * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;

  const dL = dLp / SL;
  const dC = dCp / SC;
  const dH = dHp / SH;
  return Math.sqrt(dL * dL + dC * dC + dH * dH + RT * dC * dH);
}

/** ΔE 文字评级(行业习惯) */
export function deltaEGrade(de: number): string {
  if (de < 1) return '不可察觉';
  if (de < 2) return '合格(凑近才看得出)';
  if (de < 3.5) return '可察觉,需返修';
  return '明显色差,必须返工';
}
