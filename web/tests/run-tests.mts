/**
 * 图像管线与协议层测试（node + esbuild 运行）
 * 运行：npx esbuild tests/run-tests.mts --bundle --format=esm --platform=node --outfile=/tmp/tests.mjs && node /tmp/tests.mjs
 */
class MockImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }
}
(globalThis as any).ImageData = MockImageData;

(globalThis as any).document = {
  createElement: (tag: string) => {
    if (tag === 'canvas') {
      const c: any = { width: 0, height: 0, _data: new Uint8ClampedArray(0) };
      c.getContext = () => ({
        putImageData: (img: any) => {
          c._data = img.data;
        },
        drawImage: () => {},
        fillRect: () => {},
        clearRect: () => {},
        getImageData: () => ({ data: c._data }),
        setTransform: () => {},
        translate: () => {},
        rotate: () => {},
        scale: () => {},
        save: () => {},
        restore: () => {},
        fillText: () => {},
        measureText: () => ({ width: 0 }),
        beginPath: () => {},
        arc: () => {},
        fill: () => {},
        stroke: () => {},
      });
      c.toDataURL = () => 'data:image/png;base64,xx';
      return c;
    }
    return { style: {}, addEventListener: () => {}, classList: { add: () => {}, remove: () => {} } };
  },
};

import { rleEncode, rleDecode, rleChunks, RleStreamDecoder } from '../src/image/rle';
import { packImageData, unpackImageData } from '../src/image/encode';
import { interleave2bpp, splitLongting, mirrorRows, rotateImage, reorderRows } from '../src/image/special';
import { BleConnection } from '../src/ble/connection';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean) {
  if (cond) pass++;
  else {
    fail++;
    console.log('FAIL:', name);
  }
}

// ---------- RLE ----------
{
  const data = new Uint8Array(500);
  for (let i = 0; i < data.length; i++) data[i] = i % 7 === 0 ? 5 : (i * 31) % 251;
  const enc = rleEncode(data);
  check('RLE roundtrip', rleDecode(enc).every((v, i) => v === data[i]));
  check('RLE zeros compact', rleEncode(new Uint8Array(1000)).length < 30);
}
{
  const data = new Uint8Array(3000);
  for (let i = 0; i < data.length; i++) data[i] = (i * 7) % 13 === 0 ? 200 : i % 250;
  const chunks = rleChunks(data, 20);
  check('rleChunks 每块<=20', chunks.every((c) => c.length <= 20));
  const dec = new RleStreamDecoder(data.length);
  for (const c of chunks) dec.feed(c);
  check('RLE stream roundtrip', dec.getDecompressed().every((v, i) => v === data[i]));
}

// ---------- 像素打包（非 BWR 位级往返） ----------
for (const mode of ['BW', 'BWRY', 'SPECTRA6', '4G', '16G']) {
  const w = 40;
  const h = 30;
  const img = new ImageData(w, h) as unknown as ImageData;
  for (let i = 0; i < w * h; i++) {
    img.data[i * 4] = (i * 37) % 256;
    img.data[i * 4 + 1] = (i * 91) % 256;
    img.data[i * 4 + 2] = (i * 173) % 256;
    img.data[i * 4 + 3] = 255;
  }
  const packed = packImageData(img, mode);
  const re = packImageData(unpackImageData(packed, w, h, mode), mode);
  check(`pack/unpack 往返一致 (${mode})`, re.length === packed.length && re.every((v, i) => v === packed[i]));
}
// BWR 语义验证
{
  const w = 8;
  const h = 1;
  const img = new ImageData(w, h) as unknown as ImageData;
  const colors = [
    [0, 0, 0],
    [255, 255, 255],
    [255, 0, 0],
    [0, 0, 0],
    [255, 255, 255],
    [255, 0, 0],
    [0, 0, 0],
    [255, 255, 255],
  ];
  for (let i = 0; i < w; i++) {
    img.data[i * 4] = colors[i][0];
    img.data[i * 4 + 1] = colors[i][1];
    img.data[i * 4 + 2] = colors[i][2];
    img.data[i * 4 + 3] = 255;
  }
  const back = unpackImageData(packImageData(img, 'BWR'), w, h, 'BWR');
  let ok = true;
  for (let i = 0; i < w; i++) {
    if (back.data[i * 4] !== colors[i][0] || back.data[i * 4 + 1] !== colors[i][1] || back.data[i * 4 + 2] !== colors[i][2]) ok = false;
  }
  check('BWR 语义', ok);
}

// ---------- 特殊处理 ----------
{
  const bw = new Uint8Array(8);
  const red = new Uint8Array(8);
  bw[0] = 0b10101010;
  red[0] = 0b11001100;
  const out = interleave2bpp(bw, red);
  check('interleave2bpp 长度', out.length === 32);
  check('interleave2bpp 像素0 (bw1,red1)=3', (out[0] >> 4) === 3);
  check('interleave2bpp 像素1 (bw0,red1)=0', (out[0] & 15) === 0);
  check('splitLongting 各半', splitLongting(new Uint8Array(100))[0].length === 50);
}
{
  const img = new ImageData(10, 20) as unknown as ImageData;
  check('rotate90', rotateImage(img, 90).width === 20);
  check('rotate360', rotateImage(img, 360).width === 10);
}
{
  const data = new Uint8Array(64);
  for (let i = 0; i < 64; i++) data[i] = i;
  check('reorderRows 往返', reorderRows(reorderRows(data, 16, 8), 16, 8, true).every((v, i) => v === data[i]));
}
{
  const data = new Uint8Array(40);
  for (let i = 0; i < 40; i++) data[i] = (i * 5) % 256;
  check('mirrorRows x2', mirrorRows(mirrorRows(data, 40, 8), 40, 8).every((v, i) => v === data[i]));
}

// ---------- 上行协议 ----------
const enc = new TextEncoder();
const CONFIG = new Uint8Array([0x0a, 0x0d, 0x0c, 0x0b, 0x0e, 0x0f, 0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02]);

function makeBle(cb: any) {
  const ble = new BleConnection(cb);
  const notify = (bytes: Uint8Array) => {
    (ble as any).onNotification({ target: { value: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) } });
  };
  return { ble, notify };
}

// 非 RLE 图片回传（设备每块前发 chunk= 头）
{
  const events: any[] = [];
  const { notify } = makeBle({
    onLog: () => {},
    onStatus: () => {},
    onVersion: () => {},
    onBattery: () => {},
    onSlots: () => {},
    onCapabilities: () => {},
    onConfig: () => {},
    onDisconnected: () => {},
    onSidReceived: () => {},
    onImagePreview: (p: any) => events.push(p),
  });
  notify(CONFIG);
  notify(enc.encode('img=0 8 1 8 BW'));
  // 块1：chunk 头 + 数据
  notify(enc.encode('chunk=8 len=4'));
  notify(new Uint8Array([0b10101010, 0b01010101, 0b11110000, 0b00001111]));
  // 块2：chunk 头 + 数据
  notify(enc.encode('chunk=8 len=4'));
  notify(new Uint8Array([0xaa, 0x55, 0xf0, 0x0f]));
  await new Promise((r) => setTimeout(r, 50));
  const done = events.find((e: any) => !e.loading);
  check('非RLE 预览事件', !!done);
  check('非RLE 数据正确', done && done.width === 8 && done.received === 8);
}

// RLE 图片回传（每块 = chunk 头 + 编码数据，编码数据跨多个通知）
{
  const events: any[] = [];
  const { notify } = makeBle({
    onLog: () => {},
    onStatus: () => {},
    onVersion: () => {},
    onBattery: () => {},
    onSlots: () => {},
    onCapabilities: () => {},
    onConfig: () => {},
    onDisconnected: () => {},
    onSidReceived: () => {},
    onImagePreview: (p: any) => events.push(p),
  });
  notify(CONFIG);
  notify(enc.encode('img=0 64 1 64 BW'));
  // 构造 64 字节数据：8 段各 8 字节重复模式
  const raw = new Uint8Array(64);
  for (let i = 0; i < 64; i++) raw[i] = Math.floor(i / 8) % 2 === 0 ? 0xff : 0x00;
  const encData = rleEncode(raw);
  check('RLE 编码有效', encData.length > 0 && encData.length < raw.length);
  // chunk 头一次 + 编码数据跨多个通知
  notify(enc.encode(`chunk=64 len=${encData.length} rle=1`));
  const mid = Math.ceil(encData.length / 2);
  notify(encData.slice(0, mid));
  await new Promise((r) => setTimeout(r, 20));
  notify(encData.slice(mid));
  await new Promise((r) => setTimeout(r, 50));
  const done = events.find((e: any) => !e.loading);
  check('RLE 预览事件', !!done);
  check('RLE received=64', done && done.received === 64);
}

// 配置回传
{
  const configs: any[] = [];
  const { notify } = makeBle({
    onLog: () => {},
    onStatus: () => {},
    onVersion: () => {},
    onBattery: () => {},
    onSlots: () => {},
    onCapabilities: () => {},
    onConfig: (c: any) => configs.push(c),
    onDisconnected: () => {},
    onSidReceived: () => {},
    onImagePreview: () => {},
  });
  notify(CONFIG);
  await new Promise((r) => setTimeout(r, 20));
  check('配置回传引脚', configs.length === 1 && configs[0].pins === '0a0d0c0b0e0f1000');
  check('配置回传驱动', configs[0] && configs[0].driver === '01');
  check('配置回传槽位', configs[0] && configs[0].slot === 2);
}

// 文本消息
{
  const caps: any[] = [];
  const { ble, notify } = makeBle({
    onLog: () => {},
    onStatus: () => {},
    onVersion: () => {},
    onBattery: (mv: number) => caps.push({ bat: mv }),
    onSlots: (c: number, m: number) => caps.push({ count: c, mask: m }),
    onCapabilities: (c: any) => caps.push(c),
    onConfig: () => {},
    onDisconnected: () => {},
    onSidReceived: () => {},
    onImagePreview: () => {},
  });
  notify(CONFIG);
  notify(enc.encode('mtu=100 rle=1'));
  notify(enc.encode('t=1700000000 bat=3900'));
  notify(enc.encode('slots=4 5 2'));
  notify(enc.encode('clock_enable=1'));
  await new Promise((r) => setTimeout(r, 20));
  check('mtu=100 解析', ble.mtu === 100);
  check('rle 支持', ble.capabilities.rleSupport === true);
  check('电池 3900', caps.some((c: any) => c.bat === 3900));
  check('槽位 4/5', caps.some((c: any) => c.count === 4 && c.mask === 5));
  check('时钟使能', ble.capabilities.clockEnable === true);
}

console.log(`\n测试结果: ${pass} 通过, ${fail} 失败`);
if (fail > 0) process.exit(1);
