#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { createRoutedProvider } from '../src/providers/openai-compatible-provider.mjs';
import { RulesProvider } from '../src/providers/rules-provider.mjs';
import { loadEnv } from '../src/env.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
await loadEnv(resolve(root, '.env'));
const arg = (name, fallback) => process.argv.find((x) => x.startsWith('--' + name + '='))?.slice(name.length + 3) ?? fallback;
const integer = (name, fallback, max) => {
  const value = Number(arg(name, fallback));
  if (!Number.isInteger(value) || value < 1 || value > max) throw new Error('Invalid --' + name);
  return value;
};
const selected = arg('provider', 'rules');
if (!['rules','groq','gemini','cloudflare','gateway','all'].includes(selected)) throw new Error('Use --provider=rules|groq|gemini|cloudflare|gateway|all');
if (selected !== 'rules' && !process.argv.includes('--confirm-free')) throw new Error('Confirm that the selected account/model is free using --confirm-free. No paid tier.');
const limit = integer('limit', 12, 12), repeats = integer('repeats', 1, 2), batchSize = integer('batch-size', 4, 8);
const cases = JSON.parse(await readFile(resolve(root, 'test/fixtures/semantic-benchmark.json'), 'utf8')).slice(0, limit);
const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a],[b]) => a.localeCompare(b))) : item);
const project = (spec) => ({
  category: spec.category, quantity: Number(spec.quantityMicros) / 1_000_000, unit: spec.unit,
  attributes: spec.attributes, negativeAttributes: spec.negativeAttributes,
  allowedSubstitutions: spec.allowedSubstitutions, unresolvedConstraints: spec.unresolvedConstraints,
});
const rules = new RulesProvider();
const router = selected === 'rules' ? null : createRoutedProvider(process.env);
const external = router?.routes.filter((r) => selected === 'all' || selected === r.name) ?? [];
if (selected !== 'rules' && !external.length) throw new Error('No configured provider for benchmark. Set its key on backend.');
const providers = [{ name: 'rules', model: 'RulesProvider', call: (group) => Promise.all(group.map((r) => rules.extract(r))) },
  ...external.map((route) => ({
    name: route.name, model: route.provider.model,
    call: async (group) => {
      if (!router.reserve(route)) throw Object.assign(new Error('local quota'), { code: 'local_quota' });
      return route.provider.extractBatch(group);
    },
  }))];
const reports = [];
for (const provider of providers) {
  const results = cases.map((item) => ({ id: item.id, expected: item.expected, outputs: [] }));
  const latencies = [];
  let calls = 0, quotaSkipped = 0;
  for (let attempt = 0; attempt < repeats; attempt++) {
    for (let offset = 0; offset < cases.length; offset += batchSize) {
      const group = cases.slice(offset, offset + batchSize);
      const start = performance.now();
      try {
        const specs = await provider.call(group.map((c) => ({ text: c.text })));
        calls++;
        latencies.push(performance.now() - start);
        group.forEach((_item, index) => results[offset + index].outputs.push(specs[index] && !specs[index].validationError ? project(specs[index]) : { error: specs[index]?.validationError??'validation_rejected' }));
      } catch (error) {
        const local = error?.code === 'local_quota';
        if (local) quotaSkipped++; else calls++;
        const reason = local ? 'local_quota' : error?.status ? 'HTTP_' + error.status : 'upstream_or_validation_error';
        group.forEach((_item, index) => results[offset + index].outputs.push({ error: reason }));
        // Stop further upstream requests on authentication/quota rejection.
        if (provider.name !== 'rules' && [401,403,429].includes(error?.status)) {
          const route = external.find((r) => r.name === provider.name);
          if (route) route.cooldownUntil = Date.now() + 86_400_000;
        }
      }
    }
  }
  const scores = results.map((r) => ({
    id: r.id, exact: r.outputs.every((v) => !v.error && canonical(v) === canonical(r.expected)),
    stable: r.outputs.every((v) => !v.error && canonical(v) === canonical(r.outputs[0])), outputs: r.outputs,
  }));
  const successful = scores.flatMap((r) => r.outputs).filter((x) => !x.error).length;
  const sorted = [...latencies].sort((a,b) => a-b);
  reports.push({
    provider: provider.name, model: provider.model, mode: provider.name === 'rules' ? 'local_baseline' : 'live_upstream_no_fallback',
    cases: cases.length, repeats, batch_size: batchSize, calls, quota_skipped_batches: quotaSkipped,
    successful_extractions: successful, coverage: successful / (cases.length * repeats),
    exact_case_rate: scores.filter((r) => r.exact).length / cases.length,
    stability_rate: scores.filter((r) => r.stable).length / cases.length,
    mean_batch_latency_ms: sorted.length ? Math.round(sorted.reduce((a,b)=>a+b,0)/sorted.length) : null,
    p95_batch_latency_ms: sorted.length ? Math.round(sorted[Math.ceil(sorted.length * .95)-1]) : null,
    results: scores,
  });
}
const dir = resolve(root, 'benchmark-results');
await mkdir(dir, { recursive: true });
const out = resolve(dir, 'router-' + selected + '.json');
await writeFile(out, JSON.stringify(reports, null, 2) + '\n');
console.log(JSON.stringify(reports.map(({ results, ...summary }) => summary), null, 2));
console.log('Full synthetic benchmark report: ' + out);
