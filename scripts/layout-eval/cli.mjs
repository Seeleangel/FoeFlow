import { createServer } from 'vite';
let server;
try {
  server = await createServer({ mode: 'layout-eval', server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  const { main } = await server.ssrLoadModule('/scripts/layout-eval/run.ts');
  await main(process.argv.slice(2));
} catch (error) {
  const code = error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : 'evaluation_failed';
  console.error(JSON.stringify({ status: 'error', code, detail: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
} finally {
  await server?.close();
}
