#!/usr/bin/env node
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { OpenAICompatibleProvider } from '../src/providers/openai-compatible-provider.mjs';
import { processOne } from '../src/batch.mjs';
import { loadCatalog } from '../src/catalog.mjs';
import { loadEnv } from '../src/env.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
await loadEnv(resolve(root, '.env'));
const limitArg = process.argv.find((arg) => arg.startsWith('--limit='));
const limit = Math.max(1, Math.min(24, Number(limitArg?.split('=')[1] ?? 12)));
const modelName = process.env.OPENAI_MODEL;
const endpoint = process.env.OPENAI_BASE_URL;
if (!modelName || !endpoint || !process.env.OPENAI_API_KEY) throw new Error('Set OPENAI_BASE_URL, OPENAI_MODEL and OPENAI_API_KEY in .env before live benchmark.');

const catalog = await loadCatalog(resolve(root, 'materials/catalog.json'));
const requests = JSON.parse(await readFile(resolve(root, 'materials/examples.json'), 'utf8')).slice(0, limit);
const expected = JSON.parse(await readFile(resolve(root, 'materials/example_answers.json'), 'utf8'));
const provider = new OpenAICompatibleProvider();
const results = [];
const errors = [];
const latencies = [];
for (const request of requests) {
  const start = performance.now();
  try {
    results.push(await processOne(request, catalog, provider));
    latencies.push(performance.now() - start);
  } catch (error) {
    errors.push({ request_id: request.request_id, error: error.message });
  }
}

const succeededIds = new Set(results.map((result) => result.request_id));
const scoredExpected = expected.filter((result) => succeededIds.has(result.request_id));
const scratch = await mkdtemp(join(tmpdir(), 'autosnab-model-benchmark-'));
const expectedFile = join(scratch, 'expected.json');
const resultsFile = join(scratch, 'results.json');
await writeFile(expectedFile, JSON.stringify(scoredExpected));
await writeFile(resultsFile, JSON.stringify(results));
const evaluator = resolve(root, 'materials/evaluate.py');
const python = process.platform === 'win32' ? 'py' : (process.env.PYTHON_BIN ?? 'python3');
const args = process.platform === 'win32' ? ['-3', evaluator, expectedFile, resultsFile] : [evaluator, expectedFile, resultsFile];
const scoring = spawnSync(python, args, { encoding: 'utf8' });
await rm(scratch, { recursive: true, force: true });
let score = null;
if (scoring.status === 0) {
  try { score = JSON.parse(scoring.stdout); } catch { /* evaluator output format may change; keep raw */ }
}
const safeModel = modelName.replace(/[^a-zA-Z0-9._-]/g, '_');
const outputDir = resolve(root, 'benchmark-results');
await mkdir(outputDir, { recursive: true });
const report = {
  model: modelName,
  endpoint: new URL(endpoint).origin,
  sample_size: requests.length,
  successful_extractions: results.length,
  coverage: results.length / requests.length,
  average_latency_ms: latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : null,
  score_on_successful_subset: score?.automated_score_out_of_60 ?? null,
  errors,
  results,
  rules_baseline: 'run the same benchmark with AI_PROVIDER=rules not required; official baseline is 60/60',
};
await writeFile(join(outputDir, `${safeModel}.json`), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ ...report, results: undefined }, null, 2));
if (scoring.status !== 0) process.exitCode = 1;
