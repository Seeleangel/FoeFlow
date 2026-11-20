import { chromium, request } from 'playwright';
const base = 'http://127.0.0.1:5173';
const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
const auth = await api.post('/foeflow/mail/login', { data: { username: 'sync22049', password: 'TestPassw0rd!23' } });
if (auth.status() !== 200) throw new Error('login_failed');
const cookie = auth.headers()['set-cookie'].split(';')[0].split('=');
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addCookies([{ name: cookie[0], value: cookie[1], url: base }]);
const page = await context.newPage();
let writes = 0, audits = 0, failPreflight = false;
page.on('dialog', async dialog => { console.log('CONFIRM', dialog.message()); await dialog.accept(); });
page.on('pageerror', error => console.log('PAGEERROR', error.message));
page.on('console', message => { if (message.type() === 'error') console.log('CONSOLE_ERROR', message.text()); });
const reply = content => ({ model: 'redesign-mock', choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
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
  try { data = JSON.parse(user); } catch { /* plain prompt */ }
  if (failPreflight && system.includes('任务预检') && data.task) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'model_upstream_error' }) });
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
if (await page.getByRole('button', { name: '新建会话', exact: true }).count()) await page.getByRole('button', { name: '新建会话', exact: true }).click();
const composer = page.getByLabel('写作需求或现有稿件');
await composer.fill('写一篇春季读书会报名通知');
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.waitForTimeout(3000);
console.log('EARLY_BODY', (await page.locator('body').innerText()).slice(-1400));
await page.getByRole('tab', { name: '预览', exact: true }).click();
await page.getByRole('button', { name: '确认成稿', exact: true }).waitFor({ timeout: 30000 });
await page.waitForTimeout(500);
console.log('THREE_COLUMNS', await page.locator('nav[aria-label="会话导航"]').count(), await page.locator('main[data-testid="conversation"]').count(), await page.locator('section[aria-label="工作台"]').count());
async function assertDesktopColumns(label) {
  const box = await page.locator('main[data-testid="conversation"]').boundingBox();
  console.log('CONVERSATION_WIDTH', label, box?.width);
  if (!box || box.width < 479) throw new Error(`conversation_too_narrow_${label}_${box?.width}`);
  if (!await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)) throw new Error(`desktop_overflow_${label}`);
}
await assertDesktopColumns('1440');
await page.screenshot({ path: 'scripts/ui-redesign-desktop.png', fullPage: true });
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(350);
await assertDesktopColumns('1280');
await page.screenshot({ path: 'scripts/ui-redesign-1280.png', fullPage: true });
await page.setViewportSize({ width: 1024, height: 800 });
await page.waitForTimeout(350);
await assertDesktopColumns('1024');
await page.setViewportSize({ width: 1440, height: 900 });
await page.waitForTimeout(350);
await page.getByRole('button', { name: '关闭工作台', exact: true }).click();
if (await page.locator('section[aria-label="工作台"]').count()) throw new Error('workspace_not_closed');
await page.screenshot({ path: 'scripts/ui-redesign-closed.png', fullPage: true });
await page.locator('[data-timeline-kind="audit"]').last().getByRole('button').click();
await page.getByRole('tab', { name: /审核/ }).click();
await page.screenshot({ path: 'scripts/ui-redesign-audit.png', fullPage: true });
await page.getByRole('tab', { name: /检查/ }).click();
await page.screenshot({ path: 'scripts/ui-redesign-check.png', fullPage: true });

await page.getByRole('button', { name: '关闭工作台', exact: true }).click();
await page.setViewportSize({ width: 390, height: 844 });
const mobileComposer = await composer.boundingBox();
if (!mobileComposer || mobileComposer.y < 0 || mobileComposer.y + mobileComposer.height > 844) throw new Error(`mobile_composer_offscreen ${JSON.stringify(mobileComposer)}`);
await page.screenshot({ path: 'scripts/ui-redesign-mobile-chat.png', fullPage: true });
await page.locator('header').getByRole('button', { name: '工作台', exact: true }).click();
await page.getByRole('button', { name: '返回对话', exact: true }).waitFor();
await page.getByRole('tab', { name: '预览', exact: true }).click();
await page.waitForTimeout(350);
if (await page.getByRole('button', { name: '关闭工作台', exact: true }).isVisible()) throw new Error('mobile_has_duplicate_workspace_close');
const mobileTab = await page.getByRole('tab', { name: '预览', exact: true }).boundingBox();
if (!mobileTab || mobileTab.height < 44) throw new Error(`mobile_tab_too_small_${mobileTab?.height}`);
const mobileBounds = await page.locator('[data-slot="sheet-content"]').boundingBox();
if (!mobileBounds || Math.abs(mobileBounds.x) > 1 || Math.abs(mobileBounds.width - 390) > 1) throw new Error(`mobile_workspace_not_fullscreen ${JSON.stringify(mobileBounds)}`);
await page.screenshot({ path: 'scripts/ui-redesign-mobile-workspace.png', fullPage: true });
await page.getByRole('button', { name: '返回对话', exact: true }).click();
console.log('MOBILE_WORKSPACE_OK', await page.locator('section[aria-label="工作台"]').count());

await page.setViewportSize({ width: 1440, height: 900 });
await composer.fill('请再润色春季读书会通知');
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.locator('section[aria-label="Agent 运行轨迹"]').nth(1).getByText('Agent · 已完成', { exact: true }).waitFor({ timeout: 30000 });
const kinds = await page.locator('[data-timeline-kind]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-timeline-kind')));
const users = [...kinds.keys()].filter(index => kinds[index] === 'user'), runIndexes = [...kinds.keys()].filter(index => kinds[index] === 'run');
if (users.length !== 2 || runIndexes.length !== 2 || !(users[0] < runIndexes[0] && runIndexes[0] < users[1] && users[1] < runIndexes[1])) throw new Error(`multiturn_order_${kinds.join(',')}`);
const latestAuditMilestone = await page.locator('[data-timeline-kind="audit"]').last().innerText();
if (!latestAuditMilestone.includes('0 条问题')) throw new Error(`audit_milestone_order_${latestAuditMilestone}`);
await page.screenshot({ path: 'scripts/ui-redesign-multiturn.png', fullPage: true });
await page.getByRole('button', { name: '新建会话', exact: true }).click();
writes = 0; audits = 0;
await composer.fill('审一下这篇，别改：春季读书会欢迎大家登陆校园活动平台报名。请携带身份证、学生证。');
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.getByRole('button', { name: '只审核，不改原文', exact: true }).click();
await page.waitForTimeout(1500);
console.log('PURE_BODY', (await page.locator('body').innerText()).slice(-1200));
await page.getByText('第 1 轮 · 1 条问题', { exact: true }).waitFor({ timeout: 30000 });
if (await page.getByText('会话未保存，本地候选仍保留；请处理版本冲突或重试。', { exact: true }).count()) throw new Error('unexpected_save_conflict');
if (await page.getByRole('button', { name: '确认成稿', exact: true }).count()) throw new Error('audit_only_has_confirm');
await page.screenshot({ path: 'scripts/ui-redesign-audit-only.png', fullPage: true });
await page.getByRole('button', { name: '驳回', exact: true }).click();
await page.getByRole('combobox', { name: '驳回理由码' }).click();
await page.getByRole('option', { name: '误报', exact: true }).click();
await page.locator('section[aria-label="Agent 审核报告"]').getByText('已保存', { exact: true }).waitFor();

await page.getByRole('button', { name: '新建会话', exact: true }).click();
failPreflight = true;
await composer.fill('写一篇会失败的稿件');
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.locator('section[aria-label="本轮失败"]').waitFor({ timeout: 30000 });
console.log('FAILURE_CARDS', await page.locator('section[aria-label="本轮失败"]').count());
await page.getByText('任务在首个工具步骤前停止', { exact: true }).waitFor();
await page.getByText('任务预检 · 0 步', { exact: true }).waitFor();
if ((await page.locator('body').innerText()).includes('preflight')) throw new Error('technical_stage_leaked');
if (await page.locator('main article').filter({ hasText: '模型服务暂时不可用' }).count()) throw new Error('duplicate_failure_summary');
await page.screenshot({ path: 'scripts/ui-redesign-failure.png', fullPage: true });
console.log('OVERFLOW', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await browser.close();
