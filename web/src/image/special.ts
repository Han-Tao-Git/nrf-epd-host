/**
 * 特殊屏幕型号的图像数据变换（等价移植自 epdiy.cn 上位机）
 * bs: 低分三色（5.83/7.5 低分）黑白红双平面 -> 2bpp 交织
 * s1: 龙亭 5.81 三色平面拆分
 * Yr: 行内字节镜像（4.0E6 等）
 * ha: 3.98 寸 A0/A1 行重排
 */

/**
 * 低分三色交织：每字节 4 像素，每像素 2bit
 * 值：红平面位 0 -> 4；黑白平面位 0 -> 0；否则 3（与原站 bs 一致）
 */
export function interleave2bpp(bwPlane: Uint8Array, redPlane: Uint8Array): Uint8Array {
  const rows = bwPlane.length;
  const out = new Uint8Array(rows * 4);
  let o = 0;
  for (let r = 0; r < rows; r++) {
    let bw = bwPlane[r];
    let red = redPlane[r];
    for (let p = 0; p < 8; p++) {
      let v: number;
      if ((red & 0x80) === 0) v = 4;
      else if ((bw & 0x80) === 0) v = 0;
      else v = 3;
      let byte = (v << 4) & 0xff;
      bw = (bw << 1) & 0xff;
      red = (red << 1) & 0xff;
      p++;
      if ((red & 0x80) === 0) v = 4;
      else if ((bw & 0x80) === 0) v = 0;
      else v = 3;
      byte |= v;
      bw = (bw << 1) & 0xff;
      red = (red << 1) & 0xff;
      out[o++] = byte;
    }
  }
  return out;
}

/**
 * 龙亭 5.81 三色：输入为 [黑白平面, 红平面]（各半），
 * 输出 [黑白部分, 红部分]：黑白取反；红 = 黑白 & ~红（与原站 s1 一致）
 */
export function splitLongting(data: Uint8Array): [Uint8Array, Uint8Array] {
  const half = Math.floor(data.length / 2);
  const bw = new Uint8Array(half);
  const red = new Uint8Array(half);
  for (let i = 0; i < half; i++) {
    red[i] = ~data[half + i] & 0xff;
    bw[i] = ~data[i] & data[half + i] & 0xff;
  }
  return [bw, red];
}

/**
 * 行内字节镜像（4.0E6 三色平面使用，与原站 Yr 一致）
 * @param data 一维打包数据（每行 rowBytes 字节）
 * @param width 像素宽
 * @param height 像素高
 */
export function mirrorRows(data: Uint8Array, width: number, height: number): Uint8Array {
  const rowBytes = Math.ceil(width / 8);
  const out = new Uint8Array(data.length);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const srcIdx = row * rowBytes + Math.floor(col / 8);
      const dstIdx = row * rowBytes + Math.floor((width - 1 - col) / 8);
      const shift = 7 - (col % 8);
      if ((data[srcIdx] & (1 << shift)) !== 0) {
        out[dstIdx] |= 1 << (7 - ((width - 1 - col) % 8));
      }
    }
  }
  return out;
}

/**
 * 3.98 寸 A0/A1 行重排（与原站 ha 一致）
 * 行按蛇形交错重排：上半部分 0,2,4,...，下半部分 ... ,5,3,1
 * @param data 每像素 2bit 打包数据（BWRY 模式）
 * @param width 像素宽
 * @param height 像素高
 * @param reverse 反向映射（预览用）
 */
export function reorderRows(data: Uint8Array, width: number, height: number, reverse = false): Uint8Array {
  const rowBytes = Math.ceil(width / 4);
  const out = new Uint8Array(rowBytes * height);
  for (let row = 0; row < height; row++) {
    const srcRow = row < Math.floor(height / 2) ? row * 2 : 2 * (height - row) - 1;
    const from = reverse ? srcRow : row;
    const to = reverse ? row : srcRow;
    out.set(data.slice(from * rowBytes, (from + 1) * rowBytes), to * rowBytes);
  }
  return out;
}

/**
 * 图像旋转（与原站 fa 一致）
 */
export function rotateImage(img: ImageData, angle: number): ImageData {
  const { width, height, data } = img;
  const w = ((angle % 360) + 360) % 360;
  if (w === 0) return img;
  const [nw, nh] = w === 90 || w === 270 ? [height, width] : [width, height];
  const out = new ImageData(nw, nh);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      let nx: number;
      let ny: number;
      if (w === 90) {
        nx = height - 1 - y;
        ny = x;
      } else if (w === 180) {
        nx = width - 1 - x;
        ny = height - 1 - y;
      } else {
        nx = y;
        ny = width - 1 - x;
      }
      const dst = (ny * nw + nx) * 4;
      out.data[dst] = data[src];
      out.data[dst + 1] = data[src + 1];
      out.data[dst + 2] = data[src + 2];
      out.data[dst + 3] = data[src + 3];
    }
  }
  return out;
}
