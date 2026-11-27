/**
 * 测试数据:色浆库 + 三个客户(浅/中/深肤色)+ 生成的手部照片 + 预采样肤色。
 * 仅在各 store 为空时写入。
 */
import { db, stores } from './db';
import { buildPigmentLibrary, pigmentToJSON } from '../color/pigments';
import { generateHandPhoto, SKIN_TONES } from '../photo/genphoto';
import { autoCalibrateGenerated, applyCalibration, sampleAt } from '../photo/calibrate';
import { srgb255ToLab } from '../color/convert';
import type { SampleRegion } from './types';

async function imageDataOf(dataUrl: string): Promise<ImageData> {
  const img = new Image();
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = rej;
    img.src = dataUrl;
  });
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height);
}

export async function seedIfEmpty(): Promise<boolean> {
  const clients = await db.all(stores.clients);
  if (clients.length > 0) return false;

  // 1. 色浆库
  for (const p of buildPigmentLibrary()) {
    await db.put(stores.pigments, pigmentToJSON(p));
  }

  // 2. 三个客户 + 照片(第二张带暖色偏,第三张深肤色)
  const now = () => new Date().toISOString();
  const clientDefs = [
    { name: '张女士', side: '右手' as const, tone: SKIN_TONES[0], cast: undefined, note: '示指缺如,硅胶指套' },
    { name: '李先生', side: '左手' as const, tone: SKIN_TONES[1], cast: [1.1, 1.0, 0.86] as [number, number, number], note: '中指末节,照片在店内暖光下拍摄(带色偏)' },
    { name: '王先生', side: '右手' as const, tone: SKIN_TONES[2], cast: undefined, note: '环指,深肤色,注意钛白别过量' },
  ];

  // 手背上四个采样点的归一化坐标(与生成器的手部几何对应)
  const samplePoints: { region: SampleRegion; x: number; y: number }[] = [
    { region: '手背', x: 0.5, y: 0.79 },
    { region: '指节', x: 0.433, y: 0.383 },
    { region: '指甲床', x: 0.433, y: 0.271 },
  ];

  for (const def of clientDefs) {
    const clientId = (await db.put(stores.clients, {
      name: def.name, side: def.side, note: def.note, createdAt: now(),
    })) as number;

    const dataUrl = generateHandPhoto(def.tone, { cast: def.cast, noise: 4 });
    const photoId = (await db.put(stores.photos, {
      clientId, name: `${def.side}手背(带色卡)`, dataUrl, hasColorCard: true,
      calibrated: false, createdAt: now(),
    })) as number;

    // 自动色卡校正后预采样
    const raw = await imageDataOf(dataUrl);
    const cal = autoCalibrateGenerated(raw);
    const corrected = applyCalibration(raw, cal);
    await db.put(stores.photos, {
      clientId, name: `${def.side}手背(带色卡)`, dataUrl, hasColorCard: true,
      calibrated: true, wbGains: cal.gain, createdAt: now(), id: photoId,
    });
    for (const sp of samplePoints) {
      const rgb = sampleAt(corrected, sp.x, sp.y);
      await db.put(stores.samples, {
        clientId, photoId, region: sp.region, x: sp.x, y: sp.y,
        rgb, lab: srgb255ToLab(rgb[0], rgb[1], rgb[2]), createdAt: now(),
      });
    }

    // 中肤色客户追加一张掌心照
    if (def.tone.id === 'medium') {
      const palmUrl = generateHandPhoto(def.tone, { palm: true, noise: 4 });
      const palmPhotoId = (await db.put(stores.photos, {
        clientId, name: `${def.side}掌心(带色卡)`, dataUrl: palmUrl, hasColorCard: true,
        calibrated: true, createdAt: now(),
      })) as number;
      const rawPalm = await imageDataOf(palmUrl);
      const calPalm = autoCalibrateGenerated(rawPalm);
      const correctedPalm = applyCalibration(rawPalm, calPalm);
      const rgb = sampleAt(correctedPalm, 0.5, 0.72);
      await db.put(stores.samples, {
        clientId, photoId: palmPhotoId, region: '掌心', x: 0.5, y: 0.72,
        rgb, lab: srgb255ToLab(rgb[0], rgb[1], rgb[2]), createdAt: now(),
      });
    }
  }
  return true;
}
