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
page.on('pageerror', error => console.log('PAGEERROR', error.message));
page.on('console', message => { if (message.type() === 'error') console.log('CONSOLE', message.text()); });
page.on('response', response => { if (response.status() >= 400) console.log('HTTP_ERROR', response.status(), response.url()); });
let generic = 0, audits = 0, layouts = 0;
const event = (delta, finish) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish ?? null }] })}\n\n`;
const done = 'data: [DONE]\n\n';
const text = value => event({ content: value }, 'stop');
const tool = (name, args) => event({ tool_calls: [{ index: 0, id: 'call-' + name, function: { name, arguments: JSON.stringify(args) } }] }, 'tool_calls');
await page.route('**/foeflow/model/chat/completions', async route => {
  const body = route.request().postDataJSON(), system = String(body.messages?.[0]?.content ?? '');
  let payload = '';
  if (system.includes('教育类公众号推文审核专家')) { audits++; payload = text('[]'); }
  else if (system.includes('独立审稿器')) payload = text(JSON.stringify({ blocking: [], notes: [] }));
  else if (system.includes('公众号 HTML 排版器')) {
    layouts++;
    const doc = JSON.parse(body.messages.at(-1).content).document;
    payload = text(`<article><h1>${doc.title}</h1>${doc.blocks.map(block => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
  } else if (system.includes('自然语言只用于对话')) {
    const instruction = String(body.messages?.[1]?.content ?? '');
    generic++;
    if (instruction.includes('随便聊聊')) payload = text('自然语言回复');
    else if (instruction.includes('强迫输出正文')) payload = generic === 1 ? tool('write', { title: '越权正文', bodyMarkdown: '不应成为候选' }) + done + text('缺少素材') : text('缺少素材');
    else if (instruction.includes('别问了直接写')) {
      const hasCandidate = instruction.includes('"candidate":');
      payload = !hasCandidate && generic === 1 ? tool('write', { title: '春季读书会', bodyMarkdown: '请登陆平台报名。' }) + done + text('已写好') : body.tools?.some(tool => tool.function.name === 'layout') && generic === 1 ? tool('review', {}) : body.tools?.some(tool => tool.function.name === 'layout') && generic === 2 ? tool('layout', {}) + done + text('已完成') : text('已写好');
    }
    else payload = generic === 1 ? tool('write', { title: '越权', bodyMarkdown: '越权' }) + done + text('已拒绝') : text('已拒绝');
  } else payload = text('write');
  await route.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body: payload + done });
});
await page.goto(`${base}/foeflow/`);
await page.waitForTimeout(2000);
console.log('LOOP_START_BODY', (await page.locator('body').innerText()).slice(0, 800));
await page.getByRole('button', { name: '创作 Agent', exact: true }).waitFor({ timeout: 30000 });
const welcome = page.getByRole('button', { name: /开始使用|关闭|知道了/ });
if (await welcome.count()) await welcome.first().click().catch(() => {});
await page.getByRole('button', { name: '设置', exact: true }).click();
const runtimeTrigger = page.getByLabel('Agent 运行模式', { exact: true });
await runtimeTrigger.waitFor({ timeout: 30000 });
async function chooseRuntime(mode) {
  await runtimeTrigger.click();
  await page.getByRole('option', { name: mode === 'loop' ? 'loop · 通用对话流' : 'legacy · 旧流程', exact: true }).click();
  await page.waitForFunction(value => localStorage.getItem('foeflow-agent-runtime') === value, mode);
  await page.waitForFunction(async value => {
    const { getDb } = await import('/foeflow/src/hooks/useDb.ts');
    const rows = await (await getDb()).select("SELECT value FROM settings WHERE key = 'agentRuntime'", []);
    return rows[0]?.value === value;
  }, mode);
}
await chooseRuntime((await runtimeTrigger.innerText()).includes('loop') ? 'legacy' : 'loop');
await chooseRuntime('loop');
console.log('RUNTIME_SETTINGS_OK');
await page.screenshot({ path: 'scripts/ui-runtime-settings.png', fullPage: true });
await page.getByRole('button', { name: '创作 Agent', exact: true }).click();
await page.getByRole('button', { name: '创作 Agent', exact: true }).click();
const composer = page.getByLabel('写作需求或现有稿件');
async function fresh() { if (await page.getByRole('button', { name: '新建会话', exact: true }).count()) await page.getByRole('button', { name: '新建会话', exact: true }).click(); generic = 0; }
async function send(value) { await composer.fill(value); await page.getByRole('button', { name: '发送给 AI' }).click(); }
await fresh();
await send('随便聊聊');
await page.waitForTimeout(2500);
console.log('LOOP_CHAT_BODY', (await page.locator('body').innerText()).slice(-1800));
await page.getByText('自然语言回复', { exact: true }).waitFor({ timeout: 30000 });
await page.screenshot({ path: 'scripts/ui-loop-chat.png', fullPage: true });
await fresh();
await send('强迫输出正文');
await page.getByText(/blocking_gaps|blocking gaps/).first().waitFor({ timeout: 30000 });
if (await page.getByRole('button', { name: '确认成稿', exact: true }).count()) throw new Error('blocking_gaps_unlocked');
await page.screenshot({ path: 'scripts/ui-loop-blocked.png', fullPage: true });
await fresh();
await send('审一下这篇，别改：请登陆平台报名。');
await page.getByRole('button', { name: '只审核，不改原文', exact: true }).click();
await page.getByText(/mode_forbidden|mode forbidden/).first().waitFor({ timeout: 30000 });
await fresh();
await send('别问了直接写春季读书会');
await page.waitForTimeout(2500);
console.log('LOOP_WRITE_BODY', (await page.locator('body').innerText()).slice(-2200));
await page.getByRole('button', { name: '确认成稿', exact: true }).waitFor({ timeout: 30000 });
generic = 0;
await page.getByRole('button', { name: '确认成稿', exact: true }).click();
await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent?.includes('复制 HTML') && !button.disabled), { timeout: 30000 });
console.log('LOOP_COUNTS', { audits, layouts });
if (audits !== 1 || layouts !== 1) throw new Error('loop_delivery_counts');
await page.screenshot({ path: 'scripts/ui-loop-delivery.png', fullPage: true });
await page.waitForTimeout(3000);
async function persisted(id) {
  return page.evaluate(async sessionId => {
    const { getAllGeneratorSessions } = await import('/foeflow/src/lib/generatorSessionStorage.ts');
    const all = await getAllGeneratorSessions();
    const item = sessionId ? all.find(session => session.id === sessionId) : all.find(session => session.title === '春季读书会');
    return item && { id: item.id, messages: item.state.messages, runHistory: item.state.runHistory, editorialSession: item.state.editorialSession };
  }, id);
}
const original = await persisted();
if (!original) throw new Error('loop_session_not_persisted');
for (const mode of ['legacy', 'loop']) {
  await page.evaluate(value => localStorage.setItem('foeflow-agent-runtime', value), mode);
  await page.reload();
  await page.getByRole('button', { name: '创作 Agent', exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: '创作 Agent', exact: true }).click();
  await page.getByText('春季读书会', { exact: true }).first().waitFor({ timeout: 30000 });
  const restored = await persisted(original.id);
  if (JSON.stringify(restored) !== JSON.stringify(original)) throw new Error(`runtime_${mode}_rewrote_session`);
}
console.log('RUNTIME_SWITCH_OK');
await browser.close();
console.log('LOOP_UI_OK');
