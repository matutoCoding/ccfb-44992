/** 数值自测:三种肤色的目标 Lab,求解配方,验证 D65 ΔE00 < 2,并打印换光源表现 */
import { buildPigmentLibrary } from '../src/color/pigments';
import { solveRecipe } from '../src/color/solver';
import { srgb255ToLab } from '../src/color/convert';

const pigments = buildPigmentLibrary().filter((p) =>
  ['ti-white', 'yellow-oxide', 'red-oxide', 'burnt-umber', 'carbon-black', 'capillary-red'].includes(p.id)
);

const tones: [string, [number, number, number]][] = [
  ['浅肤色', [232, 190, 172]],
  ['中肤色', [198, 148, 118]],
  ['深肤色', [122, 80, 60]],
];

let allOk = true;
for (const [name, rgb] of tones) {
  const target = srgb255ToLab(...rgb);
  for (const multi of [false, true]) {
    const res = solveRecipe(pigments, target, 4, multi);
    const ok = res.d65DeltaE < 2;
    allOk = allOk && ok;
    console.log(
      `${name}${multi ? '(多光源优化)' : '(仅 D65)    '} 目标 L*${target.L.toFixed(1)}` +
      ` | D65 ΔE00=${res.d65DeltaE.toFixed(3)} ${ok ? 'OK' : 'FAIL'}` +
      ` | 同色异谱ΔE 暖光=${res.perIlluminant[1].metamericDeltaE.toFixed(2)} 冷光=${res.perIlluminant[2].metamericDeltaE.toFixed(2)}` +
      ` | 重建残差=${res.targetReconResidual.toFixed(3)}`
    );
    console.log(
      '   配比: ' +
        res.gramsPer100g.map((g, i) => `${pigments[i].code}=${g.grams.toFixed(3)}g`).join(' ')
    );
  }
}
process.exit(allOk ? 0 : 1);
