import puppeteer from 'puppeteer';

// 使用 Edge 浏览器测试（与用户日常使用环境一致）
// 若未安装 Edge，可改用 Chrome：executablePath 换成 /usr/bin/google-chrome-stable
const errors = [];
const browser = await puppeteer.launch({
  headless: true,
  executablePath: '/usr/bin/microsoft-edge-stable',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--enable-features=WebBluetooth'],
});
const page = await browser.newPage();
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push('console.error: ' + msg.text());
});
page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0', timeout: 60000 });
await page.waitForSelector('.card', { timeout: 15000 });

const cards = await page.$$eval('.card-header', (els) => els.map((e) => e.textContent));
console.log('卡片:', cards.join(' | '));
console.log('画布存在:', (await page.$('canvas')) !== null);

// 画笔工具
await page.evaluate(() => {
  [...document.querySelectorAll('button.tool-button')].find((b) => b.textContent.includes('画笔'))?.click();
});
await new Promise((r) => setTimeout(r, 300));
console.log('激活工具:', (await page.$$eval('button.tool-button.active', (els) => els.map((e) => e.textContent.trim()))).join(','));

// 在画布上画几笔
await page.evaluate(() => {
  const canvas = document.querySelector('canvas');
  const rect = canvas.getBoundingClientRect();
  const fire = (type, x, y) => canvas.dispatchEvent(new MouseEvent(type, { clientX: rect.left + x, clientY: rect.top + y, bubbles: true }));
  fire('mousedown', 50, 50);
  for (let i = 0; i < 10; i++) fire('mousemove', 50 + i * 5, 50 + i * 3);
  fire('mousemove', 100, 80);
  window.dispatchEvent(new MouseEvent('mouseup'));
});
await new Promise((r) => setTimeout(r, 300));

// 检查画布有内容
const hasContent = await page.evaluate(() => {
  const canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let nonWhite = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 250) nonWhite++;
  return nonWhite;
});
console.log('画笔绘制后非白像素:', hasContent);

// 文字工具
await page.evaluate(() => {
  [...document.querySelectorAll('button.tool-button')].find((b) => b.textContent.includes('文字'))?.click();
});
await new Promise((r) => setTimeout(r, 200));
await page.evaluate(() => {
  const input = document.querySelector('input[placeholder="输入文字"]');
  if (input) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '测试文字');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  [...document.querySelectorAll('button')].find((b) => b.textContent.includes('添加文字'))?.click();
});
await new Promise((r) => setTimeout(r, 200));
await page.evaluate(() => {
  const canvas = document.querySelector('canvas');
  const rect = canvas.getBoundingClientRect();
  canvas.dispatchEvent(new MouseEvent('click', { clientX: rect.left + 120, clientY: rect.top + 80, bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));
console.log('文字放置完成');

// 模板工具 + 待办事项模板
await page.evaluate(() => {
  [...document.querySelectorAll('button.tool-button')].find((b) => b.textContent.includes('模板'))?.click();
});
await new Promise((r) => setTimeout(r, 200));
await page.evaluate(() => {
  const select = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.includes('待办事项')));
  if (select) {
    select.value = 'todo_4e2f';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await new Promise((r) => setTimeout(r, 1200));
console.log('模板变量数:', (await page.$$eval('.tmpl-vars label', (els) => els.length)));

// 设置面板 + 深色模式
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('设置'));
  btn?.click();
});
await new Promise((r) => setTimeout(r, 400));
console.log('设置面板打开:', (await page.$('.settings-panel.open')) !== null);
await page.evaluate(() => {
  const toggle = document.querySelector('.settings-panel .settings-toggle');
  toggle?.click();
});
await new Promise((r) => setTimeout(r, 300));
console.log('深色主题:', await page.evaluate(() => document.documentElement.getAttribute('data-theme')));

// 截图
await page.screenshot({ path: '/home/hantao/myCode/墨水屏/web/tests/screenshot.png', fullPage: true });
console.log('截图已保存');

console.log('\n控制台错误数:', errors.length);
if (errors.length) console.log(errors.slice(0, 10).join('\n'));
await browser.close();
process.exit(errors.length > 0 ? 1 : 0);
