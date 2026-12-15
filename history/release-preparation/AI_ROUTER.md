# АвтоСнаб AI — маршрутизатор LLM

Маршрутизатор интегрирован в main. В публичной версии настроен Cloudflare Workers AI; RulesProvider обеспечивает независимый режим без ключей. Настроенный маршрут не равнозначен подтверждённому успешному инференсу.

## Подключение без OpenRouter

Работаем только с собственными ключами официальных API и подтверждёнными бесплатными аккаунтами. Никаких обходов авторизации, чужих ключей и автоматического перехода на платный тариф. FreeLLMAPI (https://github.com/valorisa/FreeLLMAPI) и freelm (https://github.com/shihabshahrier/freelm) использованы как архитектурные ориентиры, без копирования их кода или добавления зависимостей.

| Провайдер | Получить доступ | Настройки |
| --- | --- | --- |
| Groq | https://console.groq.com/keys | GROQ_API_KEY; кандидат GROQ_MODEL=qwen/qwen3.8-27b |
| Google AI Studio | https://aistudio.google.com/apikey | GEMINI_API_KEY; кандидат GEMINI_MODEL=gemini-3.5-flash-lite |
| Cloudflare Workers AI (опционально) | https://dash.cloudflare.com/ | CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, CLOUDFLARE_MODEL — только доступная на Free модель |
| Собственный шлюз (опционально) | локальный или защищённый HTTPS freelm / FreeLLMAPI | AI_GATEWAY_BASE_URL, AI_GATEWAY_API_KEY, AI_GATEWAY_MODEL |

Проверить бесплатный тариф и лимиты своего аккаунта до запуска. Документация: https://console.groq.com/docs/rate-limits ; https://console.groq.com/docs/structured-outputs ; https://ai.google.dev/gemini-api/docs/pricing ; https://ai.google.dev/gemini-api/docs/openai ; https://developers.cloudflare.com/workers-ai/platform/pricing/ ; https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/ .

На сервере установить AI_PROVIDER=router и хотя бы один ключ. Скопировать остальные переменные из .env.example по необходимости. AI_ROUTER_ORDER определяет последовательность. Без ключей режим router честно использует RulesProvider. Для быстрого отката установить AI_PROVIDER=rules.

## Архитектура

- Один пакет до 8 разных текстов и 6000 символов, максимум два внешних вызова на пакет. Избыточные позиции обрабатываются правилами. Для OpenAI-совместимых маршрутов тайм-аут по умолчанию 6 секунд (максимум 7); Cloudflare — отдельный настраиваемый тайм-аут до 22 секунд.
- Локальные квоты по минуте и UTC-дню, cooldown при 429/401/403/сетевой ошибке; ограничение двух одновременно исполняемых групп.
- Кэш проверенных извлечений на 5 минут, максимум 256 записей в памяти, дедупликация одинаковых одновременных пакетов. Кэш не содержит цены и не подменяет новый расчёт.
- Модель не видит каталог, цены, эталонные ответы и ключи других провайдеров. Количество, единица, отрицания и разрешения замены проверяются локально. Неизвестная категория, предложенная моделью, требует явного подтверждения в диалоге и не превращается автоматически в товар.
- В интерфейсе фактический источник ответа: LLM + провайдер/модель, кэш LLM или резервные правила. /health показывает только конфигурацию, а не утверждает успешный инференс.
- API-ключи остаются только на backend. Квоты и кэш сбрасываются при перезапуске; локальные счётчики не гарантируют отсутствие биллинга на платном аккаунте. Не подключать платный тариф. Не отправлять реальные коммерческие или персональные данные в бесплатные модели без проверки политики обработки данных.

## Проверка

npm test
node src/cli.mjs materials/examples.json /tmp/submission.json
python3 materials/evaluate.py materials/example_answers.json /tmp/submission.json
cd frontend && npm ci && npm run build && npm test && npm run test:e2e

CI на main запускает правила и регрессии. Тесты router имитируют HTTP-ответы и проверяют переключение, ограничения, кэш и математический результат; они не являются доказательством реального инференса.

До живой проверки получить ключи и сравнить модели по 12 независимым размеченным запросам:

    node scripts/benchmark-router.mjs --provider=rules
    node scripts/benchmark-router.mjs --provider=groq --limit=12 --batch-size=4 --repeats=1 --confirm-free
    node scripts/benchmark-router.mjs --provider=gemini --limit=12 --batch-size=4 --repeats=1 --confirm-free

Скрипт сравнивает каждый выбранный реальный API с RulesProvider, без кэша и fallback; соблюдает локальные квоты, записывает точность, покрытие, задержки пакетов и стабильность. Для проверки одиночных вызовов использовать --batch-size=1. Для повторяемости --repeats=2, только если подтверждены квоты. Отчёт extraction-level: он оценивает кандидата категории до обязательного подтверждения в диалоге, а не итоговый выбор товара. Отдельно проверять весь UI. Не считать кэш, fallback или mock реальным ответом модели.

Никаких ключей в Git, Vite, чате или логах. Реальные вызовы проверяются отдельно по фактическому provenance и результатам, без раскрытия ключей. Не считать настроенный маршрут доказательством качества модели.
