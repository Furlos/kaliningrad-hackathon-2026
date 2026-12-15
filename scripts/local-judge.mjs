// Cross-platform local evaluation launcher. Never use this SQLite profile for hosted production.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2];
const env = { ...process.env };
let args;
if (mode === 'build') {
  if (!process.env.npm_execpath) throw new Error('Run npm run build:judge');
  Object.assign(env, { VITE_API_MODE: 'http', VITE_API_BASE_URL: '/api/v1', AUTOSNAB_NO_FFMPEG_DOWNLOAD: '1' });
  args = [process.env.npm_execpath, 'run', 'build'];
} else if (mode === 'start') {
  const port = process.env.PORT || '8787';
  Object.assign(env, {
    AI_PROVIDER: 'rules', HOST: '127.0.0.1', PORT: port,
    DATABASE_URL: '', REQUIRE_DATABASE: '0',
    AUTH_SQLITE_PATH: resolve(root, 'data/judge-accounts.sqlite'),
    COOKIE_SECURE: '0', DEMO_ACCOUNT: '1',
    PUBLIC_ORIGIN: 'http://127.0.0.1:' + port,
    CATALOG_PATH: resolve(root, 'materials/catalog.json')
  });
  console.log('Local judge profile: http://127.0.0.1:' + port + ' (RulesProvider, no external key)');
  args = [resolve(root, 'src/server.mjs')];
} else {
  throw new Error('Expected build or start');
}
const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = signal ? 1 : (code ?? 1); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
