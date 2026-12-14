# Использование ИИ

## Runtime провайдеры

По умолчанию работает детерминированный RulesProvider. OpenAICompatibleProvider опционально передаёт только текст одной заявки удалённой модели и требует структурированный JSON. AutoProvider использует настоящий RulesProvider, если ключ, сеть, модель или формат ответа недоступны; метаданные результата содержат `rules-fallback` и причину сбоя. При совпадении с детерминированной категорией она имеет приоритет; если правила не распознали категорию, модель может предложить одну из поддерживаемых категорий. Атрибуты, отрицания и разрешения замены повторно извлекаются локальными правилами из исходного текста; противоречивый или неподтверждённый ответ модели отклоняется.

Модель извлекает только категорию, количество/единицу, свойства, запреты и явные разрешённые замены. Она не видит каталог/эталонные ответы при вызове, не выбирает `offer_id`, не вычисляет упаковки, остатки, цену или итоговую корзину. Эти решения принимает детерминированный код.

## Free providers and model comparison

| Route | How to get credentials | Candidate model | Notes |
| --- | --- | --- | --- |
| OpenRouter | Create account → API Keys → Create key; do not buy credits | `nvidia/nemotron-3.5-super-vl:free`; optionally `openrouter/free` | Free variants currently have limits of 20 RPM / 50 RPD; router selection is less reproducible. |
| Groq | Create account → Groq Console → API Keys; remain on Free tier | `qwen/qwen3.8-27b` | JSON Schema and `reasoning_effort=none` are documented for this model; exact quota is account/model-specific. Don't upgrade to billed Developer tier or attach payment. |
| FreeLLMAPI | Self-host its gateway, add upstream provider keys in its dashboard, copy the local unified key | `auto` or model shown by its `/v1/models` | This is not a managed free-key API. Local experiment only; never expose its dashboard/key gateway publicly. Model pool/quotas are dynamic. |

### Setup and comparison

1. OpenRouter: create an account, open [API Keys](https://openrouter.ai/settings/keys), create a key, and leave the account unfunded. The tested route supports the OpenAI-compatible endpoint. Use the fixed candidate `nvidia/nemotron-3.5-super-vl:free` for reproducibility or `openrouter/free` to let the router choose dynamically.
2. Groq: create an account, open [Groq Console API Keys](https://console.groq.com/keys), and create a key while remaining on the Free tier. Do not provide a payment method or upgrade to Developer tier. Start with `qwen/qwen3.8-27b`, `OPENAI_REASONING_EFFORT=none`.
3. In the ignored local `.env`, set `AI_PROVIDER=auto` (or `openai-compatible`), `OPENAI_BASE_URL`, `OPENAI_MODEL` and the provider key. Set one provider/model at a time. Never paste the key into ChatGPT, source code, frontend settings, or a terminal transcript saved to Git.
4. Establish the local baseline with `node scripts/benchmark-semantic.mjs --provider=rules --limit=12 --repeats=2`. Then run external providers with `node scripts/benchmark-semantic.mjs --provider=openai-compatible --limit=12 --repeats=1`; compare exact accuracy, coverage, stability and mean/p95 latency. Repeat with a second model, within free quotas. Then run `node scripts/benchmark-model.mjs --limit=12` for the official open examples. External mode calls the real endpoint. A missing key, rejected schema, 429 or timeout is reported as an error; no synthetic inference is inserted.

Provider URLs, onboarding links, current limits, and deployment cautions are documented in `API.md` and `DEPLOYMENT.md`. Don't put any key in Git, frontend config, screenshots or chat logs. `.env` is ignored.

## Ollama

Установку и инференс Ollama приостановил пользователь. В контейнере Ollama не установлена, модель `qwen3:0.6b` не скачивалась и не запускалась. Не продолжать установку без нового указания. Ранее существующий Ollama adapter не используется в выборе runtime-провайдера; в дальнейшем его можно удалить отдельным чистым проходом.

## Методика датасета и сравнения

1. Создавать синтетические независимые формулировки и размечать category, количество/единицу, обязательные свойства, запреты и конкретно разрешённые замены. Не хранить реальные заказы, персональные данные и секреты.
2. Разбивать train/dev/test по задаче и языковому шаблону; простые перефразировки одной заявки не должны попасть в разные части.
3. Сравнить RulesProvider и кандидатов по exact-match полей, precision разрешённых замен (ложное разрешение — критический дефект), валидности JSON, итоговому score и latency. Открытые 24 держать отдельным baseline.
4. Сохранять endpoint, модель, prompt, schema, параметры, корпус и метрики. Обучение весов не запускать без измеримого улучшения.

To compare real inference on 12 open requests, set `OPENAI_BASE_URL`, `OPENAI_MODEL` and `OPENAI_API_KEY`, then run `node scripts/benchmark-model.mjs --limit=12`. Repeat for each model and compare coverage, extraction failures, latency and score on successful calls. The script calls the real endpoint and stores output under ignored `benchmark-results/`; the benchmark has not been run because this environment has no provider keys and cannot reach external provider hosts. OpenRouter free variants currently allow 50 requests/day, so 12 examples/model leaves room for retries. Check Groq's current account limits before starting.

The OpenAI-compatible provider is verified using HTTP mocks, schema validation, category-recovery and malformed-output paths; these are not represented as live inference results. No API key is configured in the current environment and no real endpoint has been called. To enable the documented OpenRouter route, obtain an OpenRouter API key at https://openrouter.ai/settings/keys, add it only to the backend `.env` as `OPENAI_API_KEY`, set `AI_PROVIDER=auto`, and run the live benchmark. Do not commit the key. Baseline RulesProvider remains the verified fallback and scores 60/60.
