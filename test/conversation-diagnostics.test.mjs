import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticRoute, safeException, safeProviderFailure, logRequestDiagnostic } from '../src/diagnostics.mjs';
import { RoutedProvider } from '../src/providers/routed-provider.mjs';

test('diagnostics only emit allowlisted codes and routes', () => {
  const error = Object.assign(new Error('private request and bearer secret'), {
    code: 'private-key', validationCategory: 'attributes',
  });
  assert.deepEqual(safeException(error), { exception_type: 'Error', provider_code: undefined, validation_category: 'attributes' });
  assert.equal(diagnosticRoute('/api/v1/conversation/turn?token=private'), '/api/v1/conversation/turn');
  assert.equal(diagnosticRoute('/private/secret'), 'other');
  assert.deepEqual(safeProviderFailure('validation_attributes'), { provider_code: 'validation_rejected', validation_category: 'attributes' });
  assert.deepEqual(safeProviderFailure('secret'), {});
  let line; logRequestDiagnostic({ route: 'other', status: 502, duration_ms: 10, ...safeException(error) }, value => { line = value; });
  assert.doesNotMatch(line, /private|bearer|secret/);
});

test('fallback exposes the actual validation category without accepting rejected attributes', async () => {
  const router = new RoutedProvider([{ name: 'gateway', rpm: 5, rpd: 20,
    provider: { model: 'test', timeoutMs: 100, async extractBatch() { return [{ validationError: 'attributes' }]; } } }]);
  const result = await router.extract({ text: '12 л молока 3,2%' });
  assert.equal(result.source, 'rules-fallback');
  assert.equal(result.providerError, 'validation_attributes');
  assert.deepEqual(router.status().routes[0].last_rejections, { attributes: 1 });
});
