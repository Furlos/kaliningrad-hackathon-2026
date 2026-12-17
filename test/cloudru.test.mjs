import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoutedProvider } from '../src/providers/openai-compatible-provider.mjs';

const env = {
  AI_ROUTER_ORDER: 'gateway,cloudflare', AI_ROUTE_TIMEOUT_MS: '15000', CLOUDFLARE_TIMEOUT_MS: '7000',
  AI_GATEWAY_BASE_URL: 'https://foundation-models.api.cloud.ru/v1', AI_GATEWAY_MODEL: 'qwen/qwen3.7-flash',
  AI_GATEWAY_RESPONSE_FORMAT: 'prompt', AI_GATEWAY_PROVIDER_SORT: 'price', AI_GATEWAY_API_KEY: 'mock-only',
  KILO_FREE_ENABLED: '1', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'mock-only', CLOUDFLARE_MODEL: '@cf/test'
};
const milk = { text: '12 л молока' };
const raw = { category: 'Молоко', quantity: 12, unit: 'l', attributes: {}, negativeAttributes: {},
  allowedSubstitutions: {}, unresolvedConstraints: [] };
const answer = (item) => Response.json({ model: env.AI_GATEWAY_MODEL, choices: [{ message: { content: JSON.stringify(item) } }] });

test('Cloud.ru request, model, attribution and cache', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => answer(raw));
  const router = createRoutedProvider(env);
  assert.deepEqual(router.routes.map(r => [r.name,r.provider.timeoutMs]), [['gateway',15000],['cloudflare',7000]]);
  assert.deepEqual(router.status().routes.map(r => r.name), ['cloudru','cloudflare']);
  assert.ok(!JSON.stringify(router.status()).includes('mock-only'));
  assert.equal((await router.extract(milk)).source, 'llm:cloudru:qwen/qwen3.7-flash');
  assert.equal((await router.extract(milk)).source, 'llm-cache:cloudru:qwen/qwen3.7-flash');
  assert.equal(mock.mock.callCount(), 1);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, env.AI_GATEWAY_BASE_URL + '/chat/completions');
  assert.equal(options.headers.authorization, 'Bearer mock-only');
  const body = JSON.parse(options.body);
  assert.equal(body.model, env.AI_GATEWAY_MODEL);
  assert.deepEqual(body.provider, { sort: 'price', allow_fallbacks: true });
  assert.equal(body.response_format, undefined);
});

test('generic gateway cannot inherit Cloud.ru routing options', async t => {
  const generic = { ...env, AI_GATEWAY_BASE_URL: 'https://example.org/v1' };
  assert.throws(() => createRoutedProvider(generic), /PROVIDER_SORT/);
  const mock = t.mock.method(globalThis, 'fetch', async () => answer(raw));
  const router = createRoutedProvider({ ...generic, AI_GATEWAY_PROVIDER_SORT: undefined });
  assert.equal((await router.extract(milk)).source, 'llm:gateway:qwen/qwen3.7-flash');
  assert.equal(JSON.parse(mock.mock.calls[0].arguments[1].body).provider, undefined);
});

test('timeout fails over to native Cloudflare within budget', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async url => {
    if (url.startsWith(env.AI_GATEWAY_BASE_URL)) throw new DOMException('timeout', 'TimeoutError');
    return Response.json({ success: true, result: {response: { category:'Молоко', quantity:12, unit:'l', unresolvedConstraints:[], categoryEvidence:'молока', quantityEvidence:'12 л',
      facts:[], packQuantity:0, packUnit:'kg', packEvidence:'' }}});
  });
  const router = createRoutedProvider(env);
  const result = await router.extract(milk);
  assert.equal(router.status().routes[0].last_result, 'timeout');
  assert.equal(JSON.parse(mock.mock.calls[1].arguments[1].body).provider, undefined);
  assert.equal(result.source, 'llm:cloudflare:@cf/test');
});

test('bad HTTP, JSON, price, quantity, unit or invented property cannot override rules', async t => {
  for (const response of [new Response('', {status:401}),new Response('', {status:429}),new Response('{'),
    ...[{price:1},{quantity:99},{unit:'kg'},{attributes:{fatPercent:3.2}}].map(patch => answer({...raw,...patch}))]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => response);
    const router = createRoutedProvider({...env,CLOUDFLARE_API_TOKEN:''});
    const result = await router.extract(milk);
    assert.equal(result.source, 'rules-fallback');
    assert.equal(result.quantityMicros, 12000000n);
    assert.equal(result.unit, 'l');
    mock.mock.restore();
  }
});

test('router skips fallback if its timeout would exceed 26s', async t => {
  t.mock.method(performance, 'now', (() => {
    let calls = 0;
    return () => ++calls <= 2 ? 0 : 19500;
  })());
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  const result = await createRoutedProvider(env).extract(milk);
  assert.equal(result.source, 'rules-fallback');
  assert.equal(mock.mock.callCount(), 1);
});

test('router diagnostics expose only safe failure classes and duration', async t => {
  for (const [problem, expected] of [
    [() => { throw Object.assign(new Error('private data'), {cause:{code:'ECONNRESET'}}); }, 'ECONNRESET'],
    [() => Response.json({choices:[{finish_reason:'length',message:{content:'private data'}}]}), 'output_limit'],
    [() => Response.json({choices:[{message:{content:'private data'}}]}), 'invalid_json']
  ]) {
    const mock = t.mock.method(globalThis, 'fetch', problem);
    const router = createRoutedProvider({...env,CLOUDFLARE_API_TOKEN:''});
    await router.extract(milk);
    const route = router.status().routes[0];
    assert.equal(route.last_result, expected);
    assert.ok(route.last_ms >= 0);
    assert.ok(!JSON.stringify(route).includes('private data'));
    mock.mock.restore();
  }
});

test('unreachable Cloud.ru skips inference without blocking requests and recovers after a successful probe', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => answer(raw));
  const router = createRoutedProvider({...env,CLOUDFLARE_API_TOKEN:''});
  await router.checkGateway(async () => 'tcp_timeout');
  assert.equal((await router.extract(milk)).source, 'rules-fallback');
  assert.equal(mock.mock.callCount(), 0);
  await router.checkGateway(async () => 'available');
  assert.equal((await router.extract(milk)).source, 'llm:cloudru:qwen/qwen3.7-flash');
  assert.equal(mock.mock.callCount(), 1);
});
