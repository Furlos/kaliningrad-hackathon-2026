#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from './catalog.mjs';
import { createProvider } from './providers/openai-compatible-provider.mjs';
import { loadEnv } from './env.mjs';
import { processBatch } from './batch.mjs';

const here = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
await loadEnv(resolve(here, '.env'));
const args = process.argv.slice(2);
let inputPath = null;
let outputPath = null;
let catalogPath = resolve(here, 'materials/catalog.json');
let providerName = process.env.AI_PROVIDER || 'rules';
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--catalog') catalogPath = resolve(args[++index]);
  else if (arg === '--provider') providerName = args[++index];
  else if (arg === '--help' || arg === '-h') {
    console.log('Usage: node src/cli.mjs <requests.json> <submission.json> [--catalog path] [--provider rules|openai-compatible|auto|router]');
    process.exit(0);
  } else if (!inputPath) inputPath = resolve(arg);
  else if (!outputPath) outputPath = resolve(arg);
  else throw new Error(`Unexpected argument: ${arg}`);
}
if (!inputPath || !outputPath) throw new Error('Input and output JSON paths are required; see --help');
const requests = JSON.parse(await readFile(inputPath, 'utf8'));
const catalog = await loadCatalog(catalogPath);
const provider = createProvider(providerName);
const result = await processBatch(requests, catalog, provider);
await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
console.log(`Wrote ${result.length} results to ${outputPath} using ${providerName}.`);
