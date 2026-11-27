/** XYZ / Lab / sRGB 互换。Lab 白点随光源走(每个光源各自归一)。 */

export interface Lab { L: number; a: number; b: number }

const EPS = 216 / 24389; // (6/29)^3
const KAPPA = 24389 / 27;

function f(t: number): number {
  return t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
}
function finv(t: number): number {
  const t3 = t * t * t;
  return t3 > EPS ? t3 : (116 * t - 16) / KAPPA;
}

export function xyzToLab(
  xyz: [number, number, number],
  white: [number, number, number]
): Lab {
  const fx = f(xyz[0] / white[0]);
  const fy = f(xyz[1] / white[1]);
  const fz = f(xyz[2] / white[2]);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

export function labToXyz(
  lab: Lab,
  white: [number, number, number]
): [number, number, number] {
  const fy = (lab.L + 16) / 116;
  const fx = fy + lab.a / 500;
  const fz = fy - lab.b / 200;
  return [finv(fx) * white[0], finv(fy) * white[1], finv(fz) * white[2]];
}

/** XYZ (Y=100) → 线性 sRGB 0..1(D65 白点矩阵;用于显示时先把 XYZ 适应到 D65) */
export function xyzToLinearSrgb(xyz: [number, number, number]): [number, number, number] {
  const x = xyz[0] / 100, y = xyz[1] / 100, z = xyz[2] / 100;
  return [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ];
}

export function linearSrgbToXyz(rgb: [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb;
  return [
    (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) * 100,
    (0.2126729 * r + 0.7151522 * g + 0.072175 * b) * 100,
    (0.0193339 * r + 0.119192 * g + 0.9503041 * b) * 100,
  ];
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function linearToSrgb(c: number): number {
  c = Math.max(0, Math.min(1, c));
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** Bradford CAT,把 XYZ 从 srcWhite 适应到 dstWhite */
export function chromaticAdapt(
  xyz: [number, number, number],
  srcWhite: [number, number, number],
  dstWhite: [number, number, number]
): [number, number, number] {
  const M = [
    [0.8951, 0.2664, -0.1614],
    [-0.7502, 1.7135, 0.0367],
    [0.0389, -0.0685, 1.0296],
  ];
  const Mi = [
    [0.9869929, -0.1470543, 0.1599627],
    [0.4323053, 0.5183603, 0.0492912],
    [-0.0085287, 0.0400428, 0.9684867],
  ];
  const mul = (m: number[][], v: [number, number, number]): [number, number, number] => [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
  const src = mul(M, srcWhite);
  const dst = mul(M, dstWhite);
  const cone = mul(M, xyz);
  const scaled: [number, number, number] = [
    (cone[0] * dst[0]) / src[0],
    (cone[1] * dst[1]) / src[1],
    (cone[2] * dst[2]) / src[2],
  ];
  return mul(Mi, scaled);
}

export const D65_WHITE: [number, number, number] = [95.047, 100, 108.883];

/** 任意光源下的 XYZ → 用于屏幕显示的 sRGB(先 Bradford 适应到 D65) */
export function xyzToSrgbDisplay(
  xyz: [number, number, number],
  illumWhite: [number, number, number]
): [number, number, number] {
  const adapted = chromaticAdapt(xyz, illumWhite, D65_WHITE);
  const lin = xyzToLinearSrgb(adapted);
  return [linearToSrgb(lin[0]), linearToSrgb(lin[1]), linearToSrgb(lin[2])];
}

export function rgbToCss(rgb: [number, number, number]): string {
  const c = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgb(${c(rgb[0])},${c(rgb[1])},${c(rgb[2])})`;
}

/** sRGB 0..255 → Lab(假定照片已校正到 D65) */
export function srgb255ToLab(
  r: number, g: number, b: number,
  white: [number, number, number] = D65_WHITE
): Lab {
  const lin: [number, number, number] = [
    srgbToLinear(r / 255), srgbToLinear(g / 255), srgbToLinear(b / 255),
  ];
  return xyzToLab(linearSrgbToXyz(lin), white);
}
