import { chromium, request } from 'playwright';

const base = 'http://127.0.0.1:5173';
const user = process.env.SYNC_USER || `sync${Date.now() % 100000}`;
const password = 'TestPassw0rd!23';
const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
const reg = await api.post(process.env.SYNC_USER ? '/foeflow/mail/login' : '/foeflow/mail/register', { data: { username: user, password } });
console.log('AUTH', reg.status());
if (reg.status() !== 200) throw new Error(`auth_failed:${reg.status()}`);
const cookie = reg.headers()['set-cookie'].split(';')[0].split('=');

const browser = await chromium.launch();
async function makeClient() {
  const context = await browser.newContext();
  await context.addCookies([{ name: cookie[0], value: cookie[1], url: base }]);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  page.on('response', response => {
    if (response.url().includes('/foeflow/sync/') && response.status() >= 400) {
      console.log('SYNC_ERROR', response.status(), response.url());
      void response.text().then(text => console.log('SYNC_ERROR_BODY', text)).catch(() => {});
    }
  });
  await page.goto(`${base}/foeflow/`);
  await page.getByRole('button', { name: '创作 Agent', exact: true }).waitFor({ timeout: 30000 });
  return page;
}
async function sync(page) {
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '立即同步', exact: true }).click();
  await page.waitForTimeout(2500);
}
async function saveDraft(page, contentText) {
  await page.evaluate(async (text) => {
    const { saveDraft } = await import('/foeflow/src/lib/draftStorage.ts');
    await saveDraft({ id: 'shared-draft-1', templateId: 't1', mode: 'quick', paramsJson: {}, contentHtml: `<p>${text}</p>`, contentText: text, createdAt: Date.now() });
  }, contentText);
}
async function drafts(page) {
  return page.evaluate(async () => {
    const { getAllDrafts } = await import('/foeflow/src/lib/draftStorage.ts');
    return (await getAllDrafts()).map((d) => d.contentText).sort();
  });
}

const A = await makeClient();
const B = await makeClient();
await A.evaluate(async () => {
  const { saveAgentRuntimeMode } = await import('/foeflow/src/lib/settingsStorage.ts');
  await saveAgentRuntimeMode('loop');
});
await saveDraft(A, '初稿');
await sync(A);
await sync(B);
console.log('B_PULL', JSON.stringify(await drafts(B)));
if (!(await drafts(B)).includes('初稿')) throw new Error('initial_pull_missing');
const syncedRuntime = await B.evaluate(async () => {
  const { getAgentRuntimeMode } = await import('/foeflow/src/lib/agentRuntimeMode.ts');
  const { loadSettings } = await import('/foeflow/src/lib/settingsStorage.ts');
  return { active: getAgentRuntimeMode(), stored: (await loadSettings()).agentRuntime };
});
if (syncedRuntime.active !== 'loop' || syncedRuntime.stored !== 'loop') throw new Error('agent_runtime_sync_missing');
console.log('RUNTIME_SYNC_OK', JSON.stringify(syncedRuntime));
await saveDraft(A, 'A 版本');
await sync(A);
await saveDraft(B, 'B 版本');
await sync(B);
await sync(B);
const bFinal = await drafts(B);
console.log('B_FINAL', JSON.stringify(bFinal));
if (!['A 版本', 'B 版本'].every(text => bFinal.includes(text))) throw new Error('conflict_copy_missing');
await sync(A);
const aFinal = await drafts(A);
console.log('A_FINAL', JSON.stringify(aFinal));
if (!['A 版本', 'B 版本'].every(text => aFinal.includes(text))) throw new Error('conflict_copy_pull_missing');

await B.context().setOffline(true);
await saveDraft(B, '断网写入');
await B.context().setOffline(false);
await sync(B);
await sync(A);
const afterOffline = await drafts(A);
console.log('A_AFTER_OFFLINE', JSON.stringify(afterOffline));
if (!['A 版本', 'B 版本', '断网写入'].every(text => afterOffline.includes(text))) throw new Error('offline_write_missing');
console.log('SYNC_UI_OK');
await browser.close();
