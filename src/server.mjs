#!/usr/bin/env node
import { checkCloudModel } from './providers/cloudru-health.mjs';
import { createServer } from 'node:http';
import { openAccountStore, makeAccountHandler } from './accounts.mjs';
import { serveFrontend } from './static-site.mjs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { loadEnv } from './env.mjs';
import { loadCatalog } from './catalog.mjs';
import { createProvider } from './providers/openai-compatible-provider.mjs';
import { compareOffers, getCatalog, getSuppliers, bulkBatch, semanticBatch, officialBatch, optimizeBasket, quoteOne, recalculateQuantity } from './service.mjs';
import { conversationTurn, splitNaturalLanguageNeeds } from './conversation.mjs';
import { diagnosticRoute, safeException, safeProviderFailure, logRequestDiagnostic } from './diagnostics.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
await loadEnv(resolve(root, '.env'));
const catalog = await loadCatalog(process.env.CATALOG_PATH ?? resolve(root, 'materials/catalog.json'));
const provider = createProvider(process.env.AI_PROVIDER ?? 'rules');
const maxBytes = 1_048_576;

async function bodyJson(request) {
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers['content-type'] ?? '')) throw Object.assign(new Error('Content-Type must be application/json'), { status: 415 });
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('Request body exceeds 1 MiB'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Body must be valid JSON'), { status: 400 }); }
}
function send(response, status, payload) {
  const json = JSON.stringify(payload);
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(json), 'cache-control': 'no-store' });
  response.end(json);
}
function requestList(value) { return Array.isArray(value) ? value : value?.requests; }
function makeRateLimiter({ generalPerMinute = Number(process.env.GENERAL_RATE_LIMIT_PER_MINUTE ?? 120), aiUnitsPerMinute = Number(process.env.AI_RATE_LIMIT_PER_MINUTE ?? 40), globalGeneralPerMinute = Number(process.env.GENERAL_GLOBAL_RATE_LIMIT_PER_MINUTE ?? 600), globalAiUnitsPerMinute = Number(process.env.AI_GLOBAL_RATE_LIMIT_PER_MINUTE ?? 40) } = {}) {
  if ([generalPerMinute, aiUnitsPerMinute, globalGeneralPerMinute, globalAiUnitsPerMinute].some((limit) => !Number.isInteger(limit) || limit < 1)) throw new Error('Rate limits must be positive integers');
  const windows = new Map();
  return (req, route, cost = 1) => {
    const now = Date.now();
    if (windows.size > 10_000) for (const [key, value] of windows) if (value.resetAt <= now) windows.delete(key);
    const expensive = ['quote','compare','basket','dialog','batch','conversation'].includes(route);
    const kind = expensive ? 'ai' : 'general';
    const address = req.socket.remoteAddress ?? 'unknown';
    const buckets = [
      [`${address}:${kind}`, expensive ? aiUnitsPerMinute : generalPerMinute],
      [`global:${kind}`, expensive ? globalAiUnitsPerMinute : globalGeneralPerMinute],
    ];
    const active = [];
    let retryAfter = null;
    for (const [bucket, limit] of buckets) {
      let value = windows.get(bucket);
      if (!value || value.resetAt <= now) { value = { used: 0, resetAt: now + 60_000 }; windows.set(bucket, value); }
      active.push([value, limit]);
      if (value.used + cost > limit) retryAfter = Math.max(retryAfter ?? 0, Math.ceil((value.resetAt - now) / 1000));
    }
    if (retryAfter !== null) return Math.max(1, retryAfter);
    for (const [value] of active) value.used += cost;
    return null;
  };
}

export function createApiServer({ catalog: activeCatalog = catalog, provider: activeProvider = provider, rateLimits, accountStore = null, accountOptions, frontendDir = null } = {}) {
const handleAccount = accountStore ? makeAccountHandler(accountStore,accountOptions) : null;
const rateLimit = makeRateLimiter(rateLimits);
let bulkActive = false;
let bulkWindow = { start: 0, count: 0 };
const allowedOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:3000,http://127.0.0.1:3000').split(',').map((item) => item.trim()).filter(Boolean);
if (allowedOrigins.includes('*')) throw new Error('Wildcard CORS is disabled; specify exact origins');
const server = createServer(async (req, res) => {
  const started = performance.now();
  const route = diagnosticRoute(req.url);
  let diagnostic = {};
  res.once('finish', () => {
    if (route !== 'other' || res.statusCode >= 500) logRequestDiagnostic({
      route, status: res.statusCode, duration_ms: Math.round(performance.now() - started), ...diagnostic,
    });
  });
  try {
    res.setTimeout(30_000, () => res.destroy());
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) { res.setHeader('access-control-allow-origin', origin); res.setHeader('vary', 'Origin'); res.setHeader('access-control-expose-headers', 'Retry-After'); }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/v1/account/')) {
      const retry=rateLimit(req,'general',1);if(retry!==null)return send(res,429,{error:'rate_limited',message:'Слишком много запросов.'});
      if(!handleAccount)return send(res,503,{error:'storage_unavailable',message:'Хранилище аккаунтов не подключено.'});
      return await handleAccount(req,res,url,bodyJson,send);
    }
    if(await serveFrontend(req,res,url,frontendDir))return;
    if (req.method === 'OPTIONS') {
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type');
      res.writeHead(204); return res.end();
    }
    const path = url.pathname.replace('/api/v1/', '');
    const generalRetry = rateLimit(req, 'general', 1);
    if (generalRetry !== null) { res.setHeader('retry-after', String(generalRetry)); return send(res, 429, { error: 'rate_limited', message: 'Too many requests; retry later.' }); }
    if (req.method === 'GET' && url.pathname === '/api/v1/health') return send(res, 200, { status: 'ok', storage: accountStore?.engine ?? 'disabled', provider: activeProvider.status?.().mode ?? process.env.AI_PROVIDER ?? 'rules', ...(typeof activeProvider.status === 'function' ? { ai: activeProvider.status() } : {}) });
    if (req.method === 'GET' && url.pathname === '/api/v1/catalog') return send(res, 200, { offers: getCatalog(activeCatalog) });
    if (req.method === 'GET' && url.pathname === '/api/v1/suppliers') return send(res, 200, { suppliers: getSuppliers(activeCatalog) });
    if (req.method !== 'POST' || !['quote','compare','basket/optimize','dialog/recalculate','conversation/turn','batch','batch/bulk','batch/semantic'].includes(path)) return send(res, 404, { error: 'not_found' });
    if (path === 'batch/bulk') {
      if (bulkActive) { res.setHeader('retry-after','2'); return send(res, 429, { error: 'bulk_busy', message: 'Массовый расчёт уже выполняется.' }); }
      const now = Date.now();
      if (now - bulkWindow.start >= 60_000) bulkWindow = { start: now, count: 0 };
      if (bulkWindow.count >= 30) {
        res.setHeader('retry-after', String(Math.max(1, Math.ceil((bulkWindow.start + 60_000 - now) / 1000))));
        return send(res, 429, { error: 'bulk_rate_limited', message: 'Лимит массового расчёта: 30 пакетов в минуту.' });
      }
      bulkActive = true; bulkWindow.count++;
      try {
        const input = await bodyJson(req);
        const result = await bulkBatch(input, activeCatalog, () => res.destroyed);
        if (!res.destroyed) return send(res, 200, result);
        return;
      } finally { bulkActive = false; }
    }
    const limiterRoute = path === 'basket/optimize' ? 'basket' : path === 'dialog/recalculate' ? 'dialog' : path === 'conversation/turn' ? 'conversation' : path === 'batch/semantic' ? 'batch' : path;
    const retryAfter = rateLimit(req, limiterRoute, 1);
    if (retryAfter !== null) { res.setHeader('retry-after', String(retryAfter)); return send(res, 429, { error: 'rate_limited', message: 'Too many requests; retry later.' }); }
    const rawInput = await bodyJson(req);
    const input = path === 'batch' ? rawInput : rawInput;
    const requests = ['batch','batch/semantic'].includes(path) ? input : requestList(input);
    let units = 1;
    if (['batch','basket/optimize','batch/semantic'].includes(path)) {
      if (!Array.isArray(requests) || requests.length > 24) throw new Error(`${path === 'batch' ? 'batch' : 'basket'} supports at most 24 requests`);
      units = Math.max(1, requests.length);
    } else if (path === 'conversation/turn') {
      const currentItems = Array.isArray(input?.context?.items) ? input.context.items.length : 0;
      units = Math.min(24, Math.max(1, currentItems + splitNaturalLanguageNeeds(input?.message ?? '').length));
    }
    if (units > 1) {
      const additionalRetry = rateLimit(req, limiterRoute, units - 1);
      if (additionalRetry !== null) { res.setHeader('retry-after', String(additionalRetry)); return send(res, 429, { error: 'rate_limited', message: 'AI item quota exceeded; retry later.' }); }
    }
    if (url.pathname === '/api/v1/quote') return send(res, 200, await quoteOne(input, activeCatalog, activeProvider));
    if (url.pathname === '/api/v1/compare') return send(res, 200, await compareOffers(input, activeCatalog, activeProvider));
    if (url.pathname === '/api/v1/basket/optimize') return send(res, 200, await optimizeBasket(requestList(input), activeCatalog, activeProvider));
    if (url.pathname === '/api/v1/dialog/recalculate') return send(res, 200, await recalculateQuantity(input, activeCatalog, activeProvider));
    if (url.pathname === '/api/v1/batch/semantic') return send(res,200,await semanticBatch(input,activeCatalog,activeProvider));
    if (url.pathname === '/api/v1/batch') {
      return send(res, 200, await officialBatch(input, activeCatalog, activeProvider));
    }
    if (url.pathname === '/api/v1/conversation/turn') {
      const result = await conversationTurn(input, activeCatalog, activeProvider);
      const reason = result.single_quote?.provider_error ?? result.basket?.provider_errors?.[0];
      if (reason) diagnostic = safeProviderFailure(reason);
      return send(res, 200, result);
    }
    return send(res, 404, { error: 'not_found' });
  } catch (error) {
    diagnostic = safeException(error);
    const isInputError = error.message.startsWith('Each ') || error.message.startsWith('Duplicate') || error.message.startsWith('request_id') || error.message.startsWith('context ') || error.message.startsWith('message ') || error.message.startsWith('Basket ') || error.message.includes('required') || error.message.includes('must be') || error.message.includes('must contain') || error.message.includes('supports at most') || error.message.includes('exceeds ') || error.message.includes('unsupported') || error.message.includes('positive quantity') || error.message.includes('Invalid decimal') || error.message.includes('Precision exceeds');
    const status = error.status ?? (error.code === 'OPTIMIZATION_LIMIT' ? 503 : isInputError ? 400 : 502);
    const errorCode = error.code === 'OPTIMIZATION_LIMIT' ? 'optimization_limit' : status === 400 ? 'invalid_request' : status === 413 ? 'payload_too_large' : status === 415 ? 'unsupported_media_type' : status === 429 ? 'rate_limited' : 'upstream_error';
    send(res, status, { error: errorCode, message: status >= 500
      ? 'Не удалось выполнить расчёт. Повторите попытку или уточните заявку.' : error.message });
  }
});
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;
return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (provider.checkGateway) {
    const probe = () => void provider.checkGateway(checkCloudModel);
    probe();
    setInterval(probe, 300_000).unref();
  }
  const accountStore=await openAccountStore();
  const server = createApiServer({accountStore,frontendDir:resolve(root,'frontend/dist')});
  const shutdown=()=>server.close(()=>void accountStore.close().finally(()=>process.exit(0)));
  process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => console.log(`AutoSnab API listening on http://${host}:${port}`));
}

