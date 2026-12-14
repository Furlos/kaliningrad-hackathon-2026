#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { OpenAICompatibleProvider } from '../src/providers/openai-compatible-provider.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
import { loadEnv } from '../src/env.mjs';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
await loadEnv(resolve(root, '.env'));
const providerMode = process.argv.find((item) => item.startsWith('--provider='))?.split('=')[1] ?? 'openai-compatible';
if (!['rules','openai-compatible'].includes(providerMode)) throw new Error('Use --provider=rules or --provider=openai-compatible.');
if (providerMode === 'openai-compatible' && (!process.env.OPENAI_BASE_URL || !process.env.OPENAI_MODEL || !process.env.OPENAI_API_KEY)) {
  throw new Error('Live benchmark requires OPENAI_BASE_URL, OPENAI_MODEL and OPENAI_API_KEY in .env. No mock inference is used.');
}
const arg = (name, fallback) => Number(process.argv.find((item) => item.startsWith(`--${name}=`))?.split('=')[1] ?? fallback);
const limit = Math.max(1, Math.min(12, Math.floor(arg('limit', 12))));
const repeats = Math.max(1, Math.min(3, Math.floor(arg('repeats', 1))));
const cases = JSON.parse(await readFile(resolve(root, 'test/fixtures/semantic-benchmark.json'), 'utf8')).slice(0, limit);
const provider = providerMode === 'rules' ? new RulesProvider() : new OpenAICompatibleProvider();
const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
const runs = [];
const latencies = [];
for (const item of cases) {
  const values = [];
  for (let attempt = 0; attempt < repeats; attempt++) {
    const started = performance.now();
    try {
      const spec = await provider.extract({ text: item.text });
      const actual = {
        category: spec.category,
        quantity: Number(spec.quantityMicros) / 1_000_000,
        unit: spec.unit,
        attributes: spec.attributes,
        negativeAttributes: spec.negativeAttributes,
        allowedSubstitutions: spec.allowedSubstitutions,
        unresolvedConstraints: spec.unresolvedConstraints,
      };
      values.push(actual);
      latencies.push(performance.now() - started);
    } catch (error) {
      values.push({ error: error.message });
    }
  }
  const same = values.every((value) => canonical(value) === canonical(values[0]));
  const exact = values.every((value) => canonical(value) === canonical(item.expected));
  runs.push({ id: item.id, exact, stable: same, outputs: values });
}
const successes = runs.flatMap((run) => run.outputs).filter((value) => !value.error).length;
const latenciesSorted = [...latencies].sort((a, b) => a - b);
const report = {
  provider: providerMode,
  model: providerMode === 'rules' ? 'RulesProvider' : process.env.OPENAI_MODEL,
  endpoint: providerMode === 'rules' ? null : new URL(process.env.OPENAI_BASE_URL).origin,
  sample_size: cases.length,
  repeats,
  calls: cases.length * repeats,
  successful_extractions: successes,
  coverage: successes / (cases.length * repeats),
  exact_case_rate: runs.filter((run) => run.exact).length / cases.length,
  stability_rate: runs.filter((run) => run.stable).length / cases.length,
  average_latency_ms: latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : null,
  p95_latency_ms: latenciesSorted.length ? Math.round(latenciesSorted[Math.ceil(latenciesSorted.length * 0.95) - 1]) : null,
  cases: runs,
};
const output = resolve(root, 'benchmark-results');
await mkdir(output, { recursive: true });
const safeModel = (providerMode === 'rules' ? 'rules' : process.env.OPENAI_MODEL).replace(/[^A-Za-z0-9._-]/g, '_');
await writeFile(resolve(output, `semantic-${safeModel}.json`), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ ...report, cases: runs.map(({ id, exact, stable, outputs }) => ({ id, exact, stable, errors: outputs.filter((x) => x.error).map((x) => x.error) })) }, null, 2));
