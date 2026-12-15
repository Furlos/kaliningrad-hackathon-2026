# AutoSnab backend API v1

Base URL in local development: `http://127.0.0.1:8787/api/v1`. The server binds to loopback by default. Keep provider keys on the backend; the frontend must never call the model provider directly.

For browser integration, set `CORS_ORIGIN` to the exact comma-separated frontend origins. The default allows local development origins only. For remote deployment, run behind a TLS reverse proxy and explicitly configure the backend host, network policy and frontend origin; the static Space deployment alone does not host this Node backend.

All bodies and responses are JSON. Error body: `{ "error": "invalid_request", "message": "..." }`. The server caps request bodies at 1 MiB. Catalog responses omit internal calculation fields.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Health and configured provider mode |
| `GET /catalog` | Catalog offers |
| `GET /suppliers` | Suppliers, MOQ and delivery tariffs |
| `POST /quote` | One request, selected offer or `no_match` |
| `POST /compare` | All currently eligible offers in the winning tier, cheapest first |
| `POST /basket/optimize` | Lowest landed-cost supplier basket; no partial result |
| `POST /dialog/recalculate` | Re-evaluate the original text at an edited quantity |
| `POST /conversation/turn` | Natural-language multi-item chat, clarification, quantity edits and updated basket |
| `POST /batch` | Official request-array format → official result-array format |

## Examples

### Single request

Request:

```json
{ "request_id": "front-123", "text": "12 л молока пастеризованного 3,2%" }
```

Response:

```json
{
  "request_id": "front-123", "status": "exact", "offer_id": "P012",
  "packs": 2, "quantity": 12, "unit": "l", "requested_quantity": 12, "requested_unit": "l", "fulfilled_quantity": 12, "surplus": 0, "total_rub": 1056,
  "explanation": "…", "provider": "rules"
}
```

`status` is `exact`, `analog`, or `no_match`. For `no_match`, offer and fulfillment fields are null. `/quote` and `/dialog/recalculate` also return `requested_quantity`, `requested_unit`, `fulfilled_quantity` and `surplus`; legacy `quantity` continues to equal delivered quantity. The official `/batch` JSON schema is unchanged. A model only extracts request parameters. Matching, stock, price, pack rounding and supplier selection remain deterministic.

### Compare offers

Request uses the same `{request_id,text}` shape as `/quote`. Response:

```json
{
  "request_id": "front-123", "status": "ok",
  "offers": [{
    "offer_id": "P012", "supplier_id": "S4", "name": "…",
    "status": "exact", "packs": 2, "quantity": 12, "unit": "l",
    "surplus": 0, "pack_price_rub": 528, "total_rub": 1056,
    "stock_packs": 5, "substitutions": []
  }]
}
```

Only offers at the best available semantic tier are returned. Exact offers suppress analogs, even when an analog is cheaper. Offers are filtered for sufficient stock and sorted by total line cost, then `offer_id`.

### Optimize the basket

Request:

```json
{
  "requests": [
    { "request_id": "milk", "text": "12 л молока пастеризованного 3,2%" },
    { "request_id": "eggs", "text": "Яйцо куриное С1 45 шт" }
  ]
}
```

Response (control basket):

```json
{
  "status": "optimal",
  "lines": [
    { "need_id": "milk", "offer_id": "P011", "supplier_id": "S3", "packs": 12, "quantity": 12, "unit": "l", "surplus": 0, "merchandise_rub": 1140, "status": "exact", "substitutions": [], "explanation": "Точное совпадение" },
    { "need_id": "eggs", "offer_id": "P043", "supplier_id": "S3", "packs": 1, "quantity": 90, "unit": "pcs", "surplus": 45, "merchandise_rub": 840, "status": "exact", "substitutions": [], "explanation": "Точное совпадение" }
  ],
  "suppliers": [{ "supplier_id": "S3", "merchandise_rub": 1980, "delivery_rub": 0, "total_rub": 1980 }],
  "merchandise_rub": 1980, "delivery_rub": 0, "total_rub": 1980
}
```

If no complete solution exists: `status: "no_feasible_basket"`, empty `lines` and `suppliers`, null totals, plus `uncovered_need_ids` and a reason. The optimizer first searches baskets using exact matches only; it considers explicit permitted analogs only if no exact-only basket is feasible. A given offer's aggregate stock is shared across basket lines; requests within separate API calls do not deplete stock. Search uses branch-and-bound, a one-million-node hard budget, and a lexical lower bound for equal-cost candidates. If a pathological basket exceeds that budget, the API returns HTTP 503 with `error: "optimization_limit"` and no partial basket. The request size remains capped at 24 needs.

**P043 audit:** the unchanged official catalog lists P043 as one indivisible pack of 90 eggs. A standalone 45-egg request chooses P041 (five 10-egg packs) because its item price is lower. In the control basket with milk, supplier-level MOQ/delivery makes P043 the basket optimum: one pack supplies 90 eggs (45 surplus), and the combined total is 1,980 ₽. The `quantity` field always reflects delivered units, not requested units.

### Quantity edited in a dialogue

`text` is the original complete text (including its original quantity); `quantity` and optional `unit` are the edited value. Example:

```json
{ "request_id": "front-123", "text": "1 л молоко пастеризованное 3,2%", "quantity": 2400, "unit": "ml" }
```

The response has the single-request fields plus normalized `quantity` and `provider`. The semantic attributes and explicit replacement permissions are re-extracted from the original text.

### Stateful dialogue (client-carried context)

The frontend sends the latest `message` and the complete `context` returned by the previous turn. The backend does not keep a fragile in-memory session, so conversation context survives a backend restart as long as the client keeps and resends it.

Request:

```json
{
  "message": "увеличь количество до 15 л",
  "context": {
    "items": [{ "request_id": "line-uuid", "text": "12 л молоко коровье 3,2%", "quantity": 12, "unit": "l" }],
    "pending_text": "",
    "history": [{ "role": "user", "content": "..." }, { "role": "assistant", "content": "..." }]
  }
}
```

Response has `status` (`updated`, `clarification_required`, or `no_feasible_basket`), `assistant_message`, updated `context`, and `basket` when there is enough information. Quantity edits keep the line ID, original request text, attributes and replacement permissions; added clarifications are appended to the matching line and cause a basket recalculation. Natural-language lists separated by `и`, `плюс`, comma, semicolon or newline are split when each part has its own category and quantity. Unclear targets or incomplete items produce a clarification prompt instead of inventing a product.

Example multi-item request:

```json
{ "message": "Нужно 5 л молока пастеризованного 3,2% и 1 кг риса круглозерного" }
```

The first response returns two generated `context.items`; send that context on each subsequent turn. Context is capped at 24 needs and 12 history messages.

### Catalog and suppliers

`GET /catalog` → `{ "offers": [ ...catalog fields... ] }`.

`GET /suppliers` → `{ "suppliers": [{"supplier_id":"S3","min_order_rub":1000,"delivery_rub":0,"offer_count":10}] }`. Tariffs come from the supplied basket optimizer; unknown suppliers default to zero MOQ/delivery until the competition data says otherwise.

### Official batch

Request is an array `{ "request_id": string, "text": string }[]`, exactly the shape of `materials/examples.json`. Response is the official result array compatible with `materials/submission_example.json` and `materials/evaluate.py`.

## Provider configuration

`AI_PROVIDER=rules` uses deterministic extraction. `AI_PROVIDER=openai-compatible` calls the endpoint configured by `OPENAI_BASE_URL`, `OPENAI_MODEL` and optional `OPENAI_API_KEY`. `AI_PROVIDER=auto` uses the external provider and reports `rules-fallback` on configuration/network/model/schema failure. The fallback is a real RulesProvider parse, not a fabricated model response. Provider output is bounded to 256 KiB, validated against the extraction schema and checked against text-derived quantity, attributes, exclusions and explicit substitutions. Requests are limited per client and across the process (defaults: 120 general/600 global HTTP requests and 40 per-client/global AI item units per minute); batch/basket/conversation quotas account for each extracted item. Upstream timeouts depend on the provider; Cloudflare semantic requests are bounded to 22 seconds.

OpenRouter's OpenAI-compatible API uses `OPENAI_BASE_URL=https://openrouter.ai/api/v1`; create a key in its [API Keys](https://openrouter.ai/settings/keys) page. The `.env.example` starts with `nvidia/nemotron-3.5-super-vl:free`; verify current model availability and limits before benchmarking. `openrouter/free` automatically selects an available free model but is less reproducible. The model returns only a supported category and structured fields; deterministic rules keep authority over quantity, attributes, exclusions and explicitly allowed substitutions. A model-proposed category is considered only when the rules parser found no category. Pricing, offer selection, pack rounding and stock always remain deterministic.

Groq's OpenAI-compatible endpoint is `https://api.groq.com/openai/v1`; create an account/key in the [Groq Console](https://console.groq.com/keys). Use `OPENAI_MODEL=qwen/qwen3.8-27b` and optionally `OPENAI_REASONING_EFFORT=none` to disable reasoning where supported. Structured JSON Schema and reasoning controls are model-specific; the free tier has account/model limits. Do not switch to the billed Developer tier or attach a payment method for this project ([compatibility](https://console.groq.com/docs/openai), [model limits](https://console.groq.com/docs/rate-limits), [structured outputs](https://console.groq.com/docs/structured-outputs), [billing tiers](https://console.groq.com/docs/billing-faqs)).

FreeLLMAPI is a separate self-hosted OpenAI-compatible gateway, not a managed free API key issuer. Its dashboard takes upstream provider keys and creates a local unified key. Use it for local experiments only at `http://127.0.0.1:3001/v1`; never expose that dashboard/gateway publicly or expect a deployed backend to reach a loopback gateway on a developer PC. Its project describes the gateway as local-first/single-user and recommends replacing free pools before shipping ([project](https://github.com/Pendia/FreeLLMAPI), [install](https://github.com/Pendia/FreeLLMAPI/blob/main/docs/en/install/01-install.md)).

To compare rules and real inference on 12 independent Russian-language cases, first run `node scripts/benchmark-semantic.mjs --provider=rules --limit=12 --repeats=2`. Then configure one external provider/model and run `node scripts/benchmark-semantic.mjs --provider=openai-compatible --limit=12 --repeats=1`; repeat for the next model. Compare exact semantic accuracy, coverage, stability and latency. This script uses hand-labeled `test/fixtures/semantic-benchmark.json`, not official examples or answer keys; external mode calls the configured provider directly and never fabricates output. Repeats consume free quota. The separate `node scripts/benchmark-model.mjs --limit=12` evaluates official open examples. External runs require a real key and internet access; output is written to ignored `benchmark-results/`.

## Run

```bash
cp .env.example .env
# Fill OPENAI_API_KEY only if using an external provider; keep .env out of Git.
node src/server.mjs
```

The core has zero npm dependencies. On Windows PowerShell, copy the example to `.env`, set environment variables in the current shell, then run `node src/server.mjs`. Generate and score the official submission with `node src/cli.mjs materials/examples.json submission.json` and `py -3 materials/evaluate.py materials/example_answers.json submission.json`.

## Persistent accounts and bulk import (current release)

Same-origin account routes: `GET /account/session`, `POST /account/register`, `/account/login`, `/account/logout`, `/account/save`. Session is HttpOnly cookie. Save accepts `{ownerId,revision,workspace}` and returns new revision; stale revisions return 409. See [ACCOUNTS.md](ACCOUNTS.md). `GET /health` reports storage=postgres/sqlite/disabled and router diagnostics. `/batch/bulk` accepts 1–500 independent requests, uses RulesProvider and returns `{answers,errors,provider}`. `/batch/semantic` accepts 1–4 requests with per-row provenance. Cloudflare native semantic route uses a 22s maximum per-call timeout, separate from other providers. The account API is same-origin only.

### Режим расчёта диалога

`POST /api/v1/conversation/turn` принимает необязательное `mode`: `auto` (по умолчанию), `single` или `basket`. Для одной позиции в `auto`/`single` применяются обязательные правила кейса без доставки и минимального заказа; ответ содержит `calculation_mode: single` и `single_quote` в формате `/quote`. Несколько позиций и явно выбранный `basket` используют тарифы поставщиков. Поле `basket` в одиночном режиме является совместимым представлением результата без доставки, а не полным заказом поставщику.
