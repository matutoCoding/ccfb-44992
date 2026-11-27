/** 页面 2:肤色采样(照片导入、色卡校正、分区点取) */
import { db, stores, PhotoRecord, SampleRecord } from '../data/db';
import { state } from '../state';
import { el, fmtLab, swatch } from '../ui/ui';
import {
  autoCalibrateGenerated, applyCalibration, computeCalibration, sampleAt, Calibration,
} from '../photo/calibrate';
import { srgb255ToLab, rgbToCss } from '../color/convert';
import type { SampleRegion } from '../data/types';

const REGIONS: SampleRegion[] = ['手背', '掌心', '指节', '指甲床'];

type CalibMode = 'none' | 'pick-white' | 'pick-black';

export async function pageSampling(root: HTMLElement) {
  root.replaceChildren();
  root.append(el('h2', {}, ['肤色采样']));

  if (!state.clientId) {
    root.append(el('p', { class: 'hint' }, ['请先在「客户档案」选择当前客户。']));
    return;
  }

  const photos = (await db.all<PhotoRecord>(stores.photos)).filter(
    (p) => p.clientId === state.clientId
  );
  const samples = (await db.all<SampleRecord>(stores.samples)).filter(
    (s) => s.clientId === state.clientId
  );

  // ---- 照片导入 ----
  const fileIn = el('input', { type: 'file', accept: 'image/*' });
  const uploadBtn = el('button', {}, ['导入健侧手照片']);
  uploadBtn.onclick = () => fileIn.click();
  fileIn.onchange = async () => {
    const f = fileIn.files?.[0];
    if (!f) return;
    const dataUrl = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result as string);
      r.readAsDataURL(f);
    });
    await db.put(stores.photos, {
      clientId: state.clientId!, name: f.name, dataUrl,
      hasColorCard: false, calibrated: false, createdAt: new Date().toISOString(),
    });
    pageSampling(root);
  };
  root.append(el('div', { class: 'card row' }, [
    uploadBtn, fileIn,
    el('span', { class: 'hint' }, ['照片里带色卡可自动白平衡;没有色卡可手动点白/黑参考点。']),
  ]));
  fileIn.style.display = 'none';

  if (photos.length === 0) {
    root.append(el('p', { class: 'hint' }, ['还没有照片。']));
    return;
  }

  // ---- 照片选择 ----
  let photo = photos[photos.length - 1];
  const photoSel = el('select', {}, photos.map((p) =>
    el('option', { value: String(p.id) }, [`${p.name}${p.calibrated ? '(已校正)' : ''}`])
  ));
  photoSel.value = String(photo.id);
  photoSel.onchange = () => {
    photo = photos.find((p) => String(p.id) === photoSel.value)!;
    loadPhoto();
  };

  const canvas = el('canvas', { class: 'photo-canvas' });
  const status = el('div', { class: 'hint' });
  const regionBar = el('div', { class: 'row' });
  let region: SampleRegion = '手背';
  for (const r of REGIONS) {
    const b = el('button', { class: r === region ? 'primary' : '' }, [r]);
    b.onclick = () => {
      region = r;
      [...regionBar.children].forEach((c, i) =>
        (c as HTMLElement).className = REGIONS[i] === region ? 'primary' : '');
    };
    regionBar.append(b);
  }

  const autoBtn = el('button', {}, ['色卡自动校正']);
  const manualBtn = el('button', {}, ['手动校正(点白块)']);
  const sampleTableWrap = el('div');

  let rawImg: ImageData | null = null;
  let cal: Calibration | null = null;
  let calibMode: CalibMode = 'none';
  let pickedWhite: [number, number, number] | null = null;
  const markers: { x: number; y: number; label: string }[] = [];

  async function loadPhoto() {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = photo.dataUrl; });
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    rawImg = ctx.getImageData(0, 0, canvas.width, canvas.height);
    cal = null;
    markers.length = 0;
    // 已有采样点显示为标记
    for (const s of samples.filter((s) => s.photoId === photo.id)) {
      markers.push({ x: s.x, y: s.y, label: s.region });
    }
    redraw();
    status.textContent = photo.calibrated
      ? '此照片已做过色卡校正。点击照片可在当前区域类目下采样。'
      : '未校正。建议先做色卡校正再采样。';
    renderSampleTable();
  }

  function currentImage(): ImageData {
    return cal ? applyCalibration(rawImg!, cal) : rawImg!;
  }

  function redraw() {
    const ctx = canvas.getContext('2d')!;
    ctx.putImageData(currentImage(), 0, 0);
    for (const m of markers) {
      const x = m.x * canvas.width, y = m.y * canvas.height;
      ctx.strokeStyle = '#0ff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.lineTo(x + 14, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y - 14); ctx.lineTo(x, y + 14); ctx.stroke();
      ctx.fillStyle = '#0ff';
      ctx.font = '13px system-ui';
      ctx.fillText(m.label, x + 12, y - 12);
    }
  }

  autoBtn.onclick = () => {
    if (!rawImg) return;
    try {
      cal = autoCalibrateGenerated(rawImg);
      status.textContent =
        `自动校正完成。增益 RGB=(${cal.gain.map((g) => g.toFixed(3)).join(', ')}),` +
        (cal.grayResidual >= 0 ? `灰块残差 ${cal.grayResidual.toFixed(1)}(越小越好)` : '');
      redraw();
    } catch {
      status.textContent = '未识别到内置色卡布局,请用手动校正(点白块→点黑块)。';
    }
  };

  manualBtn.onclick = () => {
    calibMode = 'pick-white';
    pickedWhite = null;
    status.textContent = '手动校正:请点击照片上的白色参考块。';
  };

  canvas.onclick = async (ev) => {
    if (!rawImg) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;

    if (calibMode === 'pick-white') {
      pickedWhite = sampleAt(rawImg, nx, ny, 8);
      calibMode = 'pick-black';
      status.textContent = `白块 RGB=(${pickedWhite.map(Math.round).join(',')}),再点黑色参考块。`;
      return;
    }
    if (calibMode === 'pick-black' && pickedWhite) {
      const black = sampleAt(rawImg, nx, ny, 8);
      cal = computeCalibration(pickedWhite, black);
      calibMode = 'none';
      status.textContent = `手动校正完成。增益 RGB=(${cal.gain.map((g) => g.toFixed(3)).join(', ')})。`;
      redraw();
      return;
    }

    // 采样
    const rgb = sampleAt(currentImage(), nx, ny);
    const lab = srgb255ToLab(rgb[0], rgb[1], rgb[2]);
    await db.put(stores.samples, {
      clientId: state.clientId!, photoId: photo.id!, region,
      x: nx, y: ny, rgb, lab, createdAt: new Date().toISOString(),
    });
    markers.push({ x: nx, y: ny, label: region });
    redraw();
    await renderSampleTable();
  };

  async function renderSampleTable() {
    const all = (await db.all<SampleRecord>(stores.samples)).filter(
      (s) => s.clientId === state.clientId
    );
    const table = el('table', { class: 'grid' });
    table.append(el('tr', {}, [
      el('th', {}, ['区域']), el('th', {}, ['色块']), el('th', {}, ['RGB']),
      el('th', {}, ['Lab (D65)']), el('th', {}, ['']),
    ]));
    for (const s of all.sort((a, b) => REGIONS.indexOf(a.region) - REGIONS.indexOf(b.region))) {
      const del = el('button', { class: 'danger' }, ['删']);
      del.onclick = async () => { await db.del(stores.samples, s.id!); pageSampling(root); };
      table.append(el('tr', {}, [
        el('td', {}, [s.region]),
        el('td', {}, [swatch(rgbToCss([s.rgb[0] / 255, s.rgb[1] / 255, s.rgb[2] / 255]), '', 26)]),
        el('td', {}, [s.rgb.join(', ')]),
        el('td', {}, [fmtLab(s.lab)]),
        el('td', {}, [del]),
      ]));
    }
    sampleTableWrap.replaceChildren(
      el('h3', {}, ['已存采样点(Lab 已按 D65 换算)']), table,
      el('p', { class: 'hint' }, ['手背/掌心/指节/指甲床分开取,配方页选目标色时按区域选。']),
    );
  }

  root.append(
    el('div', { class: 'card' }, [
      el('div', { class: 'row' }, [el('label', {}, ['照片:']), photoSel, autoBtn, manualBtn]),
      el('div', { class: 'row' }, [el('label', {}, ['采样区域:']), regionBar]),
      canvas, status,
    ]),
    el('div', { class: 'card' }, [sampleTableWrap]),
  );

  await loadPhoto();
}
