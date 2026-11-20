import { chromium, request } from 'playwright';

const base = 'http://127.0.0.1:5173';
const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
const auth = await api.post('/foeflow/mail/login', { data: { username: 'sync22049', password: 'TestPassw0rd!23' } });
if (auth.status() !== 200) throw new Error('login_failed:' + auth.status());
const cookie = auth.headers()['set-cookie'].split(';')[0].split('=');
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
await context.addCookies([{ name: cookie[0], value: cookie[1], url: base }]);
const page = await context.newPage();
const stages = [];
let writes = 0;
let audits = 0;
page.on('pageerror', error => console.log('PAGEERROR', error.message));
page.on('dialog', async dialog => { console.log('CONFIRM_DIALOG', dialog.message()); await dialog.accept(); });

function reply(content) {
  return { model: 'browser-mock', choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 } };
}
function decide(data) {
  const allowed = data.allowedActions ?? [];
  if (!data.draft && allowed.includes('write')) return { tool: 'write', instructions: '写报名通知', repairCriterionIds: [] };
  if (data.audit?.issues?.some(issue => issue.severity === 'high') && allowed.includes('write')) return { tool: 'write', instructions: '修复错别字', repairCriterionIds: [] };
  for (const tool of ['audit', 'review', 'layout', 'submit']) if (allowed.includes(tool)) return { tool };
  return { tool: allowed[0] ?? 'submit' };
}
await page.route('**/foeflow/model/chat/completions', async route => {
  const body = route.request().postDataJSON();
  const system = String(body.messages?.[0]?.content ?? '');
  const user = String(body.messages?.at(-1)?.content ?? '');
  let data = {};
  try { data = JSON.parse(user); } catch { /* audit prompt is plain text */ }
  let stage = 'other';
  let content = '';
  if (system.includes('任务预检')) {
    stage = 'preflight';
    const task = data.task;
    const evidence = data.evidence[0];
    const refs = [{ evidenceId: evidence.id, revision: evidence.revision, start: 0, end: evidence.text.length, quote: evidence.text }];
    content = JSON.stringify({ factPatch: {}, taskPatch: { baseRevision: task.revision, refs, objective: '春季读书会报名通知', intents: ['inform'], criteria: [{ id: 'body', origin: 'user', refs, severity: 'blocking', verification: 'deterministic', rule: { kind: 'length', min: 1, unit: 'visible_characters' } }] } });
  } else if (system.includes('有界编辑协调器')) {
    stage = 'decide'; content = JSON.stringify(decide(data));
  } else if (system.includes('公开正文写作工具')) {
    stage = 'write'; writes++;
    content = JSON.stringify({ title: '春季读书会', bodyMarkdown: writes === 1 ? '请登陆平台报名。' : '请登录平台报名。' });
  } else if (system.includes('教育类公众号推文审核专家')) {
    stage = 'audit'; audits++;
    content = JSON.stringify(audits === 1 ? [{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '用词错误', suggestion: '改为登录' }] : []);
    await new Promise(resolve => setTimeout(resolve, 300));
  } else if (system.includes('独立审稿器')) {
    stage = 'review'; content = JSON.stringify({ blocking: [], notes: [] });
  } else if (system.includes('公众号 HTML 排版器')) {
    stage = 'layout';
    const doc = data.document;
    content = `<article><h1>${doc.title}</h1>${doc.blocks.map(block => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`;
  } else {
    content = 'write';
  }
  stages.push(stage);
  if (stage === 'write' && writes === 2) await new Promise(resolve => setTimeout(resolve, 1200));
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply(content)) });
});

await page.goto(`${base}/foeflow/`);
await page.getByRole('button', { name: '创作 Agent', exact: true }).waitFor({ timeout: 30000 });
const welcome = page.getByRole('button', { name: /开始使用|关闭|知道了/ });
if (await welcome.count()) await welcome.first().click().catch(() => {});
await page.getByRole('button', { name: '创作 Agent', exact: true }).click();
if (await page.getByRole('button', { name: '新建会话', exact: true }).count()) await page.getByRole('button', { name: '新建会话', exact: true }).click();
const composer = page.getByLabel('写作需求或现有稿件');
const original = '春季读书会欢迎大家登陆校园活动平台报名。请携带身份证,学生证。';
await composer.fill(`审一下这篇，别改：${original}`);
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.getByRole('button', { name: '只审核，不改原文', exact: true }).click();
await page.getByRole('tab', { name: /审核/ }).click();
await page.getByText('第 1 轮 · 1 条问题', { exact: true }).waitFor({ timeout: 30000 });
await page.getByRole('button', { name: '采纳', exact: true }).click();
await page.getByRole('button', { name: '驳回', exact: true }).click();
await page.getByLabel('驳回理由码').click();
await page.getByRole('option', { name: '误报', exact: true }).click();
await page.waitForTimeout(800);
const pureRecord = await page.evaluate(async () => {
  const { getDb } = await import('/foeflow/src/hooks/useDb.ts');
  const db = await getDb();
  const rows = await db.select('SELECT input_content,feedback_json,session_id FROM audit_records ORDER BY created_at DESC LIMIT 1', []);
  return rows[0];
});
if (!pureRecord.input_content.endsWith(original) || pureRecord.input_content.includes('别改：')) throw new Error('pure_original_changed');
const feedback = JSON.parse(pureRecord.feedback_json);
if (Object.values(feedback)[0].status !== 'rejected' || Object.values(feedback)[0].reasonCode !== 'false_positive') throw new Error('feedback_not_saved');
if (stages.includes('write')) throw new Error('audit_only_called_write');
console.log('PURE_RECORD', JSON.stringify(pureRecord));
console.log('PURE_MODEL_STAGES', JSON.stringify(stages));
await page.screenshot({ path: 'scripts/ui-audit-only-proof.png', fullPage: true });

stages.length = 0; writes = 0; audits = 0;
await page.getByRole('button', { name: '新建会话', exact: true }).click();
await composer.fill('别问了直接写春季读书会报名通知');
await page.getByRole('button', { name: '发送给 AI' }).click();
await page.getByRole('button', { name: '确认成稿', exact: true }).waitFor({ timeout: 30000 });
await page.getByRole('button', { name: '确认成稿', exact: true }).click();
await page.getByRole('button', { name: '让 Agent 修复', exact: true }).waitFor({ timeout: 30000 });
await page.getByRole('button', { name: '让 Agent 修复', exact: true }).click();
await page.getByRole('tab', { name: /审核/ }).click();
await page.getByText(/自动返工中/).waitFor({ timeout: 30000 });
const collapsed = await page.locator('section[aria-label="Agent 审核报告"] > details').evaluate(node => !node.open);
if (!collapsed) throw new Error('repair_report_not_collapsed');
console.log('REPAIR_COLLAPSED', collapsed);
await page.getByText('第 2 轮 · 0 条问题', { exact: true }).waitFor({ timeout: 30000 });
const expanded = await page.locator('section[aria-label="Agent 审核报告"] > details').evaluate(node => node.open);
if (!expanded) throw new Error('ready_report_not_expanded');
const reportText = await page.locator('section[aria-label="Agent 审核报告"]').textContent();
if (!reportText.includes('与第 2 轮正文 diff') || !reportText.includes('已修复')) throw new Error('version_diff_missing');
console.log('CREATIVE_REPORT', JSON.stringify({ expanded, diff: true, stages }));
await page.screenshot({ path: 'scripts/ui-audit-creative-proof.png', fullPage: true });
await browser.close();
