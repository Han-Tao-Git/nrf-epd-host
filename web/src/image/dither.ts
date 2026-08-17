/**
 * 抖动算法（等价移植自 epdiy.cn 上位机）
 * floydSteinberg / atkinson / stucki / jarvis / burkes / sierra / bayer / none
 */
import { quantize } from './palette';

type Kernel = [number, number, number][];

function clamp255(v: number): number {
  return Math.min(255, Math.max(0, v));
}

function addDiff(data: Uint8ClampedArray, idx: number, r: number, g: number, b: number, factor: number): void {
  data[idx] = clamp255(data[idx] + r * factor);
  data[idx + 1] = clamp255(data[idx + 1] + g * factor);
  data[idx + 2] = clamp255(data[idx + 2] + b * factor);
}

/**
 * 通用误差扩散抖动
 * @param img 图像（原地修改）
 * @param strength 抖动强度
 * @param mode 颜色模式
 * @param kernel 扩散核
 * @param applyToSrc 是否将量化结果直接写入源（atkinson 等用）
 */
function dither(
  img: ImageData,
  strength: number,
  mode: string,
  kernel: Kernel,
  applyToSrc: boolean,
): ImageData {
  const w = img.width;
  const h = img.height;
  const data = img.data;
  const work = new Uint8ClampedArray(data);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4;
      const r = work[i];
      const g = work[i + 1];
      const b = work[i + 2];
      const j = quantize(r, g, b, mode);
      if (applyToSrc) {
        data[i] = j.r;
        data[i + 1] = j.g;
        data[i + 2] = j.b;
      }
      const er = (r - j.r) * strength;
      const eg = (g - j.g) * strength;
      const eb = (b - j.b) * strength;
      for (const [dx, dy, f] of kernel) {
        const nx = px + dx;
        const ny = py + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          addDiff(work, (ny * w + nx) * 4, er, eg, eb, f);
        }
      }
    }
  }
  if (!applyToSrc) {
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const i = (py * w + px) * 4;
        const j = quantize(work[i], work[i + 1], work[i + 2], mode);
        data[i] = j.r;
        data[i + 1] = j.g;
        data[i + 2] = j.b;
      }
    }
  }
  return img;
}

const K_FLOYD = [[1, 0, 0.4375], [-1, 1, 0.1875], [0, 1, 0.3125], [1, 1, 0.0625]] as Kernel;
const K_ATKINSON = [[1, 0, 0.125], [2, 0, 0.125], [-1, 1, 0.125], [0, 1, 0.125], [1, 1, 0.125], [0, 2, 0.125]] as Kernel;
const K_STUCKI = [
  [1, 0, 0.19047619047619047], [2, 0, 0.09523809523809523],
  [-2, 1, 0.047619047619047616], [-1, 1, 0.09523809523809523], [0, 1, 0.19047619047619047],
  [1, 1, 0.09523809523809523], [2, 1, 0.047619047619047616],
  [-2, 2, 0.023809523809523808], [-1, 2, 0.047619047619047616], [0, 2, 0.09523809523809523],
  [1, 2, 0.047619047619047616], [2, 2, 0.023809523809523808],
] as Kernel;
const K_JARVIS = [
  [1, 0, 0.14583333333333334], [2, 0, 0.10416666666666667],
  [-2, 1, 0.0625], [-1, 1, 0.10416666666666667], [0, 1, 0.14583333333333334],
  [1, 1, 0.10416666666666667], [2, 1, 0.0625],
  [-2, 2, 0.020833333333333332], [-1, 2, 0.0625], [0, 2, 0.10416666666666667],
  [1, 2, 0.0625], [2, 2, 0.020833333333333332],
] as Kernel;
const K_BURKES = [
  [1, 0, 0.25], [2, 0, 0.125],
  [-2, 1, 0.0625], [-1, 1, 0.125], [0, 1, 0.25], [1, 1, 0.125], [2, 1, 0.0625],
] as Kernel;
const K_SIERRA = [
  [1, 0, 0.15625], [2, 0, 0.09375],
  [-2, 1, 0.0625], [-1, 1, 0.125], [0, 1, 0.15625], [1, 1, 0.125], [2, 1, 0.0625],
  [-1, 2, 0.0625], [0, 2, 0.09375], [1, 2, 0.0625],
] as Kernel;

/** Bayer 8x8 有序抖动矩阵（与原站一致） */
const BAYER8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

function bayerDither(img: ImageData, strength: number, mode: string): ImageData {
  const w = img.width;
  const h = img.height;
  const data = img.data;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const th = (BAYER8[py % 8][px % 8] / 64) * 255;
      const j = quantize(
        clamp255(r + (th - 127.5) * strength),
        clamp255(g + (th - 127.5) * strength),
        clamp255(b + (th - 127.5) * strength),
        mode,
      );
      data[i] = j.r;
      data[i + 1] = j.g;
      data[i + 2] = j.b;
    }
  }
  return img;
}

export type DitherAlg =
  | 'floydSteinberg'
  | 'atkinson'
  | 'stucki'
  | 'jarvis'
  | 'burkes'
  | 'sierra'
  | 'bayer'
  | 'none';

/** 抖动调度（与原站 ua 一致） */
export function applyDither(img: ImageData, alg: string, strength: number, mode: string): ImageData {
  switch (alg) {
    case 'floydSteinberg':
      return dither(img, strength, mode, K_FLOYD, false);
    case 'atkinson':
      return dither(img, strength, mode, K_ATKINSON, true);
    case 'stucki':
      return dither(img, strength, mode, K_STUCKI, false);
    case 'jarvis':
      return dither(img, strength, mode, K_JARVIS, false);
    case 'burkes':
      return dither(img, strength, mode, K_BURKES, false);
    case 'sierra':
      return dither(img, strength, mode, K_SIERRA, false);
    case 'bayer':
      return bayerDither(img, strength, mode);
    case 'none':
    default:
      return img;
  }
}
