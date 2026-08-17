import puppeteer from 'puppeteer';

// 用 Edge + 启用参数验证：
// 1) 真实环境 navigator.bluetooth 可用
// 2) 连接流程 UI 状态（注入 mock 模拟 NRF_EPD_E070）

// 第一部分：真实 Edge 蓝牙 API 可用性（非 headless，通过 X11）
const browser1 = await puppeteer.launch({
  headless: false,
  executablePath: '/usr/bin/microsoft-edge-stable',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-features=WebBluetooth'],
});
const page1 = await browser1.newPage();
await page1.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
const bt = await page1.evaluate(async () => {
  const out = { bt: 'bluetooth' in navigator };
  try { out.availability = await navigator.bluetooth?.getAvailability(); } catch (e) { out.availability = 'ERR'; }
  return out;
});
console.log('① Edge 真实蓝牙 API:', JSON.stringify(bt));
await browser1.close();

// 第二部分：连接流程 UI（注入 mock，headless 即可）
const mockBle = `
(() => {
  const encoder = new TextEncoder();
  const listeners = [];
  const notifications = [
    new Uint8Array([0x0a, 0x0d, 0x0c, 0x0b, 0x0e, 0x0f, 0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02]),
    encoder.encode('t=1700000000 bat=3900'),
    encoder.encode('mtu=100 rle=1'),
    encoder.encode('slots=4 5'),
    encoder.encode('clock_enable=1'),
  ];
  let notifIdx = 0;
  const char = {
    async readValue() { return new DataView(encoder.encode('v2.3-nrf52840-s').buffer); },
    async writeValueWithResponse() {}, async writeValueWithoutResponse() {},
    async startNotifications() {
      const timer = setInterval(() => {
        if (notifIdx >= notifications.length) { clearInterval(timer); return; }
        const data = notifications[notifIdx++];
        for (const fn of listeners) fn({ target: { value: new DataView(data.buffer, data.byteOffset, data.byteLength) } });
      }, 40);
    },
    addEventListener(type, fn) { listeners.push(fn); },
  };
  const service = { async getCharacteristic() { return char; } };
  const server = {
    connected: true,
    async connect() { return server; },
    async getPrimaryService(uuid) { if (uuid.startsWith('67fc')) throw new Error('no dfu'); return service; },
    async disconnect() {},
  };
  navigator.bluetooth = {
    async requestDevice() { return { name: 'NRF_EPD_E070', gatt: server, addEventListener() {} }; },
  };
})();
`;
const browser2 = await puppeteer.launch({
  headless: true,
  executablePath: '/usr/bin/microsoft-edge-stable',
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
});
const page2 = await browser2.newPage();
await page2.evaluateOnNewDocument(mockBle);
page2.on('pageerror', (e) => console.log('PAGEERROR:', e.message.slice(0, 200)));
await page2.goto('http://localhost:5173/', { waitUntil: 'networkidle0', timeout: 30000 });
await page2.waitForSelector('canvas', { timeout: 15000 });
await new Promise((r) => setTimeout(r, 800));
console.log('② 初始:', (await page2.evaluate(() => document.querySelector('.header-status')?.textContent?.trim())));
const btn = await page2.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '连接' && !x.disabled);
  const r = b?.getBoundingClientRect();
  return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
});
await page2.mouse.click(btn.x, btn.y);
await new Promise((r) => setTimeout(r, 2500));
const done = await page2.evaluate(() => ({
  header: document.querySelector('.header-status')?.textContent?.trim(),
  connBar: [...document.querySelectorAll('.flex-container')].map((d) => d.textContent?.trim()).find((t) => t?.startsWith('✅')),
  fwShown: document.body.textContent.includes('固件: v2.3'),
  slotsArea: [...document.querySelectorAll('.slot-btn')].length,
  disconnectBtn: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '断开'),
}));
console.log('③ 连接完成:', JSON.stringify(done, null, 1));
await browser2.close();
