/** 页面 5:光源对比(同色异谱如实呈现) */
import { db, stores, PigmentRecord, RecipeRecord } from '../data/db';
import { state } from '../state';
import { el, fmt, fmtLab, swatch, drawCurves, deltaEBadge } from '../ui/ui';
import { pigmentFromJSON } from '../color/pigments';
import { stackReflectance, defaultStack } from '../color/layers';
import { ILLUMINANTS, ILLUMINANT_MAP, spectrumToXYZ, whitePoint, Spectrum } from '../color/spectrum';
import {
  xyzToLab, xyzToSrgbDisplay, rgbToCss, labToXyz, chromaticAdapt, xyzToLinearSrgb, D65_WHITE,
} from '../color/convert';
import { deltaE2000, deltaEGrade } from '../color/deltaE';
import { mixReflectance, Pigment } from '../color/km';
import { SkinRenderer } from '../render/skin';
import { reconstructSkinReflectance } from '../color/skinrecon';

/** 反射率在该光源下的原始颜色(不做色适应 —— 保留光源色温的真实影响) */
function toLinearRgb(R: Spectrum, illumId: string): [number, number, number] {
  const illum = ILLUMINANT_MAP.get(illumId)!;
  const lin = xyzToLinearSrgb(spectrumToXYZ(R, illum));
  return [Math.max(0, lin[0]), Math.max(0, lin[1]), Math.max(0, lin[2])];
}

export async function pageLights(root: HTMLElement) {
  root.replaceChildren();
  root.append(el('h2', {}, ['光源对比 — 日光 / 店内暖光 / 办公室冷光']));

  const recipes = (await db.all<RecipeRecord>(stores.recipes)).filter(
    (r) => r.clientId === state.clientId
  );
  if (!state.clientId || recipes.length === 0) {
    root.append(el('p', { class: 'hint' }, ['请先完成配方求解(「色浆配方」页)。']));
    return;
  }
  const recipe = recipes.find((r) => r.id === state.recipeId) ?? recipes[recipes.length - 1];

  const pigmentRecs = await db.all<PigmentRecord>(stores.pigments);
  const pigments: Pigment[] = pigmentRecs.map((r) =>
    pigmentFromJSON({ id: r.id, name: r.name, code: r.code, densityNote: r.densityNote, K: r.K, S: r.S })
  );

  // 配方反射率:有分层方案用分层叠合,否则用均匀混合
  const R = recipe.stack
    ? stackReflectance(recipe.stack, pigments)
    : mixReflectance(
        recipe.pigmentIds.map((id) => pigments.find((p) => p.id === id)!),
        recipe.fractions
      );

  // ---- 三个光源并排 ----
  const grid = el('div', { class: 'lights-grid' });
  const targetRecon = reconstructSkinReflectance(recipe.targetLab);
  const results: { id: string; name: string; apparent: number; metameric: number }[] = [];

  for (const illum of ILLUMINANTS) {
    const wp = whitePoint(illum);
    const lab = xyzToLab(spectrumToXYZ(R, illum), wp);
    const skinLab = xyzToLab(spectrumToXYZ(targetRecon.R, illum), wp);
    const apparent = deltaE2000(lab, recipe.targetLab);
    const metameric = deltaE2000(lab, skinLab);
    results.push({ id: illum.id, name: illum.name, apparent, metameric });

    const recipeCss = rgbToCss(xyzToSrgbDisplay(spectrumToXYZ(R, illum), wp));
    const targetCss = rgbToCss(xyzToSrgbDisplay(spectrumToXYZ(targetRecon.R, illum), wp));

    const canvas = el('canvas', { class: 'skin-canvas small' });
    const col = el('div', { class: 'card light-col' }, [
      el('h4', {}, [illum.name]),
      el('div', { class: 'hint' }, [illum.description]),
      canvas,
      el('div', { class: 'row' }, [
        swatch(targetCss, '真实皮肤(重建)', 46),
        swatch(recipeCss, '配方', 46),
        el('div', {}, [
          el('div', {}, ['同色异谱 ', deltaEBadge(metameric)]),
          el('div', { class: 'hint' }, [`表观 ΔE ${fmt(apparent, 2)}(含光源色温影响)`]),
        ]),
      ]),
    ]);
    grid.append(col);

    try {
      const renderer = new SkinRenderer(canvas);
      const base = toLinearRgb(R, illum.id);
      renderer.params.baseColor = base;
      // 中层血色/表层色:有分层方案按层算,否则由整体色推
      const midMix = recipe.stack?.mid.mixes.filter((m) => m.fraction > 0) ?? [];
      if (midMix.length) {
        const midR = mixReflectance(
          midMix.map((m) => pigments.find((p) => p.id === m.pigmentId)!),
          midMix.map((m) => m.fraction)
        );
        renderer.params.midColor = toLinearRgb(midR, illum.id);
      } else {
        renderer.params.midColor = [base[0] * 0.95, base[1] * 0.55, base[2] * 0.5];
      }
      renderer.params.surfaceColor = [
        Math.min(1, base[0] * 1.12), Math.min(1, base[1] * 1.12), Math.min(1, base[2] * 1.1),
      ];
      renderer.params.lightColor = [1, 1, 1]; // 色温影响已在 baseColor 里
      renderer.params.backlight = 0.5;
      requestAnimationFrame(() => renderer.render());
    } catch {
      col.insertBefore(el('p', { class: 'bad-text' }, ['WebGL2 不可用,仅显示色块。']), canvas);
      canvas.remove();
    }
  }
  root.append(grid);

  // ---- 同色异谱评估 ----
  const d65Meta = results.find((r) => r.id === 'D65')!.metameric;
  const worst = Math.max(...results.slice(1).map((r) => r.metameric));
  const mi = worst;
  const risk =
    mi < 1 ? ['ok-text', '低风险:换光源后与真实皮肤的差异小于 1,顾客在户外/办公室看不出问题'] :
    mi < 2.5 ? ['warn-text', '中风险:换光源后差异可察觉,建议调整色浆组合(增减氧化铁比例)重新求解'] :
               ['bad-text', '高风险:典型同色异谱!店里看着准,出门就露馅 —— 这是返工的主要来源,务必重配'];

  const summary = el('div', { class: 'card' }, [
    el('h3', {}, ['同色异谱评估(如实计算)']),
    el('table', { class: 'grid' }, [
      el('tr', {}, [
        el('th', {}, ['光源']),
        el('th', {}, ['同色异谱 ΔE00(vs 重建皮肤)']),
        el('th', {}, ['表观 ΔE00(vs D65 目标 Lab)']),
      ]),
      ...results.map((r) =>
        el('tr', {}, [
          el('td', {}, [r.name]),
          el('td', {}, [deltaEBadge(r.metameric)]),
          el('td', {}, [fmt(r.apparent, 2)]),
        ])
      ),
    ]),
    el('p', {}, [`同色异谱指数 = ${fmt(mi, 2)}(D65 下残余 ${fmt(d65Meta, 2)})`]),
    el('p', { class: risk[0] }, [risk[1]]),
    el('p', { class: 'hint' }, [
      '表观 ΔE 包含光源色温本身的影响(真实皮肤在暖光下也偏暖),不代表配色失败;' +
      '同色异谱 ΔE 是配方与皮肤光谱在同一光源下的差异,才是"出门露馅"的真实风险。' +
      `皮肤光谱由目标 Lab 用黑色素/血红蛋白基函数重建,重建残差 ${fmt(targetRecon.residualDeltaE, 2)}。`,
    ]),
  ]);
  root.append(summary);

  // ---- 光谱图:配方反射率 + 三个光源 SPD ----
  const spdCanvas = el('canvas', { style: 'width:100%;height:200px' });
  drawCurves(spdCanvas, [
    { data: R, color: '#ff7f50', label: '配方反射率' },
    { data: targetRecon.R, color: '#4da3ff', label: '重建皮肤光谱' },
    ...ILLUMINANTS.map((i, k) => ({
      data: i.spd, color: ['#ffd24d', '#ff9a3c', '#6db6ff'][k], label: i.name, dashed: true,
    })),
  ], { yMax: 1 });
  root.append(el('div', { class: 'card' }, [
    el('h3', {}, ['为什么同色异谱:反射率 × 光源 SPD']),
    spdCanvas,
    el('p', { class: 'hint' }, [
      '荧光灯的窄带发射峰(436/546/611nm)落在配方反射率曲线的陡坡上时,微小的光谱差异就会被放大 —— 曲线越陡的波段越危险。',
    ]),
  ]));
}
