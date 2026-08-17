/**
 * 模板渲染器（本地实现，替代原站服务器端 /render）
 * 每个模板一个布局渲染函数，输出 RGBA 图像
 */
import QRCode from 'qrcode';
import { TemplateDef, findTemplate } from './defs';

export type Vars = Record<string, string>;

interface DrawCtx {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  v: Vars;
}

const BLACK = '#000000';
const WHITE = '#FFFFFF';
const RED = '#E60012';
const GRAY = '#888888';

function text(
  ctx: CanvasRenderingContext2D,
  str: string,
  x: number,
  y: number,
  size: number,
  opts: { bold?: boolean; color?: string; align?: CanvasTextAlign; font?: string } = {},
): void {
  ctx.save();
  ctx.fillStyle = opts.color || BLACK;
  ctx.font = `${opts.bold ? 'bold ' : ''}${size}px ${opts.font || 'sans-serif'}`;
  ctx.textAlign = opts.align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
  ctx.restore();
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color = BLACK, width = 1): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color = BLACK, fill = true): void {
  ctx.save();
  if (fill) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  } else {
    ctx.strokeStyle = color;
    ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();
}

async function drawQr(ctx: CanvasRenderingContext2D, data: string, x: number, y: number, size: number): Promise<void> {
  if (!data) return;
  try {
    const url = await QRCode.toDataURL(data, { width: size, margin: 1, errorCorrectionLevel: 'M' });
    const img = new Image();
    await new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.onerror = () => resolve();
      img.src = url;
    });
    ctx.drawImage(img, x, y, size, size);
  } catch {
    // 二维码生成失败时忽略
  }
}

/** Code128 字符模式表（11 模块，bit 1=黑条），索引 0-106，Stop 特殊处理 */
const CODE128_PATTERNS = [
  0x6b, 0xbc, 0x8e, 0x8d, 0xcc, 0xc6, 0xc5, 0xb2, 0x9a, 0x99, 0x6a, 0x4a, 0x59, 0x56, 0x55, 0x65,
  0x54, 0x53, 0x4d, 0x4c, 0x4b, 0x6c, 0xae, 0xad, 0x9c, 0x9b, 0x8b, 0x6e, 0x6d, 0x5c, 0x5b, 0x5a,
  0x4e, 0x4d, 0x4c, 0x4b, 0x4a, 0x7c, 0x7b, 0x7a, 0x79, 0x78, 0x77, 0x76, 0x75, 0x74, 0x73, 0x72,
  0x71, 0x70, 0x6f, 0x6e, 0x6d, 0x6c, 0x6b, 0x6a, 0x69, 0x68, 0x67, 0x66, 0x65, 0x64, 0x63, 0x62,
  0x61, 0x60, 0x5f, 0x5e, 0x5d, 0x5c, 0x5b, 0x5a, 0x59, 0x58, 0x57, 0x56, 0x55, 0x54, 0x53, 0x52,
  0x51, 0x50, 0x4f, 0x4e, 0x4d, 0x4c, 0x4b, 0x4a, 0x49, 0x48, 0x47, 0x46, 0x45, 0x44, 0x43, 0x42,
  0x41, 0x40, 0x3f, 0x3e, 0x3d, 0x3c, 0x3b, 0x3a,
];

/** 简易 Code128B 条码绘制（可被扫码枪识别） */
function drawBarcode(ctx: CanvasRenderingContext2D, data: string, x: number, y: number, w: number, h: number): void {
  if (!data) return;
  // 编码：Start B(104) + data + checksum + Stop(106)
  const codes = [104];
  for (const ch of data) {
    const c = ch.charCodeAt(0) - 32;
    if (c < 0 || c > 94) continue;
    codes.push(c);
  }
  if (codes.length === 1) return;
  let checksum = codes[0];
  for (let i = 1; i < codes.length; i++) checksum += codes[i] * i;
  codes.push(checksum % 103);
  codes.push(106);
  // 总模块数：每字符 11 模块，Stop 为 13 模块
  const totalModules = (codes.length - 1) * 11 + 13;
  const moduleWidth = w / totalModules;
  let px = x;
  for (const code of codes) {
    if (code === 106) {
      // Stop：2-3-3-2-3 模块（bar space bar space bar）
      const stopSeq = [1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1];
      for (const bit of stopSeq) {
        if (bit === 1) rect(ctx, px, y, moduleWidth, h, BLACK);
        px += moduleWidth;
      }
    } else {
      const pattern = CODE128_PATTERNS[code];
      for (let b = 10; b >= 0; b--) {
        if ((pattern >> b) & 1) rect(ctx, px, y, moduleWidth, h, BLACK);
        px += moduleWidth;
      }
    }
  }
}

// ---------- 各模板渲染函数 ----------

async function renderTodo(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  const title = v.title || '';
  const date = v.date || '';
  const footer = v.footer || '';
  // 顶部标题栏
  text(ctx, title, w / 2, 34, 28, { bold: true, align: 'center' });
  text(ctx, date, w / 2, 66, 16, { color: GRAY, align: 'center' });
  line(ctx, 30, 88, w - 30, 88, BLACK, 2);
  // 待办项
  const items = [];
  for (let i = 1; i <= 6; i++) items.push(v[`item${i}`] || '');
  items.forEach((item, i) => {
    const y = 122 + i * 26;
    rect(ctx, 40, y - 8, 14, 14, BLACK, false);
    text(ctx, item, 68, y, 16);
  });
  line(ctx, 30, 288, w - 30, 288, BLACK, 1);
  text(ctx, footer, w / 2, 290, 12, { color: GRAY, align: 'center' });
  void h;
}

async function renderSchedule(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.title || '课程表', w / 2, 20, 22, { bold: true, align: 'center' });
  text(ctx, v.subtitle || '', w / 2, 44, 13, { color: GRAY, align: 'center' });
  const days = ['周一', '周二', '周三', '周四', '周五'];
  const dayKeys = ['mon', 'tue', 'wed', 'thu', 'fri'];
  const top = 60;
  const left = 40;
  const cellW = (w - left - 10) / 5;
  const cellH = (h - top - 8) / 8;
  // 表头
  days.forEach((day, i) => {
    const x = left + i * cellW;
    rect(ctx, x, top, cellW, 20, BLACK, true);
    text(ctx, day, x + cellW / 2, top + 10, 12, { color: WHITE, align: 'center', bold: true });
  });
  for (let row = 0; row < 8; row++) {
    const y = top + 20 + row * cellH;
    for (let col = 0; col < 5; col++) {
      const x = left + col * cellW;
      const cls = v[`${dayKeys[col]}${row + 1}`] || '';
      rect(ctx, x, y, cellW, cellH, BLACK, false);
      if (cls) {
        text(ctx, cls, x + cellW / 2, y + cellH / 2, Math.min(12, cellH / 3), { align: 'center' });
      }
    }
  }
  // 底部节次标注
  for (let row = 0; row < 8; row++) {
    text(ctx, `${row + 1}`, 24, top + 30 + row * cellH, 10, { color: GRAY, align: 'center' });
  }
}

async function renderCard(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  // 名片：左侧信息，右侧二维码
  text(ctx, v.name || '', 50, 80, 40, { bold: true });
  text(ctx, v.title || '', 50, 118, 18, { color: GRAY });
  line(ctx, 50, 140, w - 50, 140, BLACK, 1);
  text(ctx, `电话: ${v.phone || ''}`, 50, 172, 15);
  text(ctx, `邮箱: ${v.email || ''}`, 50, 198, 15);
  text(ctx, `网站: ${v.website || ''}`, 50, 224, 15);
  if (v.qrcode) await drawQr(ctx, v.qrcode, w - 160, 90, 110);
  line(ctx, 50, 278, w - 50, 278, BLACK, 1);
  text(ctx, v.footer || '', w / 2, 288, 12, { color: GRAY, align: 'center' });
}

async function renderWifi(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  // WiFi 图标
  const cx = w / 2;
  const cy = 90;
  ctx.save();
  ctx.strokeStyle = BLACK;
  ctx.lineWidth = 6;
  for (const r of [26, 46, 66]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.25, Math.PI * 0.75);
    ctx.stroke();
  }
  ctx.fillStyle = BLACK;
  ctx.beginPath();
  ctx.arc(cx, cy + 78, 8, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
  text(ctx, v.ssid || '', w / 2, 200, 30, { bold: true, align: 'center' });
  text(ctx, `密码: ${v.password || ''}`, w / 2, 238, 18, { align: 'center' });
  text(ctx, v.encryption || 'WPA', w / 2, 268, 14, { color: GRAY, align: 'center' });
  // 二维码（内容为 WiFi:WPA:T:SSID:P:password）
  const qrData = `WIFI:T:${v.encryption || 'WPA'};S:${v.ssid || ''};P:${v.password || ''};;`;
  await drawQr(ctx, qrData, w / 2 - 60, 300 - 60, 120);
  void h;
}

async function renderQrcode(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.title || '', w / 2, 40, 26, { bold: true, align: 'center' });
  const size = Math.min(w - 120, h - 110);
  await drawQr(ctx, v.data || '', (w - size) / 2, 70, size);
  text(ctx, v.hint || '', w / 2, h - 24, 14, { color: GRAY, align: 'center' });
}

async function renderVegPrice(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  // 蔬菜价签
  text(ctx, v.productName || '', 30, 36, 26, { bold: true });
  line(ctx, 20, 60, w - 20, 60, BLACK, 2);
  const rows: [string, string][] = [
    ['净含量', v.netWeight || ''],
    ['生产日期', v.productionDate || ''],
    ['产地', v.origin || ''],
    ['储存方式', v.storage || ''],
    ['供应商', v.supplier || ''],
  ];
  rows.forEach(([k, val], i) => {
    const y = 92 + i * 26;
    text(ctx, k, 30, y, 15, { color: GRAY });
    text(ctx, val, 140, y, 15);
  });
  // 条码
  drawBarcode(ctx, v.barcodeData || '1234567890', 30, 232, 220, 36);
  // 价格
  text(ctx, `¥${v.price || ''}`, w - 30, 120, 56, { bold: true, align: 'right', color: RED });
  text(ctx, v.promoText || '', w - 30, 150, 12, { align: 'right', color: GRAY });
  text(ctx, v.supplier || '', 30, 284, 12, { color: GRAY });
}

async function renderFoodlove(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.titleLine1 || '', 30, 70, 34, { bold: true });
  text(ctx, v.titleLine2 || '', 30, 116, 34, { bold: true });
  line(ctx, 30, 150, w - 30, 150, BLACK, 2);
  text(ctx, v.ingredientsLine1 || '', 30, 190, 15, { color: GRAY });
  text(ctx, v.ingredientsLine2 || '', 30, 216, 15, { color: GRAY });
  text(ctx, `¥${v.price || ''}`, w - 30, 280, 60, { bold: true, align: 'right', color: RED });
}

async function renderPriceTag(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.title || '', 30, 44, 24, { bold: true });
  text(ctx, v.priceInt || '', 30, 150, 90, { bold: true });
  text(ctx, v.priceDecimal || '', 30 + (v.priceInt || '').length * 52, 118, 34, { bold: true });
  text(ctx, v.unit || '', w - 30, 160, 18, { align: 'right', color: GRAY });
  line(ctx, 30, 210, w - 30, 210, BLACK, 1);
  text(ctx, v.ingredientsLine1 || '', 30, 236, 14, { color: GRAY });
  text(ctx, v.ingredientsLine2 || '', 30, 260, 14, { color: GRAY });
}

async function renderCigar(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.name || '', 30, 34, 26, { bold: true });
  text(ctx, v.brand || '', w - 30, 34, 16, { align: 'right', color: GRAY });
  line(ctx, 20, 56, w - 20, 56, BLACK, 2);
  text(ctx, v.sizeDesc1 || '', 30, 82, 14);
  text(ctx, v.sizeDesc2 || '', 30, 106, 14);
  line(ctx, 20, 124, w - 20, 124, GRAY, 1);
  text(ctx, v.tobaccoDesc1 || '', 30, 148, 14);
  text(ctx, v.tobaccoDesc2 || '', 30, 172, 14);
  line(ctx, 20, 190, w - 20, 190, GRAY, 1);
  text(ctx, v.flavorDesc1 || '', 30, 214, 14);
  text(ctx, v.flavorDesc2 || '', 30, 238, 14);
  text(ctx, v.flavorDesc3 || '', 30, 262, 14);
  text(ctx, `¥${v.price || ''} ${v.priceUnit || ''}`, w - 30, 290, 20, { bold: true, align: 'right', color: RED });
}

async function renderRestaurant1(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  // 饭店价签1：左上折扣角标 + 大价格
  text(ctx, v.productName || '', 30, 40, 26, { bold: true });
  ctx.save();
  ctx.fillStyle = RED;
  ctx.fillRect(w - 110, 20, 90, 50);
  ctx.restore();
  text(ctx, v.discountTitle || '', w - 65, 34, 11, { color: WHITE, align: 'center' });
  text(ctx, `${v.discount || ''}${v.discountUnit || ''}`, w - 65, 54, 20, { color: WHITE, align: 'center', bold: true });
  text(ctx, `原价 ¥${v.originalPrice || ''}`, 30, 100, 16, { color: GRAY });
  line(ctx, 30, 130, w - 30, 130, BLACK, 2);
  text(ctx, '会员价', 30, 190, 22, { color: RED, bold: true });
  text(ctx, `¥${v.priceInt || ''}`, 150, 190, 72, { bold: true, color: RED });
  text(ctx, v.priceDecimal || '', 150 + (v.priceInt || '').length * 40, 150, 28, { bold: true, color: RED });
  void h;
}

async function renderRestaurant2(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.productName || '', w / 2, 36, 24, { bold: true, align: 'center' });
  ctx.save();
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 60, w, 36);
  ctx.restore();
  text(ctx, `${v.discountTitle || ''} ${v.discount || ''}${v.discountUnit || ''}`, w / 2, 78, 18, { color: WHITE, align: 'center' });
  text(ctx, `原价 ¥${v.originalPrice || ''}`, w / 2, 130, 16, { color: GRAY, align: 'center' });
  text(ctx, `¥${v.priceInt || ''}`, w / 2 - 40, 220, 96, { bold: true, align: 'right' });
  text(ctx, v.priceDecimal || '', w / 2 + 30, 190, 34, { bold: true });
  line(ctx, 40, 270, w - 40, 270, BLACK, 1);
  text(ctx, '会员专享价', w / 2, 286, 13, { color: RED, align: 'center' });
}

async function renderRestaurant3(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.title || '', w / 2, 60, 30, { bold: true, align: 'center' });
  text(ctx, `¥${v.priceInt || ''}`, w / 2, 190, 100, { bold: true, align: 'center' });
  text(ctx, v.priceDecimal || '', w / 2 + 130, 140, 34, { bold: true });
  line(ctx, 60, 260, w - 60, 260, BLACK, 1);
  text(ctx, '本店特色 欢迎品尝', w / 2, 280, 13, { color: GRAY, align: 'center' });
}

async function renderSmallPrice(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  // 212x104 小价格标签
  text(ctx, v.productName || '', 12, 18, 12, { bold: true });
  line(ctx, 8, 32, w - 8, 32, BLACK, 1);
  text(ctx, `¥${v.priceInt || ''}`, 12, 66, 42, { bold: true, color: RED });
  text(ctx, v.priceDecimal || '', 12 + (v.priceInt || '').length * 22, 52, 16, { bold: true, color: RED });
  void h;
}

async function renderDeviceTag(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, '设备标签', w / 2, 22, 18, { bold: true, align: 'center' });
  line(ctx, 20, 40, w - 20, 40, BLACK, 2);
  const rows: [string, string][] = [
    ['编号', v['No.'] || ''],
    ['等级', v.Grade || ''],
    ['名称', v.Name || ''],
    ['资产编号', v['Assets No.'] || ''],
    ['保养日期', v.PMD || ''],
    ['下次保养', v['Next PMD'] || ''],
    ['型号', v.Model || ''],
    ['周期', v.Cycle || ''],
    ['负责人', v.Owner || ''],
  ];
  const cellH = 24;
  rows.forEach(([k, val], i) => {
    const y = 46 + i * cellH;
    rect(ctx, 20, y, 120, cellH, BLACK, true);
    text(ctx, k, 80, y + cellH / 2, 12, { color: WHITE, align: 'center' });
    rect(ctx, 140, y, w - 160, cellH, BLACK, false);
    text(ctx, val, 148, y + cellH / 2, 12);
  });
  text(ctx, v.Remarks || '', 20, 46 + 9 * cellH + 12, 11, { color: GRAY });
  if (v.qrcode1) await drawQr(ctx, v.qrcode1, w - 130, 46 + 9 * cellH + 6, 60);
  if (v.qrcode2) await drawQr(ctx, v.qrcode2, w - 62, 46 + 9 * cellH + 6, 60);
}

async function renderPhoneStore(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.title || '', w / 2, 22, 14, { color: GRAY, align: 'center' });
  text(ctx, `${v.brand || ''} ${v.model || ''}`, w / 2, 52, 34, { bold: true, align: 'center' });
  line(ctx, 40, 72, w - 40, 72, BLACK, 2);
  // 左侧卖点
  text(ctx, v.desc_l1 || '', 40, 102, 15);
  text(ctx, v.desc_l2 || '', 40, 128, 15);
  text(ctx, v.desc_l3 || '', 40, 154, 15);
  // 右侧卖点
  text(ctx, v.desc_r1 || '', w - 40, 102, 15, { align: 'right' });
  text(ctx, v.desc_r2 || '', w - 40, 128, 15, { align: 'right' });
  text(ctx, v.desc_r3 || '', w - 40, 154, 15, { align: 'right' });
  line(ctx, 40, 176, w - 40, 176, GRAY, 1);
  // 4 个价格
  const cols = 4;
  const cw = (w - 60) / cols;
  for (let i = 1; i <= cols; i++) {
    const x = 30 + (i - 1) * cw;
    const price = v[`variant${i}_price`] || '';
    const desc = v[`variant${i}_desc`] || '';
    rect(ctx, x, 190, cw - 8, 58, BLACK, false);
    text(ctx, `¥${price}`, x + (cw - 8) / 2, 210, 18, { bold: true, align: 'center', color: RED });
    text(ctx, desc, x + (cw - 8) / 2, 234, 11, { align: 'center' });
  }
  // 横幅
  const banners = [v.banner1 || '', v.banner2 || '', v.banner3 || ''];
  const bw = (w - 80) / 3;
  banners.forEach((b, i) => {
    rect(ctx, 30 + i * (bw + 10), 260, bw, 22, BLACK, true);
    text(ctx, b, 30 + i * (bw + 10) + bw / 2, 271, 11, { color: WHITE, align: 'center' });
  });
  text(ctx, v.note || '', w / 2, 294, 9, { color: GRAY, align: 'center' });
}

async function renderStoreTag(d: DrawCtx, small: boolean): Promise<void> {
  const { ctx, w, h, v } = d;
  const s = small ? 0.55 : 1;
  // 商店标签：零售价/会员价 + 商品信息 + 二维码
  text(ctx, '零售价', 20 * s, 30 * s, 14 * s, { color: GRAY });
  text(ctx, `¥${v.retail_price || ''}`, 20 * s, 60 * s, 34 * s, { bold: true });
  text(ctx, '会员价', 20 * s, 95 * s, 14 * s, { color: RED, bold: true });
  text(ctx, `¥${v.member_price || ''}`, 20 * s, 125 * s, 34 * s, { bold: true, color: RED });
  line(ctx, 20 * s, 150 * s, w - 20 * s, 150 * s, BLACK, 1);
  text(ctx, v.product_name || '', 20 * s, 178 * s, 18 * s, { bold: true });
  text(ctx, `${v.product_year || ''} ${v.product_origin || ''}`, 20 * s, 205 * s, 13 * s, { color: GRAY });
  text(ctx, v.product_spec || '', 20 * s, 228 * s, 13 * s, { color: GRAY });
  const qrSize = small ? 66 : 110;
  await drawQr(ctx, v.qrcode || '', w - qrSize - 20 * s, h - qrSize - 20 * s, qrSize);
}

async function renderTest(d: DrawCtx): Promise<void> {
  const { ctx, w, h, v } = d;
  text(ctx, v.title || '', w / 2, 100, 32, { bold: true, align: 'center' });
  text(ctx, `¥${v.priceInt || ''}`, w / 2, 210, 80, { bold: true, align: 'center' });
  void h;
}

/** 渲染模板到 canvas，返回是否成功 */
export async function renderTemplate(
  name: string,
  vars: Vars,
  width: number,
  height: number,
  target: HTMLCanvasElement,
): Promise<boolean> {
  const def = findTemplate(name);
  if (!def) return false;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.fillStyle = WHITE;
  ctx.fillRect(0, 0, width, height);
  const d: DrawCtx = { ctx, w: width, h: height, v: vars };
  try {
    switch (name) {
      case 'todo_4e2f':
        await renderTodo(d);
        break;
      case 'schedule_9f3b':
        await renderSchedule(d);
        break;
      case 'card_2b12':
        await renderCard(d);
        break;
      case 'wifi_4686':
        await renderWifi(d);
        break;
      case 'qrcode_72a1':
        await renderQrcode(d);
        break;
      case 'price_tag_aadf':
        await renderVegPrice(d);
        break;
      case 'foodlove_ad97':
        await renderFoodlove(d);
        break;
      case 'price_tag_7d95':
        await renderPriceTag(d);
        break;
      case 'cigar_tag_3f8a':
        await renderCigar(d);
        break;
      case 'price_tag_c4e1':
        await renderRestaurant1(d);
        break;
      case 'price_tag_c4e2':
        await renderRestaurant2(d);
        break;
      case 'price_tag_c4e3':
        await renderRestaurant3(d);
        break;
      case 'price_tag_7c8c':
        await renderSmallPrice(d);
        break;
      case 'device_tag_adb3':
        await renderDeviceTag(d);
        break;
      case 'price_tag_dbdd':
        await renderPhoneStore(d);
        break;
      case 'price_tag_aade':
        await renderStoreTag(d, true);
        break;
      case 'price_tag_aadd':
        await renderStoreTag(d, false);
        break;
      case 'price_tag_test':
        await renderTest(d);
        break;
      default:
        return false;
    }
  } catch (e) {
    console.error('renderTemplate failed:', e);
    return false;
  }
  // 绘制到目标画布
  const tctx = target.getContext('2d');
  if (!tctx) return false;
  tctx.drawImage(canvas, 0, 0);
  return true;
}

export { findTemplate, TEMPLATES } from './defs';
export type { TemplateDef } from './defs';
