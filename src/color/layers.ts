/**
 * 分层上色模型:硅胶基胶背衬 + 底层/中层/表层,逐层套 Kubelka 有限厚度公式。
 * 每层可独立调色浆配比和厚度(mm)。
 */
import { Pigment, mixKS, mixS, layerOverBacking } from './km';
import { Spectrum, makeSpectrum } from './spectrum';

export interface LayerSpec {
  name: string;
  /** 该层色浆:色浆 id → 质量分数 */
  mixes: { pigmentId: string; fraction: number }[];
  thicknessMm: number;
}

export interface LayerStack {
  base: LayerSpec;    // 底层(最靠里,决定整体基调)
  mid: LayerSpec;     // 中层(血色/透明感主要来源)
  surface: LayerSpec; // 表层(肤感、雀斑所在层)
}

/** 硅胶基胶(未着色)的近似反射率:半透明乳白 */
export function siliconeBacking(): Spectrum {
  const R = makeSpectrum();
  for (let i = 0; i < R.length; i++) R[i] = 0.55;
  return R;
}

export function stackReflectance(stack: LayerStack, pigments: Pigment[]): Spectrum {
  const find = (id: string) => pigments.find((p) => p.id === id)!;
  let R = siliconeBacking();
  for (const layer of [stack.base, stack.mid, stack.surface]) {
    const ps = layer.mixes.map((m) => find(m.pigmentId));
    const ws = layer.mixes.map((m) => m.fraction);
    if (ps.length === 0 || ws.every((w) => w === 0)) continue;
    const ks = mixKS(ps, ws);
    const s = mixS(ps, ws);
    R = layerOverBacking(ks, s, layer.thicknessMm, R);
  }
  return R;
}

export function defaultStack(recipePigmentIds: string[], fractions: number[]): LayerStack {
  const mixes = recipePigmentIds.map((id, i) => ({ pigmentId: id, fraction: fractions[i] }));
  return {
    base: { name: '底层', mixes: mixes.map((m) => ({ ...m })), thicknessMm: 1.2 },
    mid: { name: '中层', mixes: mixes.map((m) => ({ ...m })), thicknessMm: 0.8 },
    surface: { name: '表层', mixes: [], thicknessMm: 0.15 },
  };
}
