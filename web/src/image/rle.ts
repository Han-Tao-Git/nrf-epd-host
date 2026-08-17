/**
 * RLE 压缩（与设备固件兼容）
 * 重复编码：0x80|(len-3), value（len 3..130）
 * 字面量编码：len-1, data...（len 1..128）
 */
export function rleEncode(data: Uint8Array, maxLiteral = 128): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    let run = 1;
    while (i + run < data.length && run < 130 && data[i + run] === data[i]) run++;
    if (run >= 3) {
      out.push(0x80 | (run - 3), data[i]);
      i += run;
    } else {
      const start = i;
      let len = 0;
      while (i < data.length && len < maxLiteral && !(i + 2 < data.length && data[i] === data[i + 1] && data[i] === data[i + 2])) {
        len++;
        i++;
      }
      if (len === 0) {
        out.push(0, data[i++]);
      } else {
        out.push(len - 1);
        for (let k = start; k < start + len; k++) out.push(data[k]);
      }
    }
  }
  return new Uint8Array(out);
}

export function rleDecode(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    const b = data[i++];
    if (b & 0x80) {
      const len = (b & 0x7f) + 3;
      const v = data[i++];
      for (let k = 0; k < len; k++) out.push(v);
    } else {
      const len = b + 1;
      for (let k = 0; k < len && i < data.length; k++) out.push(data[i++]);
    }
  }
  return new Uint8Array(out);
}

/**
 * RLE 编码后按块大小切分（与原站 o1 一致）
 * @param data 原始数据
 * @param chunkSize 每块最大字节数（含编码头）
 */
export function rleChunks(data: Uint8Array, chunkSize: number): Uint8Array[] {
  const maxLiteral = Math.min(chunkSize - 1, 128);
  const enc = rleEncode(data, maxLiteral);
  const chunks: Uint8Array[] = [];
  let start = 0;
  let i = 0;
  while (i < enc.length) {
    const header = enc[i];
    const itemLen = header & 0x80 ? 2 : header + 2;
    if (i - start + itemLen > chunkSize && i > start) {
      chunks.push(enc.slice(start, i));
      start = i;
    }
    i += itemLen;
  }
  if (i > start) chunks.push(enc.slice(start, i));
  return chunks;
}

/**
 * 流式 RLE 解压器（用于图片回传分块接收）
 * 处理跨包边界的编码单元
 */
export class RleStreamDecoder {
  private output: Uint8Array;
  private outputPos = 0;
  private partial: number[] = [];

  constructor(totalSize: number) {
    this.output = new Uint8Array(totalSize);
  }

  feed(chunk: Uint8Array): void {
    const data = this.partial.length > 0 ? new Uint8Array([...this.partial, ...chunk]) : chunk;
    this.partial = [];
    let i = 0;
    while (i < data.length && this.outputPos < this.output.length) {
      const b = data[i++];
      if (b & 0x80) {
        if (i + 1 > data.length) {
          this.partial = [b];
          break;
        }
        const len = (b & 0x7f) + 3;
        const v = data[i++];
        const end = Math.min(this.outputPos + len, this.output.length);
        this.output.fill(v, this.outputPos, end);
        this.outputPos = end;
      } else {
        const len = b + 1;
        if (i + len > data.length) {
          this.partial = [b, ...data.slice(i)];
          break;
        }
        const end = Math.min(this.outputPos + len, this.output.length);
        for (let p = this.outputPos; p < end; p++) this.output[p] = data[i++];
        this.outputPos = end;
      }
    }
  }

  get outputPos_(): number {
    return this.outputPos;
  }

  getDecompressed(): Uint8Array {
    return this.output;
  }
}
