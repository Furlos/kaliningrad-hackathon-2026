// Manual only. Run inside the backend with a rotated Render secret.
// No user messages, response bodies, headers or credentials in output.
import { createRoutedProvider } from '../src/providers/openai-compatible-provider.mjs';

const base = 'https://foundation-models.api.cloud.ru/v1';
const model = 'qwen/qwen3.7-flash';
const env = process.env;
let stage = 'configuration';
let start = performance.now();
const elapsed = () => Math.round(performance.now() - start);
try {
  if (!env.AI_GATEWAY_API_KEY || env.AI_GATEWAY_BASE_URL !== base || env.AI_GATEWAY_MODEL !== model ||
      env.AI_GATEWAY_PROVIDER_SORT !== 'price' || env.AI_GATEWAY_RESPONSE_FORMAT !== 'prompt' ||
      env.AI_ROUTE_TIMEOUT_MS !== '15000' || env.CLOUDFLARE_TIMEOUT_MS !== '7000' ||
      env.AI_ROUTER_ORDER !== 'gateway,cloudflare') throw new Error();
  const router = createRoutedProvider(env);
  if (router.status().routes.map(r => r.name).join(',') !== 'cloudru,cloudflare') throw new Error();
  stage = 'models';
  const res = await fetch(base + '/models', {redirect:'error', signal:AbortSignal.timeout(10000)});
  if (!res.ok) throw Object.assign(new Error(), {status:res.status});
  const found = (await res.json()).data.find(m => m.id === model);
  if (!found) throw new Error();
  console.log({stage, model, ms:elapsed(), billable:found.metadata?.is_billable});
  if (process.argv.includes('--inference')) {
    stage = 'inference';
    start = performance.now();
    // Direct adapter call: neither a cached result nor a fallback can pass this test.
    const result = await router.routes[0].provider.extract({text:'Молоко пастеризованное 3,2%, 5 л'});
    if (result.modelUsed !== model || result.quantityMicros !== 5000000n || result.unit !== 'l' ||
        result.category !== 'Молоко' || result.attributes.fatPercent !== 3.2) throw new Error();
    console.log({stage, model, ms:elapsed(), validated:true});
  }
} catch (error) {
  console.error({stage, ms:elapsed(), status:Number.isInteger(error.status) ? error.status : null,
    error:error.name === 'TimeoutError' ? 'timeout' : 'request_or_validation_failed'});
  process.exitCode = 1;
}
