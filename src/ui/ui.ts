/** 小工具:DOM 构建、画布图表(反射率曲线、色块) */
import { Spectrum, WAVELENGTHS, Illuminant, spectrumToXYZ, whitePoint } from '../color/spectrum';
import { xyzToSrgbDisplay, rgbToCss, Lab } from '../color/convert';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  children: (Node | string)[] = []
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) (e as any)[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) e.append(c);
  return e;
}

export function fmt(n: number, digits = 2): string {
  return n.toFixed(digits);
}

export function fmtLab(lab: Lab): string {
  return `L* ${fmt(lab.L, 1)}  a* ${fmt(lab.a, 1)}  b* ${fmt(lab.b, 1)}`;
}

/** 反射率/SPD 曲线图 */
export function drawCurves(
  canvas: HTMLCanvasElement,
  curves: { data: ArrayLike<number>; color: string; label: string; dashed?: boolean }[],
  opts: { yMax?: number; yLabel?: string } = {}
) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 480;
  const H = canvas.clientHeight || 180;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, W, H);

  const padL = 34, padR = 8, padT = 10, padB = 22;
  const yMax = opts.yMax ?? 1;
  const xOf = (i: number, n: number) => padL + (i / (n - 1)) * (W - padL - padR);
  const yOf = (v: number) => padT + (1 - v / yMax) * (H - padT - padB);

  // 网格 + 波长刻度
  ctx.strokeStyle = 'rgba(128,128,128,0.25)';
  ctx.fillStyle = 'rgba(128,128,128,0.9)';
  ctx.font = '10px system-ui';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const y = yOf((g / 4) * yMax);
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    ctx.fillText(((g / 4) * yMax).toFixed(2), 4, y + 3);
  }
  for (let wl = 400; wl <= 700; wl += 50) {
    const x = xOf((wl - 400) / 10, 31);
    ctx.fillText(String(wl), x - 8, H - 8);
  }

  for (const c of curves) {
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 1.8;
    ctx.setLineDash(c.dashed ? [5, 4] : []);
    ctx.beginPath();
    const n = c.data.length;
    for (let i = 0; i < n; i++) {
      const x = xOf(i, n), y = yOf(Math.min(c.data[i], yMax));
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // 图例
  let lx = padL + 6;
  for (const c of curves) {
    ctx.fillStyle = c.color;
    ctx.fillRect(lx, 4, 10, 3);
    ctx.fillStyle = 'rgba(160,160,160,1)';
    ctx.fillText(c.label, lx + 14, 9);
    lx += 14 + ctx.measureText(c.label).width + 16;
  }
  void WAVELENGTHS;
}

/** 光谱 → 屏幕色 css(指定光源) */
export function spectrumCss(R: Spectrum, illum: Illuminant): string {
  const xyz = spectrumToXYZ(R, illum);
  return rgbToCss(xyzToSrgbDisplay(xyz, whitePoint(illum)));
}

/** 色块元素 */
export function swatch(css: string, label = '', size = 44): HTMLElement {
  const s = el('div', { class: 'swatch', style: `background:${css};width:${size}px;height:${size}px` });
  if (label) {
    const wrap = el('div', { class: 'swatch-wrap' }, [s, el('div', { class: 'swatch-label' }, [label])]);
    return wrap;
  }
  return s;
}

export function deltaEBadge(de: number): HTMLElement {
  const cls = de < 2 ? 'ok' : de < 3.5 ? 'warn' : 'bad';
  return el('span', { class: `de-badge ${cls}` }, [`ΔE00 ${fmt(de, 2)}`]);
}
