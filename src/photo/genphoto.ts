/**
 * 测试照片生成器:canvas 画一只带色卡的手背/掌心,三种肤色,
 * 其中一张故意加暖色偏,模拟店里暖光下拍的照片(用来验证色卡校正)。
 */

export interface CardLayout {
  x: number; y: number; patch: number; gap: number;
  /** 各色块中心(相对照片像素) */
  patches: { name: string; cx: number; cy: number; rgb: [number, number, number] }[];
}

export const PHOTO_W = 640;
export const PHOTO_H = 480;

const CARD_PATCHES: [string, [number, number, number]][] = [
  ['白', [238, 238, 238]],
  ['灰', [128, 128, 128]],
  ['黑', [22, 22, 22]],
  ['红', [180, 40, 40]],
  ['绿', [60, 140, 70]],
  ['蓝', [50, 70, 160]],
];

export function cardLayout(): CardLayout {
  const x = 16, y = 16, patch = 44, gap = 6;
  return {
    x, y, patch, gap,
    patches: CARD_PATCHES.map(([name, rgb], i) => ({
      name, rgb, cx: x + i * (patch + gap) + patch / 2, cy: y + patch / 2,
    })),
  };
}

export interface SkinTone {
  id: string;
  name: string;
  base: [number, number, number];
  palm: [number, number, number];
  nail: [number, number, number];
  knuckle: [number, number, number];
}

export const SKIN_TONES: SkinTone[] = [
  { id: 'light', name: '浅肤色(Fitzpatrick II)', base: [232, 190, 172], palm: [240, 205, 185], nail: [245, 205, 200], knuckle: [222, 172, 150] },
  { id: 'medium', name: '中肤色(Fitzpatrick III–IV)', base: [198, 148, 118], palm: [215, 168, 138], nail: [225, 175, 165], knuckle: [185, 132, 102] },
  { id: 'dark', name: '深肤色(Fitzpatrick V)', base: [122, 80, 60], palm: [168, 118, 92], nail: [180, 130, 115], knuckle: [108, 68, 50] },
];

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawHand(ctx: CanvasRenderingContext2D, tone: SkinTone, palmSide: boolean) {
  const skin = palmSide ? tone.palm : tone.base;
  const css = (c: [number, number, number], dl = 0) =>
    `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v + dl)))).join(',')})`;

  ctx.save();
  ctx.translate(0, 30);

  // 手掌/手背主体
  const grad = ctx.createRadialGradient(320, 330, 40, 320, 330, 260);
  grad.addColorStop(0, css(skin, 12));
  grad.addColorStop(1, css(skin, -14));
  ctx.fillStyle = grad;
  rr(ctx, 190, 240, 260, 220, 60);
  ctx.fill();

  // 四指
  const fingers = [
    { x: 205, w: 42, len: 150 },
    { x: 255, w: 44, len: 175 },
    { x: 307, w: 44, len: 168 },
    { x: 359, w: 40, len: 138 },
  ];
  for (const f of fingers) {
    const top = 250 - f.len;
    const fg = ctx.createLinearGradient(f.x, 0, f.x + f.w, 0);
    fg.addColorStop(0, css(skin, -10));
    fg.addColorStop(0.5, css(skin, 8));
    fg.addColorStop(1, css(skin, -12));
    ctx.fillStyle = fg;
    rr(ctx, f.x, top, f.w, f.len + 60, f.w / 2);
    ctx.fill();

    if (palmSide) {
      // 掌纹主线
      ctx.strokeStyle = css(skin, -35);
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(f.x + f.w / 2, top + 30);
      ctx.lineTo(f.x + f.w / 2, top + f.len - 20);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      // 指节(两个关节,颜色略深略红)
      for (const t of [0.45, 0.75]) {
        const ky = top + f.len * t;
        ctx.fillStyle = css(tone.knuckle);
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.ellipse(f.x + f.w / 2, ky, f.w * 0.42, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        // 关节褶皱
        ctx.strokeStyle = css(tone.knuckle, -30);
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.6;
        for (const dy of [-4, 0, 4]) {
          ctx.beginPath();
          ctx.moveTo(f.x + 6, ky + dy);
          ctx.quadraticCurveTo(f.x + f.w / 2, ky + dy + 3, f.x + f.w - 6, ky + dy);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      // 指甲
      const nw = f.w * 0.62, nh = 26;
      const nx = f.x + (f.w - nw) / 2, ny = top + 12;
      ctx.fillStyle = css(tone.nail);
      rr(ctx, nx, ny, nw, nh, 8);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; // 甲半月
      ctx.beginPath();
      ctx.ellipse(nx + nw / 2, ny + nh - 6, nw * 0.28, 6, 0, Math.PI, 0);
      ctx.fill();
    }
  }

  // 拇指
  ctx.save();
  ctx.translate(185, 360);
  ctx.rotate(-0.7);
  ctx.fillStyle = css(skin, -4);
  rr(ctx, -22, -90, 46, 110, 23);
  ctx.fill();
  if (!palmSide) {
    ctx.fillStyle = css(tone.nail);
    rr(ctx, -14, -88, 30, 24, 8);
    ctx.fill();
  }
  ctx.restore();

  if (palmSide) {
    // 掌心主掌纹
    ctx.strokeStyle = css(skin, -40);
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(210, 300); ctx.quadraticCurveTo(320, 360, 430, 320); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(220, 380); ctx.quadraticCurveTo(320, 420, 420, 390); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // 皮肤斑驳感(随机半透明斑点)
  let seed = palmSide ? 7 : 13;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) {
    const x = 180 + rand() * 280, y = 90 + rand() * 360;
    const r = 2 + rand() * 7;
    ctx.fillStyle = rand() > 0.5 ? css(skin, 14) : css(tone.knuckle, 10);
    ctx.globalAlpha = 0.06 + rand() * 0.08;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawColorCard(ctx: CanvasRenderingContext2D) {
  const L = cardLayout();
  ctx.fillStyle = '#3a3a3a';
  ctx.fillRect(L.x - 8, L.y - 8, CARD_PATCHES.length * (L.patch + L.gap) - L.gap + 16, L.patch + 16);
  CARD_PATCHES.forEach(([, rgb], i) => {
    ctx.fillStyle = `rgb(${rgb.join(',')})`;
    ctx.fillRect(L.x + i * (L.patch + L.gap), L.y, L.patch, L.patch);
  });
}

/**
 * 生成测试照片。cast 为通道增益(模拟拍摄光源色偏),noise 为噪点强度。
 */
export function generateHandPhoto(
  tone: SkinTone,
  opts: { palm?: boolean; cast?: [number, number, number]; noise?: number } = {}
): string {
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_W;
  canvas.height = PHOTO_H;
  const ctx = canvas.getContext('2d')!;

  // 背景:深灰工作台
  const bg = ctx.createLinearGradient(0, 0, 0, PHOTO_H);
  bg.addColorStop(0, '#565656');
  bg.addColorStop(1, '#3c3c3c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, PHOTO_W, PHOTO_H);

  drawHand(ctx, tone, !!opts.palm);
  drawColorCard(ctx);

  // 色偏 + 噪点(模拟真实拍摄)
  const img = ctx.getImageData(0, 0, PHOTO_W, PHOTO_H);
  const d = img.data;
  const cast = opts.cast ?? [1, 1, 1];
  const noise = opts.noise ?? 4;
  let seed = 99;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 2 * noise;
    d[i] = Math.max(0, Math.min(255, d[i] * cast[0] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] * cast[1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] * cast[2] + n));
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.92);
}
