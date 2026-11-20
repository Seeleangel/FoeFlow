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
let writes = 0, audits = 0, layouts = 0;
let auditResults = [];
const reply = content => ({ model: 'delivery-gate-mock', choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
function decide(data) {
  const allowed = data.allowedActions ?? [];
  if (allowed.includes('write') && (!data.draft || data.audit?.issues?.some(issue => issue.severity === 'high'))) return { tool: 'write', instructions: '写作或修复高危问题', repairCriterionIds: [] };
  for (const tool of ['audit', 'review', 'layout', 'submit']) if (allowed.includes(tool)) return { tool };
  if (allowed.includes('ask')) return { tool: 'ask', gapIds: (data.gaps ?? []).map(gap => gap.id) };
  return { tool: allowed[0] ?? 'submit' };
}
await page.route('**/foeflow/model/chat/completions', async route => {
  const body = route.request().postDataJSON();
  const system = String(body.messages?.[0]?.content ?? '');
  const user = String(body.messages?.at(-1)?.content ?? '');
  let data = {};
  try { data = JSON.parse(user); } catch { /* plain prompt */ }
  let content = '';
  if (system.includes('任务预检')) {
    const evidence = data.evidence[0], refs = [{ evidenceId: evidence.id, revision: evidence.revision, start: 0, end: evidence.text.length, quote: evidence.text }];
    content = JSON.stringify({ factPatch: {}, taskPatch: { baseRevision: data.task.revision, refs, objective: '春季读书会通知', intents: ['inform'], criteria: [{ id: 'body', origin: 'user', refs, severity: 'blocking', verification: 'deterministic', rule: { kind: 'length', min: 1, unit: 'visible_characters' } }] } });
  } else if (system.includes('有界编辑协调器')) content = JSON.stringify(decide(data));
  else if (system.includes('公开正文写作工具')) { writes++; content = JSON.stringify({ title: '春季读书会', bodyMarkdown: writes === 1 ? '请登陆平台报名。' : '请登录平台报名。' }); }
  else if (system.includes('教育类公众号推文审核专家')) { const value = auditResults[Math.min(audits, auditResults.length - 1)] ?? []; audits++; content = JSON.stringify(value); }
  else if (system.includes('独立审稿器')) content = JSON.stringify({ blocking: [], notes: [] });
  else if (system.includes('公众号 HTML 排版器')) { layouts++; const doc = data.document; content = `<article><h1>${doc.title}</h1>${doc.blocks.map(block => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`; }
  else content = 'write';
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply(content)) });
});
await page.goto(`${base}/foeflow/`);
await page.getByRole('button', { name: '创作 Agent', exact: true }).waitFor({ timeout: 30000 });
await page.getByRole('button', { name: '创作 Agent', exact: true }).click();
const composer = page.getByLabel('写作需求或现有稿件');
async function newSession() {
  if (await page.getByRole('button', { name: '新建会话', exact: true }).count()) await page.getByRole('button', { name: '新建会话', exact: true }).click();
}
async function send(text) { await composer.fill(text); await page.getByRole('button', { name: '发送给 AI' }).click(); }
function counts(label) { console.log(label, { writes, audits, layouts }); }
await newSession();
auditResults = [[]];
await send('我想写春季读书会文章');
await page.getByRole('button', { name: '允许虚构', exact: true }).waitFor({ timeout: 30000 });
counts('CLARIFICATION');
if (writes || audits || layouts) throw new Error('clarification_did_not_gate_tools');
await page.screenshot({ path: 'scripts/ui-gate-clarification.png', fullPage: true });
await page.getByLabel('目标读者与使用场景').fill('教师，公众号阅读');
await page.getByRole('button', { name: '允许虚构', exact: true }).click();
await page.getByRole('button', { name: '提交回答', exact: true }).click();
await page.getByRole('button', { name: '确认成稿', exact: true }).waitFor({ timeout: 30000 });
counts('AUTHORING');
if (writes !== 1 || audits || layouts) throw new Error('authoring_audited_or_laid_out');
await page.screenshot({ path: 'scripts/ui-gate-draft.png', fullPage: true });
await page.getByRole('button', { name: '确认成稿', exact: true }).click();
await page.getByText('已确认成稿', { exact: true }).first().waitFor({ timeout: 30000 });
counts('CLEAN_DELIVERY');
if (audits !== 1 || layouts !== 1) throw new Error('clean_delivery_counts');
await page.screenshot({ path: 'scripts/ui-gate-clean.png', fullPage: true });

await page.waitForTimeout(3000);
await newSession(); writes = 0; audits = 0; layouts = 0;
auditResults = [[{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '用词错误', suggestion: '改为登录' }], []];
await send('别问了直接写春季读书会');
await page.getByRole('button', { name: '确认成稿', exact: true }).waitFor({ timeout: 30000 });
await page.getByRole('button', { name: '确认成稿', exact: true }).click();
await page.getByRole('button', { name: '让 Agent 修复', exact: true }).waitFor({ timeout: 30000 });
if (layouts) throw new Error('high_risk_laid_out_before_choice');
await page.screenshot({ path: 'scripts/ui-gate-high.png', fullPage: true });
await page.getByRole('button', { name: '让 Agent 修复', exact: true }).click();
await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent?.includes('复制 HTML') && !button.disabled), { timeout: 30000 });
counts('REPAIR_DELIVERY');
if (audits !== 2 || layouts !== 1 || writes !== 2) throw new Error('repair_delivery_counts');
await page.screenshot({ path: 'scripts/ui-gate-repair.png', fullPage: true });

await page.waitForTimeout(3000);
await newSession(); writes = 0; audits = 0; layouts = 0;
auditResults = [[{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '用词错误', suggestion: '改为登录' }]];
await send('别问了直接写春季读书会');
await page.getByRole('button', { name: '确认成稿', exact: true }).waitFor({ timeout: 30000 });
await page.getByRole('button', { name: '确认成稿', exact: true }).click();
await page.getByRole('button', { name: '我仍要确认（人工豁免）', exact: true }).waitFor({ timeout: 30000 });
await page.getByRole('button', { name: '我仍要确认（人工豁免）', exact: true }).click();
await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent?.includes('复制 HTML') && !button.disabled), { timeout: 30000 });
counts('WAIVER_DELIVERY');
if (audits !== 1 || layouts !== 1) throw new Error('waiver_delivery_counts');
await page.getByRole('tab', { name: /检查/ }).click();
await page.getByText(/audit_high_waived/).waitFor({ state: 'attached' });
await page.screenshot({ path: 'scripts/ui-gate-waiver.png', fullPage: true });
await browser.close();
