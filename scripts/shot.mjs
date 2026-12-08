import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const [,, url, out, ...actions] = process.argv;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: +(process.env.W || 1600), height: +(process.env.H || 900) } });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
await page.goto(url);
await page.waitForTimeout(800);
let n = 0;
for (const a of actions) {
  const i = a.indexOf('='); const cmd = i < 0 ? a : a.slice(0, i); const arg = i < 0 ? '' : a.slice(i + 1);
  if (cmd === 'click') await page.click(arg);
  else if (cmd === 'wait') await page.waitForTimeout(+arg);
  else if (cmd === 'key') await page.keyboard.press(arg);
  else if (cmd === 'eval') await page.evaluate(arg);
  else if (cmd === 'shot') await page.screenshot({ path: `${out}-${arg || n++}.png` });
  else if (cmd === 'mouse') { const [x, y] = arg.split(',').map(Number); await page.mouse.click(x, y); }
  else if (cmd === 'wheel') { const [x, y, d] = arg.split(',').map(Number); await page.mouse.move(x, y); await page.mouse.wheel(0, d); }
}
console.log(errs.join('\n') || 'no console errors');
await browser.close();
