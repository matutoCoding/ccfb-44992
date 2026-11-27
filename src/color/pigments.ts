/**
 * 色浆库:每种色浆由一条建模反射率曲线生成 K/S 光谱。
 * 曲线形状按常见无机/有机颜料的典型光谱走向构造(氧化铁系、钛白、炭黑、群青等),
 * 接入实测数据时直接替换 K/S 数组即可,求解器和渲染都会自动跟随。
 */
import { N_BANDS, WAVELENGTHS, makeSpectrum } from './spectrum';
import { Pigment, reflectanceToKS } from './km';

/** 逻辑斯蒂边沿:在 edge 附近从 lo 升到 hi,width 控制过渡带宽 */
function edge(lambda: number, edgeNm: number, width: number, lo: number, hi: number): number {
  const t = 1 / (1 + Math.exp(-(lambda - edgeNm) / width));
  return lo + (hi - lo) * t;
}

/** 高斯吸收坑(在 base 上往下压) */
function dip(lambda: number, mu: number, sigma: number, depth: number): number {
  const d = (lambda - mu) / sigma;
  return 1 - depth * Math.exp(-0.5 * d * d);
}

interface PigmentSpec {
  id: string; name: string; code: string;
  scatter: number;              // 相对散射强度(钛白=1)
  curve: (l: number) => number; // 反射率曲线 0..1
  note: string;
}

const SPECS: PigmentSpec[] = [
  {
    id: 'ti-white', name: '钛白浆', code: 'PW-01', scatter: 1.0,
    curve: () => 0.93,
    note: '遮盖力最强,调明度主力;过量会发灰发蜡',
  },
  {
    id: 'yellow-oxide', name: '黄氧化铁浆', code: 'PY-42', scatter: 0.45,
    curve: (l) => edge(l, 520, 18, 0.06, 0.72) * dip(l, 430, 25, 0.4),
    note: '肤色主黄,亚洲肤色用量最大',
  },
  {
    id: 'red-oxide', name: '红氧化铁浆', code: 'PR-101', scatter: 0.4,
    curve: (l) => edge(l, 590, 14, 0.05, 0.58) * dip(l, 480, 40, 0.5),
    note: '肤色主红,暖调来源',
  },
  {
    id: 'capillary-red', name: '毛细血管红浆', code: 'PR-112', scatter: 0.25,
    curve: (l) => edge(l, 605, 10, 0.04, 0.75) * dip(l, 530, 30, 0.55),
    note: '指尖/耳垂透红、血色层专用,透明度高',
  },
  {
    id: 'burnt-umber', name: '赭石棕浆', code: 'PBr-7', scatter: 0.35,
    curve: (l) => edge(l, 560, 30, 0.05, 0.16),
    note: '压深、调褐,深肤色主力',
  },
  {
    id: 'carbon-black', name: '炭黑浆', code: 'PBk-7', scatter: 0.2,
    curve: () => 0.035,
    note: '微量降明度,手要稳,宁少勿多',
  },
  {
    id: 'ultramarine', name: '群青浆', code: 'PB-29', scatter: 0.3,
    curve: (l) => 0.06 + 0.5 * Math.exp(-0.5 * Math.pow((l - 455) / 35, 2)) + (l > 650 ? 0.08 : 0),
    note: '调冷调、静脉区泛青,微量使用',
  },
  {
    id: 'violet', name: '永固紫浆', code: 'PV-23', scatter: 0.28,
    curve: (l) =>
      0.05 +
      0.35 * Math.exp(-0.5 * Math.pow((l - 430) / 30, 2)) +
      0.3 * Math.exp(-0.5 * Math.pow((l - 690) / 40, 2)),
    note: '修正发黄、老人斑底色',
  },
];

export function buildPigmentLibrary(): Pigment[] {
  return SPECS.map((spec) => {
    const K = makeSpectrum();
    const S = makeSpectrum();
    for (let i = 0; i < N_BANDS; i++) {
      const R = Math.min(Math.max(spec.curve(WAVELENGTHS[i]), 0.005), 0.98);
      const ks = reflectanceToKS(R);
      S[i] = spec.scatter;
      K[i] = ks * spec.scatter;
    }
    return { id: spec.id, name: spec.name, code: spec.code, K, S, densityNote: spec.note };
  });
}

/** 序列化(K/S 转普通数组,方便存 IndexedDB / 导出 JSON) */
export function pigmentToJSON(p: Pigment) {
  return {
    id: p.id, name: p.name, code: p.code, densityNote: p.densityNote,
    K: Array.from(p.K), S: Array.from(p.S),
  };
}
export function pigmentFromJSON(j: ReturnType<typeof pigmentToJSON>): Pigment {
  return {
    id: j.id, name: j.name, code: j.code, densityNote: j.densityNote,
    K: Float64Array.from(j.K), S: Float64Array.from(j.S),
  };
}
