#!/usr/bin/env node
// Contest entry point: no network provider, no .env, no expected answers in generation.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadCatalog } from './catalog.mjs';
import { processBatch } from './batch.mjs';
import { RulesProvider } from './providers/rules-provider.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fields = ['request_id', 'status', 'offer_id', 'packs', 'quantity', 'unit', 'total_rub'];
const args = process.argv.slice(2);
const help = 'Usage: node src/judge.mjs requests.json submission.json [--catalog catalog.json]\n       node src/judge.mjs --check';

async function main() {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(help);
    return;
  }
  const check = args[0] === '--check';
  if (check && args.length !== 1) throw new Error(help);
  const input = resolve(check ? resolve(root, 'materials/examples.json') : args[0] ?? '');
  const output = resolve(check ? 'submission.json' : args[1] ?? '');
  if (!check && (!args[0] || !args[1] || ![2, 4].includes(args.length) ||
      (args.length === 4 && (args[2] !== '--catalog' || !args[3])))) throw new Error(help);
  const catalogPath = args[2] === '--catalog' ? resolve(args[3]) : resolve(root, 'materials/catalog.json');
  if (output === input || output === catalogPath) throw new Error('Output must not overwrite input or catalog');
  const requests = JSON.parse((await readFile(input, 'utf8')).replace(/^\uFEFF/, ''));
  if (!Array.isArray(requests)) throw new Error('Input must be an array of {request_id, text}');
  const ids = new Set();
  for (const request of requests) {
    if (!request || typeof request.request_id !== 'string' || !request.request_id.trim() ||
        typeof request.text !== 'string' || !request.text.trim()) throw new Error('Each request needs nonempty request_id and text');
    if (ids.has(request.request_id)) throw new Error('Duplicate request_id: ' + request.request_id);
    ids.add(request.request_id);
  }
  const catalog = await loadCatalog(catalogPath);
  const raw = await processBatch(requests, catalog, new RulesProvider());
  if (raw.length !== requests.length) throw new Error('Result count differs from input');
  const result = raw.map((item, index) => {
    if (item.request_id !== requests[index].request_id ||
        !['exact', 'analog', 'no_match'].includes(item.status) ||
        !['kg', 'l', 'pcs'].includes(item.unit)) throw new Error('Invalid result at index ' + index);
    if (item.status === 'no_match') {
      if (['offer_id', 'packs', 'quantity', 'total_rub'].some(key => item[key] !== null))
        throw new Error('Invalid no_match result');
    } else {
      const offer = catalog.find(o => o.offer_id === item.offer_id);
      if (!offer || offer.base_unit !== item.unit || !Number.isInteger(item.packs) ||
          item.packs <= 0 || item.packs > offer.stock_packs ||
          !Number.isFinite(item.quantity) || item.quantity <= 0 ||
          Math.abs(item.quantity - item.packs * offer.pack_quantity) > 1e-6 ||
          item.total_rub !== item.packs * offer.pack_price_rub) throw new Error('Invalid catalog calculation');
    }
    return Object.fromEntries(fields.map(key => [key, item[key]]));
  });
  await writeFile(output, JSON.stringify(result, null, 2) + '\n', 'utf8');
  console.log('RulesProvider (no LLM/API): wrote ' + result.length + ' records to ' + output);
  if (!check) return;
  // The official answers are used only by the unchanged organizer evaluator.
  const evaluator = resolve(root, 'materials/evaluate.py');
  const expected = resolve(root, 'materials/example_answers.json');
  let execution;
  for (const [command, prefix] of [['python3', []], ['python', []], ['py', ['-3']]]) {
    execution = spawnSync(command, [...prefix, evaluator, expected, output], { encoding: 'utf8' });
    if (execution.error?.code !== 'ENOENT') break;
  }
  if (execution?.error) throw new Error('Python 3.9+ required for --check: ' + execution.error.message);
  if (execution?.status !== 0) throw new Error(execution?.stderr || 'Official evaluator failed');
  const report = JSON.parse(execution.stdout);
  console.log('Official open-set evaluation: ' + report.automated_score_out_of_60 + '/60');
  if (report.automated_score_out_of_60 !== 60) throw new Error('Open-set regression: expected 60/60');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
