/**
 * 像素数据打包（发送格式）与解包（预览显示）
 * 等价移植自 epdiy.cn 上位机 Fr / Di
 */
import { quantize, PALETTES, SPECTRA6 } from './palette';
import type { ColorMode } from '../protocol/screens';

/**
 * 将 RGBA 图像数据打包为设备像素格式（Fr）
 * BW: 1bpp 行内 MSB 优先（灰度≥140 为白）
 * BWR: 黑白平面 + 红色平面
 * BWRY/4G: 2bpp 每字节 4 像素（位移 6,4,2,0）
 * SPECTRA6/16G: 4bpp 每字节 2 像素（高 4 位在前）
 */
export function packImageData(img: ImageData, mode: string): Uint8Array {
  const w = img.width;
  const h = img.height;
  const data = img.data;
  let out: Uint8Array;
  if (mode === 'SPECTRA6') {
    out = new Uint8Array(Math.ceil((w * h) / 2));
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4;
        const c = quantize(data[i], data[i + 1], data[i + 2], mode);
        const idx = (row * w + col) >> 1;
        if (col % 2 === 0) out[idx] |= c.value << 4;
        else out[idx] |= c.value;
      }
    }
  } else if (mode === 'BWRY') {
    out = new Uint8Array(Math.ceil((w * h) / 4));
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4;
        const c = quantize(data[i], data[i + 1], data[i + 2], mode);
        const idx = ((row * w + col) / 4) | 0;
        const shift = 6 - (col % 4) * 2;
        out[idx] |= c.value << shift;
      }
    }
  } else if (mode === 'BW') {
    const rowBytes = Math.ceil(w / 8);
    out = new Uint8Array(rowBytes * h);
    const th = 140;
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4;
        const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        const bit = lum >= th ? 1 : 0;
        const idx = row * rowBytes + Math.floor(col / 8);
        const shift = 7 - (col % 8);
        if (bit) out[idx] |= 1 << shift;
      }
    }
  } else if (mode === '4G') {
    out = new Uint8Array(Math.ceil((w * h) / 4));
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4;
        const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        const v = Math.min(3, Math.round(lum / 85));
        const idx = ((row * w + col) >> 2) | 0;
        const shift = 6 - (col % 4) * 2;
        out[idx] |= v << shift;
      }
    }
  } else if (mode === '16G') {
    out = new Uint8Array(Math.ceil((w * h) / 2));
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4;
        const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        const v = Math.min(15, Math.round(lum / 17));
        const idx = ((row * w + col) >> 1) | 0;
        if (col % 2 === 0) out[idx] |= v << 4;
        else out[idx] |= v;
      }
    }
  } else if (mode === 'BWR') {
    const rowBytes = Math.ceil(w / 8);
    const bwPlane = new Uint8Array(h * rowBytes);
    const redPlane = new Uint8Array(h * rowBytes);
    const thBw = 140;
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        const bit = lum >= thBw ? 1 : 0;
        const idx = row * rowBytes + Math.floor(col / 8);
        const shift = 7 - (col % 8);
        if (bit) bwPlane[idx] |= 1 << shift;
        else bwPlane[idx] &= ~(1 << shift);
        // 红色判定：R>160 且 R>G 且 R>B
        const isRed = r > 160 && r > g && r > b ? 0 : 1;
        if (isRed) redPlane[idx] |= 1 << shift;
        else redPlane[idx] &= ~(1 << shift);
      }
    }
    out = new Uint8Array(bwPlane.length * 2);
    out.set(bwPlane);
    out.set(redPlane, bwPlane.length);
  } else {
    // 未知模式：按 BW 处理
    const rowBytes = Math.ceil(w / 8);
    out = new Uint8Array(rowBytes * h);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const i = (row * w + col) * 4;
        const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        const bit = lum >= 140 ? 1 : 0;
        const idx = row * rowBytes + Math.floor(col / 8);
        if (bit) out[idx] |= 1 << (7 - (col % 8));
      }
    }
  }
  return out;
}

/**
 * 将设备像素格式解包为 RGBA 图像（预览，Di）
 */
export function unpackImageData(packed: Uint8Array, w: number, h: number, mode: string): ImageData {
  const img = new ImageData(w, h);
  const d = img.data;
  if (mode === 'SPECTRA6') {
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const idx = (row * w + col) >> 1;
        const v = col % 2 === 0 ? (packed[idx] >> 4) & 15 : packed[idx] & 15;
        const c = SPECTRA6.find((x) => x.value === v) || SPECTRA6[1];
        const p = (row * w + col) * 4;
        d[p] = c.r;
        d[p + 1] = c.g;
        d[p + 2] = c.b;
        d[p + 3] = 255;
      }
    }
  } else if (mode === 'BWRY') {
    const map = [
      { value: 0, r: 0, g: 0, b: 0 },
      { value: 1, r: 255, g: 255, b: 255 },
      { value: 3, r: 255, g: 0, b: 0 },
      { value: 2, r: 255, g: 255, b: 0 },
    ];
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const idx = ((row * w + col) / 4) | 0;
        const shift = 6 - (col % 4) * 2;
        const v = (packed[idx] >> shift) & 3;
        const c = map.find((x) => x.value === v) || map[1];
        const p = (row * w + col) * 4;
        d[p] = c.r;
        d[p + 1] = c.g;
        d[p + 2] = c.b;
        d[p + 3] = 255;
      }
    }
  } else if (mode === 'BW') {
    const rowBytes = Math.ceil(w / 8);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const idx = row * rowBytes + Math.floor(col / 8);
        const v = (packed[idx] >> (7 - (col % 8))) & 1;
        const p = (row * w + col) * 4;
        d[p] = v ? 255 : 0;
        d[p + 1] = v ? 255 : 0;
        d[p + 2] = v ? 255 : 0;
        d[p + 3] = 255;
      }
    }
  } else if (mode === '4G') {
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const idx = ((row * w + col) >> 2) | 0;
        const v = ((packed[idx] >> (6 - (col % 4) * 2)) & 3) * 85;
        const p = (row * w + col) * 4;
        d[p] = v;
        d[p + 1] = v;
        d[p + 2] = v;
        d[p + 3] = 255;
      }
    }
  } else if (mode === '16G') {
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const idx = ((row * w + col) >> 1) | 0;
        const v = (col % 2 === 0 ? (packed[idx] >> 4) & 15 : packed[idx] & 15) * 17;
        const p = (row * w + col) * 4;
        d[p] = v;
        d[p + 1] = v;
        d[p + 2] = v;
        d[p + 3] = 255;
      }
    }
  } else if (mode === 'BWR') {
    const rowBytes = Math.ceil(w / 8);
    const bw = packed.slice(0, rowBytes * h);
    const red = packed.slice(rowBytes * h);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const idx = row * rowBytes + Math.floor(col / 8);
        const shift = 7 - (col % 8);
        const bwBit = (bw[idx] >> shift) & 1;
        const redBit = (red[idx] >> shift) & 1;
        const p = (row * w + col) * 4;
        if (redBit) {
          d[p] = bwBit ? 255 : 0;
          d[p + 1] = bwBit ? 255 : 0;
          d[p + 2] = bwBit ? 255 : 0;
        } else {
          d[p] = 255;
          d[p + 1] = 0;
          d[p + 2] = 0;
        }
        d[p + 3] = 255;
      }
    }
  } else {
    const rowBytes = Math.ceil(w / 8);
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const idx = row * rowBytes + Math.floor(col / 8);
        const v = (packed[idx] >> (7 - (col % 8))) & 1;
        const p = (row * w + col) * 4;
        d[p] = v ? 255 : 0;
        d[p + 1] = v ? 255 : 0;
        d[p + 2] = v ? 255 : 0;
        d[p + 3] = 255;
      }
    }
  }
  return img;
}

/** 生成 imagedata.h（下载数组） */
export function exportCArray(packed: Uint8Array, width: number, height: number, mode: string): string {
  const modeNum = mode === 'SPECTRA6' ? 0 : mode === 'BWRY' ? 1 : mode === 'BW' ? 2 : mode === 'BWR' ? 3 : mode === '4G' ? 4 : mode === '16G' ? 5 : 2;
  const bytes = Array.from(packed, (b) => `0x${(b & 255).toString(16).padStart(2, '0')}`);
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) lines.push(bytes.slice(i, i + 16).join(', '));
  return [
    'const uint8_t imageData[] PROGMEM = {',
    lines.join(',\n'),
    '};',
    `const uint16_t imageWidth = ${width};`,
    `const uint16_t imageHeight = ${height};`,
    `const uint8_t colorMode = ${modeNum};`,
  ].join('\n');
}

export type { ColorMode };
export { PALETTES };
