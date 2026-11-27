/** 页面 3:色浆库 + 配方求解 */
import { db, stores, PigmentRecord, SampleRecord, RecipeRecord } from '../data/db';
import { state } from '../state';
import { el, fmt, fmtLab, swatch, drawCurves, deltaEBadge } from '../ui/ui';
import { pigmentFromJSON } from '../color/pigments';
import { solveRecipe, RecipeResult } from '../color/solver';
import { mixReflectance } from '../color/km';
import { ILLUMINANT_MAP, spectrumToXYZ, whitePoint } from '../color/spectrum';
import { xyzToLab, xyzToSrgbDisplay, rgbToCss, Lab, labToXyz } from '../color/convert';
import { deltaEGrade } from '../color/deltaE';
import type { Pigment } from '../color/km';

const DEFAULT_SET = ['ti-white', 'yellow-oxide', 'red-oxide', 'burnt-umber', 'carbon-black', 'capillary-red'];

export async function pagePigments(root: HTMLElement) {
  root.replaceChildren();
  root.append(el('h2', {}, ['色浆库与配方求解']));

  const pigmentRecs = await db.all<PigmentRecord>(stores.pigments);
  const pigments: Pigment[] = pigmentRecs.map((r) =>
    pigmentFromJSON({ id: r.id, name: r.name, code: r.code, densityNote: r.densityNote, K: r.K, S: r.S })
  );

  // ---- 色浆库一览 ----
  const libTable = el('table', { class: 'grid' });
  libTable.append(el('tr', {}, [
    el('th', {}, ['选用']), el('th', {}, ['代号']), el('th', {}, ['名称']),
    el('th', {}, ['反射率曲线']), el('th', {}, ['备注']),
  ]));
  const checks = new Map<string, HTMLInputElement>();
  for (const p of pigments) {
    const cb = el('input', { type: 'checkbox' }) as HTMLInputElement;
    cb.checked = DEFAULT_SET.includes(p.id);
    checks.set(p.id, cb);
    const spark = el('canvas', { style: 'width:180px;height:44px' });
    libTable.append(el('tr', {}, [
      el('td', {}, [cb]), el('td', {}, [p.code]), el('td', {}, [p.name]),
      el('td', {}, [spark]), el('td', { class: 'hint' }, [p.densityNote]),
    ]));
    requestAnimationFrame(() => {
      const R = mixReflectance([p], [1]);
      drawCurves(spark, [{ data: R, color: '#4da3ff', label: '' }], { yMax: 1 });
    });
  }
  root.append(el('div', { class: 'card' }, [
    el('h3', {}, ['色浆库(吸收 K / 散射 S 光谱已录入)']), libTable,
    el('p', { class: 'hint' }, ['曲线为该色浆无限厚反射率。实际门店接入分光光度计后,用实测 K/S 替换即可获得仪器级精度。']),
  ]));

  // ---- 配方求解 ----
  if (!state.clientId) {
    root.append(el('p', { class: 'hint' }, ['选择当前客户后,可对其采样点求解配方。']));
    return;
  }
  const samples = (await db.all<SampleRecord>(stores.samples)).filter(
    (s) => s.clientId === state.clientId
  );
  if (samples.length === 0) {
    root.append(el('p', { class: 'hint' }, ['当前客户还没有肤色采样,请先到「肤色采样」页取点。']));
    return;
  }

  const sampleSel = el('select', {}, samples.map((s) =>
    el('option', { value: String(s.id) }, [`${s.region} — ${fmtLab(s.lab)}`])
  ));
  const pctIn = el('input', { type: 'number', value: '4', min: '0.5', max: '15', step: '0.5', style: 'width:64px' });
  const metaCb = el('input', { type: 'checkbox' }) as HTMLInputElement;
  metaCb.checked = true;
  const solveBtn = el('button', { class: 'primary' }, ['求解配方']);
  const resultWrap = el('div');

  solveBtn.onclick = () => {
    const sample = samples.find((s) => String(s.id) === sampleSel.value)!;
    const chosen = pigments.filter((p) => checks.get(p.id)!.checked);
    if (chosen.length < 3) return alert('至少选 3 种色浆');
    const pct = parseFloat(pctIn.value) || 4;
    const t0 = performance.now();
    const res = solveRecipe(chosen, sample.lab as Lab, pct, metaCb.checked);
    const ms = (performance.now() - t0).toFixed(0);
    renderResult(res, sample.id!, chosen, pct, ms);
  };

  function renderResult(res: RecipeResult, sampleId: number, chosen: Pigment[], pct: number, ms: string) {
    const d65 = ILLUMINANT_MAP.get('D65')!;
    const wp = whitePoint(d65);
    const targetRgb = rgbToCss(xyzToSrgbDisplay(labToXyz(res.targetLab, wp), wp));
    const recipeRgb = rgbToCss(xyzToSrgbDisplay(
      spectrumToXYZ(res.reflectance, d65), wp));

    const gramsTable = el('table', { class: 'grid' });
    gramsTable.append(el('tr', {}, [
      el('th', {}, ['色浆']), el('th', {}, ['比例 %']), el('th', {}, [`每 100g 基胶克数(色浆总量 ${pct}%)`]),
    ]));
    res.gramsPer100g.forEach((g, i) => {
      const p = chosen[i];
      gramsTable.append(el('tr', {}, [
        el('td', {}, [`${p.code} ${p.name}`]),
        el('td', {}, [fmt(res.fractions[i] * 100, 2)]),
        el('td', {}, [fmt(g.grams, 3) + ' g']),
      ]));
    });

    const illumTable = el('table', { class: 'grid' });
    illumTable.append(el('tr', {}, [
      el('th', {}, ['光源']), el('th', {}, ['配方 Lab']),
      el('th', {}, ['表观 ΔE00(vs D65 目标)']), el('th', {}, ['同色异谱 ΔE00(vs 重建皮肤)']),
    ]));
    for (const pi of res.perIlluminant) {
      illumTable.append(el('tr', {}, [
        el('td', {}, [pi.name]),
        el('td', {}, [fmtLab(pi.lab)]),
        el('td', {}, [deltaEBadge(pi.deltaE)]),
        el('td', {}, [deltaEBadge(pi.metamericDeltaE)]),
      ]));
    }

    const curveCanvas = el('canvas', { style: 'width:100%;height:190px' });
    requestAnimationFrame(() => {
      drawCurves(curveCanvas, [
        { data: res.reflectance, color: '#ff7f50', label: '配方反射率' },
        { data: res.targetReflectance, color: '#4da3ff', label: '重建皮肤光谱', dashed: true },
      ], { yMax: 1 });
    });

    const saveBtn = el('button', { class: 'primary' }, ['保存配方']);
    saveBtn.onclick = async () => {
      const rec: RecipeRecord = {
        clientId: state.clientId!, sampleId,
        name: `${new Date().toLocaleString()} 配方`,
        pigmentIds: res.pigmentIds, fractions: res.fractions,
        gramsPer100g: res.gramsPer100g, totalPigmentPct: res.totalPigmentPct,
        targetLab: res.targetLab, d65Lab: res.d65Lab, d65DeltaE: res.d65DeltaE,
        perIlluminant: res.perIlluminant.map((p) => ({
          id: p.id, name: p.name, deltaE: p.deltaE, metamericDeltaE: p.metamericDeltaE,
        })),
        metamerismIndex: res.metamerismIndex,
        createdAt: new Date().toISOString(),
      };
      const id = await db.put(stores.recipes, rec);
      state.recipeId = id as number;
      saveBtn.textContent = `已保存(#${id}),可到「分层上色」继续`;
      saveBtn.setAttribute('disabled', '');
    };

    resultWrap.replaceChildren(
      el('h3', {}, [`求解结果(Levenberg-Marquardt,${res.iterations} 次迭代,${ms}ms)`]),
      el('div', { class: 'row' }, [
        swatch(targetRgb, `目标 ${fmtLab(res.targetLab)}`, 64),
        swatch(recipeRgb, `配方 ${fmtLab(res.d65Lab)}`, 64),
        el('div', {}, [
          el('div', {}, [deltaEBadge(res.d65DeltaE), ` ${deltaEGrade(res.d65DeltaE)}`]),
          el('div', { class: res.d65DeltaE < 2 ? 'ok-text' : 'bad-text' }, [
            res.d65DeltaE < 2 ? '✓ 达到 ΔE<2 验收标准' : '✗ 未达标,可增选色浆或调整总量后重解',
          ]),
          el('div', { class: 'hint' }, [
            `同色异谱指数(非 D65 光源下 vs 重建皮肤的最大 ΔE00):${fmt(res.metamerismIndex, 2)}` +
            ` · 皮肤光谱重建残差 ${fmt(res.targetReconResidual, 2)}`,
          ]),
        ]),
      ]),
      el('h4', {}, ['配比(按质量)']), gramsTable,
      el('h4', {}, ['换光源表现(如实计算,不修饰)']), illumTable,
      el('h4', {}, ['反射率光谱']), curveCanvas,
      saveBtn,
    );
  }

  root.append(el('div', { class: 'card' }, [
    el('h3', {}, ['目标肤色与求解']),
    el('div', { class: 'row' }, [
      el('label', {}, ['目标采样点:']), sampleSel,
      el('label', {}, ['色浆总量 %:']), pctIn,
      el('label', { class: 'hint' }, [metaCb, ' 多光源优化(压低同色异谱,推荐)']),
      solveBtn,
    ]),
    resultWrap,
  ]));

  // 已有配方列表
  const recipes = (await db.all<RecipeRecord>(stores.recipes)).filter(
    (r) => r.clientId === state.clientId
  );
  if (recipes.length) {
    const t = el('table', { class: 'grid' });
    t.append(el('tr', {}, [
      el('th', {}, ['#']), el('th', {}, ['时间']), el('th', {}, ['D65 ΔE00']),
      el('th', {}, ['同色异谱指数']), el('th', {}, ['']),
    ]));
    for (const r of recipes.sort((a, b) => (b.id ?? 0) - (a.id ?? 0))) {
      const use = el('button', {}, [state.recipeId === r.id ? '✓ 当前配方' : '用于分层/光源']);
      use.onclick = () => { state.recipeId = r.id!; pagePigments(root); };
      t.append(el('tr', {}, [
        el('td', {}, [String(r.id)]),
        el('td', {}, [r.name]),
        el('td', {}, [deltaEBadge(r.d65DeltaE)]),
        el('td', {}, [fmt(r.metamerismIndex, 2)]),
        el('td', {}, [use]),
      ]));
    }
    root.append(el('div', { class: 'card' }, [el('h3', {}, ['已保存配方']), t]));
  }
}
