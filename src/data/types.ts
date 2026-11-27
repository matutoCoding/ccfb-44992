/** 数据模型(IndexedDB 各 store 的记录形状) */
import type { Lab } from '../color/convert';
import type { LayerStack } from '../color/layers';

export interface ClientRecord {
  id?: number;
  name: string;
  note: string;
  side: '左手' | '右手';
  createdAt: string;
}

export interface PhotoRecord {
  id?: number;
  clientId: number;
  name: string;
  dataUrl: string;          // JPEG dataURL
  hasColorCard: boolean;
  calibrated: boolean;
  /** 白平衡增益(校正时从色卡算出) */
  wbGains?: [number, number, number];
  createdAt: string;
}

export type SampleRegion = '手背' | '掌心' | '指节' | '指甲床';

export interface SampleRecord {
  id?: number;
  clientId: number;
  photoId: number;
  region: SampleRegion;
  x: number; y: number;     // 照片归一化坐标
  rgb: [number, number, number];
  lab: Lab;
  createdAt: string;
}

export interface PigmentRecord {
  id: string;
  name: string;
  code: string;
  densityNote: string;
  K: number[];
  S: number[];
}

export interface RecipeRecord {
  id?: number;
  clientId: number;
  sampleId: number;
  name: string;
  pigmentIds: string[];
  fractions: number[];
  gramsPer100g: { id: string; grams: number }[];
  totalPigmentPct: number;
  targetLab: Lab;
  d65Lab: Lab;
  d65DeltaE: number;
  perIlluminant: { id: string; name: string; deltaE: number; metamericDeltaE?: number }[];
  metamerismIndex: number;
  stack?: LayerStack;
  createdAt: string;
}

export interface OrderRecord {
  id?: number;
  orderNo: string;
  clientId: number;
  recipeId: number;
  status: '待配色' | '已配色' | '制作中' | '待验收' | '已完成';
  /** 成品照片 dataURL(验收对比用) */
  productPhotoUrl?: string;
  /** 成品实测 Lab(验收时从成品照片采样) */
  productLab?: Lab;
  productDeltaE?: number;
  note: string;
  createdAt: string;
}
