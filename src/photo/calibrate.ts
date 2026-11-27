/**
 * 色卡校正与肤色采样。
 * 校正:用色卡的黑/白/灰三个中性色块做每通道仿射映射(黑→22, 白→238),
 * 灰块做验证。上传的外部照片走"点白块、点黑块"手动模式。
 */
import { cardLayout } from './genphoto';

export interface Calibration {
  gain: [number, number, number];
  offset: [number, number, number];
  /** 灰块校正前后的偏差(校正质量指标,越小越好) */
  grayResidual: number;
}

export function regionAverage(
  img: ImageData, cx: number, cy: number, radius = 6
): [number, number, number] {
  const { width, height, data } = img;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = Math.max(0, cy - radius); y <= Math.min(height - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > radius * radius) continue;
      const i = (y * width + x) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
    }
  }
  return n ? [r / n, g / n, b / n] : [0, 0, 0];
}

/** 由黑/白色块实测值算每通道仿射校正 */
export function computeCalibration(
  white: [number, number, number],
  black: [number, number, number],
  gray?: [number, number, number]
): Calibration {
  const TARGET_WHITE = 238, TARGET_BLACK = 22;
  const gain: [number, number, number] = [0, 0, 0];
  const offset: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const span = Math.max(white[c] - black[c], 1);
    gain[c] = (TARGET_WHITE - TARGET_BLACK) / span;
    offset[c] = TARGET_BLACK - black[c] * gain[c];
  }
  let grayResidual = -1;
  if (gray) {
    grayResidual = Math.sqrt(
      [0, 1, 2].reduce((s, c) => {
        const corrected = gray[c] * gain[c] + offset[c];
        return s + Math.pow(corrected - 128, 2);
      }, 0) / 3
    );
  }
  return { gain, offset, grayResidual };
}

export function applyCalibration(img: ImageData, cal: Calibration): ImageData {
  const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i] * cal.gain[0] + cal.offset[0];
    d[i + 1] = d[i + 1] * cal.gain[1] + cal.offset[1];
    d[i + 2] = d[i + 2] * cal.gain[2] + cal.offset[2];
  }
  return out;
}

/** 内置测试照片的色卡位置已知,直接自动校正 */
export function autoCalibrateGenerated(img: ImageData): Calibration {
  const L = cardLayout();
  const white = regionAverage(img, L.patches[0].cx, L.patches[0].cy, 10);
  const gray = regionAverage(img, L.patches[1].cx, L.patches[1].cy, 10);
  const black = regionAverage(img, L.patches[2].cx, L.patches[2].cy, 10);
  return computeCalibration(white, black, gray);
}

/** 采样:返回校正后照片上某点的区域平均 RGB */
export function sampleAt(
  img: ImageData, nx: number, ny: number, radius = 6
): [number, number, number] {
  const cx = Math.round(nx * (img.width - 1));
  const cy = Math.round(ny * (img.height - 1));
  const [r, g, b] = regionAverage(img, cx, cy, radius);
  return [Math.round(r), Math.round(g), Math.round(b)];
}
