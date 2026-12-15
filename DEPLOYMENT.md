# Развёртывание

## Локально

Node.js 24+. Из корня: npm install, npm run build, npm start. URL http://127.0.0.1:8787. Для постоянных локальных данных сохраняйте data/accounts.sqlite. Этот каталог игнорируется Git.

## Render: один Node.js Web Service + PostgreSQL

Действующее демо: https://autosnab-ai-account-pdn3.onrender.com/

- Основная ветка репозитория: `main`. Действующий резервный сервер Render пока отслеживает `accounts-preview` (сборка `cff85a4`). Перед удалением этой ветки необходимо переключить Branch в панели Render на `main` и проверить повторное развёртывание. `/` — лендинг, `/app` — рабочая область. В production сохраняется требование PostgreSQL. Тестовые сервисы с SQLite не использовать вместо постоянного хранилища.
- Runtime Node 24, build: npm install --omit=dev && npm run build, start: npm start.
- Health check: /api/v1/health. HOST=0.0.0.0; PORT выдаётся платформой.
- DATABASE_URL — внутренняя строка подключения PostgreSQL; REQUIRE_DATABASE=1; COOKIE_SECURE=1.
- DEMO_ACCOUNT=1 для публичного демонстрационного доступа.
- AI_PROVIDER=router, AI_ROUTER_ORDER=cloudflare, CLOUDFLARE_MODEL=@cf/meta/llama-3.3-70b-instruct-fp8-fast.
- CLOUDFLARE_ACCOUNT_ID и CLOUDFLARE_API_TOKEN задаются только в Environment, не в репозитории и не в VITE_*.
- CLOUDFLARE_RPM=3, CLOUDFLARE_RPD=30, CLOUDFLARE_TIMEOUT_MS=22000 (локальные ограничения проекта).
- При отсутствии ключа используйте AI_PROVIDER=rules.

Существующий render.accounts.yaml — описание уже созданного тестового плана; не запускайте повторно без необходимости. Его ссылки на переменные старого Cloudflare-сервиса использовались для первого развёртывания; при создании нового независимого сервиса задайте секреты напрямую через панель хостинга. Не удаляйте текущую базу. Внешний доступ к PostgreSQL закрыт.

Проверяйте GET /api/v1/health: storage=postgres и provider/router. Бесплатная база действующего демо истекает 13 января 2027 г.; перед этой датой потребуется экспорт/миграция. Бесплатный сервер может засыпать и медленно стартовать. Это демонстрационная инфраструктура, не SLA.

## Space

Для полноценной регистрации интерфейс и account API должны находиться на одном origin. См. [SPACE.md](SPACE.md). Статическая сборка сама по себе не запускает сервер и не сохраняет рабочую область. Не размещайте секреты в публичных исходниках.
