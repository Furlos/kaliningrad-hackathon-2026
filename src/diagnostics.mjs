const routes = new Set(['/api/v1/conversation/turn','/api/v1/quote','/api/v1/compare',
  '/api/v1/basket/optimize','/api/v1/dialog/recalculate','/api/v1/batch',
  '/api/v1/batch/bulk','/api/v1/batch/semantic']);
const exceptionTypes = new Set(['Error','TypeError','RangeError','SyntaxError','TimeoutError','AbortError','OptimizationLimitError']);
const codes = new Set(['OPTIMIZATION_LIMIT','REPLAY_TIMEOUT','ECONNRESET','ECONNREFUSED','ETIMEDOUT',
  'ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','REPLAY_CALCULATION_FAILED']);
export function diagnosticRoute(url) {
  const path = String(url ?? '').split('?')[0];
  return routes.has(path) ? path : 'other';
}
export function safeException(error) {
  if (!error) return {};
  const exception_type = exceptionTypes.has(error.name) ? error.name : 'Error';
  const rawCode = error.code ?? error.cause?.code;
  const provider_code = codes.has(rawCode) ? rawCode
    : Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? 'http_' + error.status : undefined;
  const validation_category = typeof error.validationCategory === 'string'
    && ['schema','evidence','quantity_or_unit','category','polarity_or_permission','attributes','packaging'].includes(error.validationCategory)
    ? error.validationCategory : undefined;
  return { exception_type, provider_code, validation_category };
}
export function safeProviderFailure(reason) {
  const validation = /^validation_(schema|evidence|quantity_or_unit|category|polarity_or_permission|attributes|packaging)$/.exec(reason ?? '');
  if (validation) return { provider_code: 'validation_rejected', validation_category: validation[1] };
  const allowed = /^(http_[45][0-9]{2}(_cf_[0-9]+)?|timeout|transport|invalid_envelope|missing_content|invalid_json|invalid_batch|output_limit|invalid_response_or_network|ENOTFOUND|ECONNRESET|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|CERT_HAS_EXPIRED|UNABLE_TO_VERIFY_LEAF_SIGNATURE|ENETUNREACH|inventory_unavailable|route_budget_or_cooldown|no_configured_provider|external_unavailable_or_budget)$/;
  return typeof reason === 'string' && allowed.test(reason) ? { provider_code: reason } : {};
}
export function logRequestDiagnostic(record, write = console.info) {
  write(JSON.stringify({ event: 'api_request', ...record }));
}
