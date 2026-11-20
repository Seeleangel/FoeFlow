import { createServer } from 'node:http';
import { chromium, request } from 'playwright';
const base = 'http://127.0.0.1:5173';
const api = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
const auth = await api.post('/foeflow/mail/login', { data: { username: 'sync22049', password: 'TestPassw0rd!23' } });
if (auth.status() !== 200) throw new Error('login_failed');
const cookie = auth.headers()['set-cookie'].split(';')[0].split('=');
let mode = 'full';
const sse = createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' });
  const write = (value, delay) => setTimeout(() => res.write(value), delay);
  write('data: {"choices":[{"delta":{"content":"流式你好"}}]}\n\n', 50);
  if (mode === 'slow') return;
  write('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"search_event","arguments":"{\\"query\\":\\"春季\\"}"}}]}}]}\n\n', 150);
  write('data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n', 250);
  setTimeout(() => res.end('data: [DONE]\n\n'), 300);
});
await new Promise(resolve => sse.listen(5174, '127.0.0.1', resolve));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1100, height: 800 } });
await context.addCookies([{ name: cookie[0], value: cookie[1], url: base }]);
const page = await context.newPage();
await page.goto('http://127.0.0.1:5173/foeflow/');
await page.getByRole('button', { name: '创作 Agent', exact: true }).waitFor({ timeout: 30000 });
async function mount() {
  await page.evaluate(async () => {
    const React = (await import('/foeflow/node_modules/.vite/deps/react.js?v=1')).default;
    const { createRoot } = await import('/foeflow/node_modules/.vite/deps/react-dom_client.js?v=1').then(module => ({ createRoot: module.createRoot ?? module.default.createRoot }));
    const { default: StreamingRunCard } = await import('/foeflow/src/components/generator/StreamingRunCard.tsx');
    document.querySelectorAll('#stream-test-root').forEach(node => node.remove());
    const root = document.createElement('div'); root.id = 'stream-test-root';
    root.style.cssText = 'position:fixed;inset:60px;background:#fafaf9;z-index:10000;padding:24px;overflow:auto';
    document.body.appendChild(root);
    createRoot(root).render(React.createElement(StreamingRunCard, { request: {
      messages: [{ role: 'user', content: 'test' }], tools: [{ type: 'function', function: { name: 'search_event', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } }],
      tool_choice: 'auto', callId: 'browser-stream', endpoint: 'http://127.0.0.1:5174/sse',
    }, onModelCall: record => { window.streamRecord = record; } }));
  });
}
await mount();
await page.getByText('流式你好', { exact: true }).waitFor({ timeout: 10000 });
await page.getByText('search_event', { exact: true }).waitFor({ timeout: 10000 });
await page.waitForTimeout(400);
await page.locator('#stream-test-root button').filter({ hasText: 'Agent · 已完成' }).click();
await page.screenshot({ path: 'scripts/ui-stream-visible.png', fullPage: true });
const record = await page.evaluate(() => window.streamRecord);
if (!record || record.protocol !== 'sse' || record.firstTokenMs === undefined) throw new Error('stream_metadata_missing');
mode = 'slow';
await mount();
await page.getByText('流式你好', { exact: true }).waitFor({ timeout: 10000 });
const started = Date.now();
await page.getByRole('button', { name: '停止生成', exact: true }).click();
await page.getByText('流式连接已中断，已保留当前文本与工具片段。', { exact: true }).waitFor({ timeout: 5000 });
const stopMs = Date.now() - started;
if (stopMs > 1000) throw new Error('abort_too_slow_' + stopMs);
await page.screenshot({ path: 'scripts/ui-stream-stopped.png', fullPage: true });
console.log('STREAM_UI_OK', { firstTokenMs: record.firstTokenMs, protocol: record.protocol, usage: record.usage, stopMs });
await browser.close();
await new Promise(resolve => sse.close(resolve));
