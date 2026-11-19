import { chromium, request } from 'playwright';

const base = 'http://127.0.0.1:5173';
const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
const auth = await api.post('/foeflow/mail/login', { data: { username: 'sync22049', password: 'TestPassw0rd!23' } });
const cookie = auth.headers()['set-cookie'].split(';')[0].split('=');

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
await context.addCookies([{ name: cookie[0], value: cookie[1], url: base }]);
const page = await context.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('dialog', async (dialog) => {
  console.log('CONFIRM_DIALOG', dialog.message());
  await dialog.accept();
});
page.on('console', (message) => { if (message.type() === 'error') console.log('CONSOLE_ERROR', message.text()); });
await page.goto(`${base}/foeflow/`);
await page.getByRole('button', { name: '创作 Agent', exact: true }).waitFor({ timeout: 30000 });
const welcome = page.getByRole('button', { name: /开始使用|关闭|知道了/ });
if (await welcome.count()) await welcome.first().click().catch(() => {});

await page.getByRole('button', { name: '创作 Agent', exact: true }).click();
await page.getByRole('button', { name: 'Agent 创作', exact: true }).click().catch(() => {});
await page.getByLabel('写作需求或现有稿件').fill('审一下这篇，别改：春季读书会欢迎大家登陆校园活动平台报名。请携带身份证,学生证。');
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.waitForTimeout(3000);
console.log('CONFIRM_TEXT', (await page.locator('body').innerText()).match(/只审核[\s\S]{0,120}/)?.[0]);
console.log('MID_TEXT', (await page.locator('body').innerText()).slice(-800));
const confirmBtn = page.getByRole('button', { name: /只审核|确认|继续/ }).first();
if (await confirmBtn.count()) await confirmBtn.click().catch(() => {});
await page.waitForTimeout(25000);
await page.screenshot({ path: 'scripts/ui-audit-only.png', fullPage: true });
console.log('BODY_TAIL', (await page.locator('body').innerText()).slice(-1600));
await browser.close();
