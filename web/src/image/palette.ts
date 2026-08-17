/**
 * 调色板与颜色量化（等价移植自 epdiy.cn 上位机算法）
 */

export interface PaletteColor {
  name: string;
  r: number;
  g: number;
  b: number;
  /** 调色板索引值 */
  value: number;
}

/** 六色（Spectra 6） */
export const SPECTRA6: PaletteColor[] = [
  { name: '黑色', r: 0, g: 0, b: 0, value: 0 },
  { name: '白色', r: 255, g: 255, b: 255, value: 1 },
  { name: '黄色', r: 255, g: 255, b: 0, value: 2 },
  { name: '红色', r: 255, g: 0, b: 0, value: 3 },
  { name: '蓝色', r: 0, g: 0, b: 255, value: 5 },
  { name: '绿色', r: 41, g: 204, b: 20, value: 6 },
];

/** 四色（黑白红黄） */
export const BWRY: PaletteColor[] = [
  { name: '黑色', r: 0, g: 0, b: 0, value: 0 },
  { name: '白色', r: 255, g: 255, b: 255, value: 1 },
  { name: '红色', r: 255, g: 0, b: 0, value: 3 },
  { name: '黄色', r: 255, g: 255, b: 0, value: 2 },
];

/** 三色（黑白红） */
export const BWR: PaletteColor[] = [
  { name: '黑色', r: 0, g: 0, b: 0, value: 0 },
  { name: '白色', r: 255, g: 255, b: 255, value: 1 },
  { name: '红色', r: 255, g: 0, b: 0, value: 2 },
];

/** 双色（黑白） */
export const BW: PaletteColor[] = [
  { name: '黑色', r: 0, g: 0, b: 0, value: 0 },
  { name: '白色', r: 255, g: 255, b: 255, value: 1 },
];

/** 四级灰度 */
export const G4: PaletteColor[] = [
  { name: '黑色', r: 0, g: 0, b: 0, value: 0 },
  { name: '深灰', r: 85, g: 85, b: 85, value: 1 },
  { name: '浅灰', r: 170, g: 170, b: 170, value: 2 },
  { name: '白色', r: 255, g: 255, b: 255, value: 3 },
];

/** 十六级灰度 */
export const G16: PaletteColor[] = Array.from({ length: 16 }, (_, i) => ({
  name: `灰${i}`,
  r: i * 17,
  g: i * 17,
  b: i * 17,
  value: i,
}));

/** 调色板表 */
export const PALETTES: Record<string, PaletteColor[]> = {
  SPECTRA6,
  BWRY,
  BWR,
  BW,
  '4G': G4,
  '16G': G16,
};

/** sRGB -> LAB（D65） */
function srgbToLab(r: number, g: number, bIn: number): { l: number; a: number; b: number } {
  let cr = r / 255;
  let cg = g / 255;
  let cb = bIn / 255;
  cr = cr > 0.04045 ? Math.pow((cr + 0.055) / 1.055, 2.4) : cr / 12.92;
  cg = cg > 0.04045 ? Math.pow((cg + 0.055) / 1.055, 2.4) : cg / 12.92;
  cb = cb > 0.04045 ? Math.pow((cb + 0.055) / 1.055, 2.4) : cb / 12.92;
  cr *= 100;
  cg *= 100;
  cb *= 100;
  let x = cr * 0.4124 + cg * 0.3576 + cb * 0.1805;
  let y = cr * 0.2126 + cg * 0.7152 + cb * 0.0722;
  let z = cr * 0.0193 + cg * 0.1192 + cb * 0.9505;
  x /= 95.047;
  y /= 100;
  z /= 108.883;
  x = x > 0.008856 ? Math.pow(x, 1 / 3) : 7.787 * x + 16 / 116;
  y = y > 0.008856 ? Math.pow(y, 1 / 3) : 7.787 * y + 16 / 116;
  z = z > 0.008856 ? Math.pow(z, 1 / 3) : 7.787 * z + 16 / 116;
  const l = 116 * y - 16;
  const a = 500 * (x - y);
  const b = 200 * (y - z);
  return { l, a, b };
}

/** LAB 色差（加权欧氏距离，与原站一致） */
function labDist(c: { l: number; a: number; b: number }, l: { l: number; a: number; b: number }): number {
  const o = c.l - l.l;
  const h = c.a - l.a;
  const x = c.b - l.b;
  return Math.sqrt(0.2 * o * o + 3 * h * h + 3 * x * x);
}

/** RGB 欧氏距离 */
function rgbDist(c: { r: number; g: number; b: number }, l: { r: number; g: number; b: number }): number {
  return Math.sqrt(Math.pow(c.r - l.r, 2) + Math.pow(c.g - l.g, 2) + Math.pow(c.b - l.b, 2));
}

/** 最近 RGB 颜色 */
function nearestRgb(c: { r: number; g: number; b: number }, list: PaletteColor[]): PaletteColor {
  let best = list[0];
  let dist = rgbDist(c, list[0]);
  for (let i = 1; i < list.length; i++) {
    const d = rgbDist(c, list[i]);
    if (d < dist) {
      dist = d;
      best = list[i];
    }
  }
  return best;
}

/**
 * RGB 像素量化到调色板（与原站 Er 算法一致）
 */
export function quantize(r: number, g: number, b: number, mode: string): PaletteColor {
  const x = PALETTES[mode] || SPECTRA6;
  if (mode === 'BW') return 0.299 * r + 0.587 * g + 0.114 * b < 128 ? BW[0] : BW[1];
  if (mode === '4G' || mode === '16G') {
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    return x.reduce((p, I) => (Math.abs(p.r - y) <= Math.abs(I.r - y) ? p : I));
  }
  // 蓝色优先（非 BWR/BWRY 模式）
  if (mode !== 'BWRY' && mode !== 'BWR' && r < 50 && g < 150 && b > 100) return SPECTRA6[4];
  if (mode === 'BWR') return nearestRgb({ r, g, b }, x);
  // BWRY / SPECTRA6：LAB 色差最近
  const d = srgbToLab(r, g, b);
  let best = x[0];
  let min = Infinity;
  for (const y of x) {
    const p = srgbToLab(y.r, y.g, y.b);
    const dist = labDist(d, p);
    if (dist < min) {
      min = dist;
      best = y;
    }
  }
  return best;
}

/** 亮度调整（与原站 X0 一致） */
export function adjustBrightness(imageData: ImageData, amount: number): ImageData {
  const data = imageData.data;
  const offset = (amount - 1) * 128;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.min(255, Math.max(0, data[i] + offset));
    data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + offset));
    data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + offset));
  }
  return imageData;
}

/** 对比度调整（与原站 Y0 一致） */
export function adjustContrast(imageData: ImageData, amount: number): ImageData {
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.min(255, Math.max(0, (data[i] - 128) * amount + 128));
    data[i + 1] = Math.min(255, Math.max(0, (data[i + 1] - 128) * amount + 128));
    data[i + 2] = Math.min(255, Math.max(0, (data[i + 2] - 128) * amount + 128));
  }
  return imageData;
}
