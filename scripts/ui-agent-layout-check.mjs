import { chromium, request } from 'playwright';

const base = 'http://127.0.0.1:5173';
const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
const auth = await api.post('/foeflow/mail/login', { data: { username: 'sync22049', password: 'TestPassw0rd!23' } });
if (auth.status() !== 200) throw new Error('login_failed');
const cookie = auth.headers()['set-cookie'].split(';')[0].split('=');
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
await context.addCookies([{ name: cookie[0], value: cookie[1], url: base }]);
const page = await context.newPage();
let writes = 0, audits = 0;
page.on('dialog', async dialog => { console.log('CONFIRM', dialog.message()); await dialog.accept(); });
page.on('pageerror', error => console.log('PAGEERROR', error.message));
const reply = content => ({ model: 'layout-mock', choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
function decide(data) {
  const allowed = data.allowedActions ?? [];
  if (!data.draft && allowed.includes('write')) return { tool: 'write', instructions: '写初稿', repairCriterionIds: [] };
  if (data.audit?.issues?.some(issue => issue.severity === 'high') && allowed.includes('write')) return { tool: 'write', instructions: '修订', repairCriterionIds: [] };
  for (const tool of ['audit', 'review', 'layout', 'submit']) if (allowed.includes(tool)) return { tool };
  return { tool: allowed[0] ?? 'submit' };
}
await page.route('**/foeflow/model/chat/completions', async route => {
  const body = route.request().postDataJSON();
  const system = String(body.messages?.[0]?.content ?? '');
  const user = String(body.messages?.at(-1)?.content ?? '');
  let data = {};
  try { data = JSON.parse(user); } catch { /* plain audit prompt */ }
  let content = '';
  if (system.includes('任务预检')) {
    const evidence = data.evidence[0], refs = [{ evidenceId: evidence.id, revision: evidence.revision, start: 0, end: evidence.text.length, quote: evidence.text }];
    content = JSON.stringify({ factPatch: {}, taskPatch: { baseRevision: data.task.revision, refs, objective: '春季读书会通知', intents: ['inform'], criteria: [{ id: 'body', origin: 'user', refs, severity: 'blocking', verification: 'deterministic', rule: { kind: 'length', min: 1, unit: 'visible_characters' } }] } });
  } else if (system.includes('有界编辑协调器')) content = JSON.stringify(decide(data));
  else if (system.includes('公开正文写作工具')) { writes++; content = JSON.stringify({ title: '春季读书会', bodyMarkdown: writes === 1 ? '请登陆平台报名。' : '请登录平台报名。' }); }
  else if (system.includes('教育类公众号推文审核专家')) { audits++; content = JSON.stringify(audits === 1 ? [{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '用词错误', suggestion: '改为登录' }] : []); }
  else if (system.includes('独立审稿器')) content = JSON.stringify({ blocking: [], notes: [] });
  else if (system.includes('公众号 HTML 排版器')) { const doc = data.document; content = `<article><h1>${doc.title}</h1>${doc.blocks.map(block => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`; }
  else content = 'write';
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply(content)) });
});
await page.goto(`${base}/foeflow/`);
await page.getByRole('button', { name: '创作 Agent', exact: true }).waitFor({ timeout: 30000 });
const welcome = page.getByRole('button', { name: /开始使用|关闭|知道了/ });
if (await welcome.count()) await welcome.first().click().catch(() => {});
await page.getByRole('button', { name: '创作 Agent', exact: true }).click();
if (await page.getByRole('button', { name: '新建', exact: true }).count()) await page.getByRole('button', { name: '新建', exact: true }).click();
await page.getByRole('heading', { name: '创作 Agent', exact: true }).waitFor();
await page.waitForTimeout(500);
const composer = page.getByLabel('写作需求或现有稿件');
const noOverflow = async name => {
  const value = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  console.log('NO_OVERFLOW', name, value);
  if (!value) throw new Error('horizontal_overflow:' + name);
};
console.log('DEFAULT_SHEET_VISIBLE', await page.locator('[data-slot="sheet-content"]').isVisible().catch(() => false));
await page.screenshot({ path: 'scripts/ui-layout-default.png', fullPage: true });
await noOverflow('default');

await composer.fill('审一下这篇，别改：春季读书会欢迎大家登陆校园活动平台报名。请携带身份证、学生证。');
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.getByText('第 1 轮发现 1 条问题', { exact: true }).waitFor({ timeout: 30000 });
const stream = await page.locator('[data-testid="agent-stream-card"]').count();
if (!stream) throw new Error('audit_report_not_in_stream');
console.log('AUDIT_IN_STREAM', stream, 'PREVIEW_VISIBLE', await page.locator('[data-slot="sheet-content"]').isVisible().catch(() => false));
await page.screenshot({ path: 'scripts/ui-layout-audit-stream.png', fullPage: true });
await noOverflow('audit-stream');

await page.getByRole('button', { name: '新建', exact: true }).click();
await composer.fill('写一篇春季读书会报名通知');
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.getByRole('button', { name: '确认成稿', exact: true }).waitFor({ timeout: 30000 });
const previewStyle = await page.locator('[data-slot="sheet-content"]').evaluate(node => ({ opacity: getComputedStyle(node).opacity, duration: getComputedStyle(node).transitionDuration }));
console.log('DESKTOP_PREVIEW', JSON.stringify(previewStyle));
await page.waitForTimeout(500);
const desktopGeometry = await page.evaluate(() => {
  const chat = document.querySelector('[data-testid="conversation"]').getBoundingClientRect();
  const sheet = document.querySelector('[data-slot="sheet-content"]').getBoundingClientRect();
  const style = getComputedStyle(document.querySelector('[data-testid="conversation"]'));
  return { chatRight: chat.right, sheetLeft: sheet.left, gap: sheet.left - chat.right, chatWidth: chat.width, computedWidth: style.width, maxWidth: style.maxWidth, parentWidth: document.querySelector('[data-testid="conversation"]').parentElement.getBoundingClientRect().width };
});
console.log('DESKTOP_GEOMETRY', JSON.stringify(desktopGeometry));
if (desktopGeometry.gap < 0) throw new Error('desktop_preview_overlap');
await page.screenshot({ path: 'scripts/ui-layout-preview.png', fullPage: true });
await noOverflow('desktop-preview');

await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(400);
console.log('MOBILE_OVERLAY', await page.locator('[data-slot="sheet-overlay"]').isVisible());
await page.screenshot({ path: 'scripts/ui-layout-mobile.png', fullPage: true });
await noOverflow('mobile-preview');
const candidateText = await page.locator('[data-slot="sheet-content"]').innerText();
await page.getByRole('button', { name: '关闭排版预览', exact: true }).click();
await page.getByRole('button', { name: '打开排版预览', exact: true }).click();
await page.waitForTimeout(400);
const reopenedText = await page.locator('[data-slot="sheet-content"]').innerText();
if (reopenedText !== candidateText) throw new Error('candidate_lost_after_reopen');
console.log('REOPEN_PRESERVES_CANDIDATE', true);
await browser.close();
