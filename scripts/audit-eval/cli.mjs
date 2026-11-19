// Vite loads the same TypeScript and aliases as the app; no UI is started.
import { createServer } from 'vite';
let server;
try {
  server = await createServer({ mode: 'audit-eval', server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  const { main } = await server.ssrLoadModule('/scripts/audit-eval/run.ts');
  await main(process.argv.slice(2));
} catch (error) {
  const code = error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : 'evaluation_failed';
  console.error(JSON.stringify({ status: 'error', code }));
  process.exitCode = 1;
} finally {
  await server?.close();
}
