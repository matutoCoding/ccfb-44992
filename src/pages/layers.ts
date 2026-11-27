/** 页面 4:分层上色(三层结构 + 实时皮肤渲染) */
import { db, stores, PigmentRecord, RecipeRecord } from '../data/db';
import { state } from '../state';
import { el, fmt, fmtLab, drawCurves, deltaEBadge } from '../ui/ui';
import { pigmentFromJSON } from '../color/pigments';
import { LayerStack, LayerSpec, stackReflectance, defaultStack } from '../color/layers';
import { ILLUMINANT_MAP, spectrumToXYZ, whitePoint, Spectrum } from '../color/spectrum';
import { xyzToLab, chromaticAdapt, xyzToLinearSrgb, D65_WHITE } from '../color/convert';
import { deltaE2000 } from '../color/deltaE';
import { mixReflectance, Pigment } from '../color/km';
import { SkinRenderer } from '../render/skin';

function spectrumToLinearRgb(R: Spectrum, illumId = 'D65'): [number, number, number] {
  const illum = ILLUMINANT_MAP.get(illumId)!;
  const xyz = spectrumToXYZ(R, illum);
  const adapted = chromaticAdapt(xyz, whitePoint(illum), D65_WHITE);
  const lin = xyzToLinearSrgb(adapted);
  return [Math.max(0, lin[0]), Math.max(0, lin[1]), Math.max(0, lin[2])];
}

export async function pageLayers(root: HTMLElement) {
  root.replaceChildren();
  root.append(el('h2', {}, ['分层上色(底层 / 中层 / 表层)']));

  const recipes = (await db.all<RecipeRecord>(stores.recipes)).filter(
    (r) => r.clientId === state.clientId
  );
  if (!state.clientId || recipes.length === 0) {
    root.append(el('p', { class: 'hint' }, ['请先在「色浆配方」页为当前客户求解并保存一个配方。']));
    return;
  }
  const recipe = recipes.find((r) => r.id === state.recipeId) ?? recipes[recipes.length - 1];
  state.recipeId = recipe.id!;

  const pigmentRecs = await db.all<PigmentRecord>(stores.pigments);
  const pigments: Pigment[] = pigmentRecs.map((r) =>
    pigmentFromJSON({ id: r.id, name: r.name, code: r.code, densityNote: r.densityNote, K: r.K, S: r.S })
  );

  const stack: LayerStack = recipe.stack
    ? (JSON.parse(JSON.stringify(recipe.stack)) as LayerStack)
    : defaultStack(recipe.pigmentIds, recipe.fractions);

  // ---- 渲染器 ----
  const canvas = el('canvas', { class: 'skin-canvas' });
  let renderer: SkinRenderer | null = null;
  try {
    renderer = new SkinRenderer(canvas);
  } catch (e) {
    root.append(el('p', { class: 'bad-text' }, [String(e)]));
  }

  const resultLine = el('div');
  const curveCanvas = el('canvas', { style: 'width:100%;height:170px' });

  function layerMixReflectance(layer: LayerSpec): Spectrum | null {
    const active = layer.mixes.filter((m) => m.fraction > 0);
    if (!active.length) return null;
    return mixReflectance(
      active.map((m) => pigments.find((p) => p.id === m.pigmentId)!),
      active.map((m) => m.fraction)
    );
  }

  function recompute() {
    const R = stackReflectance(stack, pigments);
    const d65 = ILLUMINANT_MAP.get('D65')!;
    const lab = xyzToLab(spectrumToXYZ(R, d65), whitePoint(d65));
    const de = deltaE2000(lab, recipe.targetLab);
    resultLine.replaceChildren(
      el('span', {}, [`分层后 D65 颜色:${fmtLab(lab)}  `]),
      deltaEBadge(de),
      el('span', { class: 'hint' }, [
        de < 2 ? '  ✓ 仍在 ΔE<2 内' : '  ⚠ 分层改变了颜色,微调各层厚度或配比',
      ])
    );
    drawCurves(curveCanvas, [{ data: R, color: '#ff7f50', label: '分层叠合反射率' }], { yMax: 1 });

    if (renderer) {
      const p = renderer.params;
      p.baseColor = spectrumToLinearRgb(R);
      const midR = layerMixReflectance(stack.mid);
      if (midR) p.midColor = spectrumToLinearRgb(midR);
      const surfR = layerMixReflectance(stack.surface);
      p.surfaceColor = surfR ? spectrumToLinearRgb(surfR) : [0.85, 0.72, 0.66];
      renderer.render();
    }
  }

  // ---- 层编辑器 ----
  function layerEditor(layer: LayerSpec, layerKey: 'base' | 'mid' | 'surface'): HTMLElement {
    const wrap = el('div', { class: 'layer-editor' });
    const title = el('h4', {}, [`${layer.name} — 厚度 ${layer.thicknessMm.toFixed(2)} mm`]);

    const thick = el('input', {
      type: 'range', min: '0.05', max: '3', step: '0.05',
      value: String(layer.thicknessMm), style: 'width:100%',
    });
    thick.oninput = () => {
      layer.thicknessMm = parseFloat(thick.value);
      title.textContent = `${layer.name} — 厚度 ${layer.thicknessMm.toFixed(2)} mm`;
      recompute();
    };

    const mixWrap = el('div');
    function renderMixes() {
      mixWrap.replaceChildren();
      layer.mixes.forEach((m, idx) => {
        const sel = el('select', {}, pigments.map((p) =>
          el('option', { value: p.id, selected: p.id === m.pigmentId ? '' : undefined as any },
            [`${p.code} ${p.name}`])
        ));
        sel.value = m.pigmentId;
        sel.onchange = () => { m.pigmentId = sel.value; recompute(); };
        const w = el('input', {
          type: 'number', min: '0', max: '1', step: '0.01',
          value: String(m.fraction), style: 'width:64px',
        });
        w.oninput = () => { m.fraction = parseFloat(w.value) || 0; recompute(); };
        const del = el('button', { class: 'danger' }, ['×']);
        del.onclick = () => { layer.mixes.splice(idx, 1); renderMixes(); recompute(); };
        mixWrap.append(el('div', { class: 'row' }, [sel, w, del]));
      });
      const add = el('button', {}, ['+ 加色浆']);
      add.onclick = () => {
        layer.mixes.push({ pigmentId: pigments[0].id, fraction: 0.1 });
        renderMixes(); recompute();
      };
      mixWrap.append(add);
    }
    renderMixes();

    wrap.append(title, thick, mixWrap);
    if (layerKey === 'mid') {
      wrap.append(el('div', { class: 'hint' }, ['中层决定血色/透明感,常用毛细血管红。']));
    }
    if (layerKey === 'surface') {
      wrap.append(el('div', { class: 'hint' }, ['表层最薄,决定肤感;可留空(纯硅胶)。']));
    }
    return wrap;
  }

  // ---- 渲染参数滑杆 ----
  function slider(label: string, get: () => number, set: (v: number) => void): HTMLElement {
    const s = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(get()) });
    const lab = el('span', {}, [`${label} ${get().toFixed(2)}`]);
    s.oninput = () => {
      set(parseFloat(s.value));
      lab.textContent = `${label} ${parseFloat(s.value).toFixed(2)}`;
      renderer?.render();
    };
    return el('div', { class: 'row' }, [lab, s]);
  }

  const saveBtn = el('button', { class: 'primary' }, ['保存分层方案到配方']);
  saveBtn.onclick = async () => {
    recipe.stack = JSON.parse(JSON.stringify(stack));
    await db.put(stores.recipes, recipe);
    saveBtn.textContent = '已保存 ✓';
    setTimeout(() => (saveBtn.textContent = '保存分层方案到配方'), 1500);
  };

  root.append(
    el('div', { class: 'card' }, [
      el('div', { class: 'hint' }, [`当前配方:#${recipe.id} ${recipe.name} — 目标 ${fmtLab(recipe.targetLab)}`]),
      resultLine,
    ]),
    el('div', { class: 'layers-layout' }, [
      el('div', { class: 'card' }, [
        layerEditor(stack.base, 'base'),
        layerEditor(stack.mid, 'mid'),
        layerEditor(stack.surface, 'surface'),
        saveBtn,
      ]),
      el('div', { class: 'card' }, [
        el('h4', {}, ['实时皮肤渲染(WebGL2 次表面散射)']),
        canvas,
        renderer ? el('div', {}, [
          slider('次表面散射', () => renderer!.params.sss, (v) => (renderer!.params.sss = v)),
          slider('背光(看指尖透红)', () => renderer!.params.backlight, (v) => (renderer!.params.backlight = v)),
          slider('静脉', () => renderer!.params.vein, (v) => (renderer!.params.vein = v)),
          slider('雀斑', () => renderer!.params.freckle, (v) => (renderer!.params.freckle = v)),
          slider('皱纹', () => renderer!.params.wrinkle, (v) => (renderer!.params.wrinkle = v)),
          slider('毛孔', () => renderer!.params.pore, (v) => (renderer!.params.pore = v)),
          slider('指纹', () => renderer!.params.fingerprint, (v) => (renderer!.params.fingerprint = v)),
          slider('高光粗糙度', () => renderer!.params.roughness, (v) => (renderer!.params.roughness = v)),
        ]) : el('div'),
        el('h4', {}, ['叠合反射率']), curveCanvas,
      ]),
    ])
  );

  recompute();
}
