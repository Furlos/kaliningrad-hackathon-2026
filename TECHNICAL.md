# АвтоСнаб AI — техническая документация

[Продукт и демо](README.md) · [API](API.md) · [Архитектура](ARCHITECTURE.md)

Приложение состоит из React/Vite frontend и Node.js backend. Backend использует официальный каталог и детерминированные правила по умолчанию; подключение внешней OpenAI-compatible модели настраивается только на сервере. Эталонные ответы используются оценщиком и тестами, но не рабочим алгоритмом.

## Запуск локально

Требуются Node.js 24+ и Python 3.9+ (только для официального оценщика). Backend не имеет npm-зависимостей; frontend зависимости устанавливаются из lock-файла.

Terminal 1 — backend:

```bash
cp .env.example .env
npm start
```

Windows PowerShell:

```powershell
Copy-Item .env.example .env
npm start
```

Terminal 2 — frontend:

```bash
cd frontend
npm ci
npm run dev
```

Откройте URL Vite из терминала (обычно `http://localhost:5173`). Для HTTP-запросов backend разрешите точный frontend origin через `CORS_ORIGIN` в `.env`, например `http://localhost:5173,http://127.0.0.1:5173`. Frontend по умолчанию вызывает `http://127.0.0.1:8787/api/v1`; если backend работает на другом адресе, задайте `VITE_API_BASE_URL` до `npm run dev` или измените адрес в настройках приложения.

## Проверки

```bash
npm test
node src/cli.mjs materials/examples.json /tmp/submission.json
python3 materials/evaluate.py materials/example_answers.json /tmp/submission.json
cd frontend
npm ci
npm run build
npm test
```

`frontend/npm test` включает интеграционные проверки, поднимающие backend в процессе теста и вызывающие его через настоящий HTTP адаптер. GitHub Actions повторяет backend/optimizer тесты, production build frontend, TypeScript, frontend tests и требует официальный результат 60/60.

## Функции и ограничения

Рабочий backend поддерживает одиночные запросы и пересчёт, контекстный диалог, несколько позиций, сравнение предложений, каталог/поставщиков, полный расчёт корзины с остатками, MOQ и доставкой, а также официальный batch. Frontend добавляет импорт таблиц/CSV/XLSX/JSON и вставленного текста, CSV и JSON экспорт, локальные историю и аналитику, отмену запросов и responsive layout.

Внешняя нейросеть необязательна: `AI_PROVIDER=rules` использует локальные правила без ключа. `openai-compatible` вызывает настроенный серверный endpoint; `auto` сообщает о реальном переходе на RulesProvider при сбое. Нет автоматического перехода frontend на mock. Mock остаётся только явно выбранным demo-режимом; в нём используются заранее подготовленные ответы. Гостевой доступ без регистрации; аккаунтов на сервере нет. История хранится в localStorage текущего браузера.

## Браузерные проверки

```bash
cd frontend
npm ci
npx playwright install chromium
npm run build
npx playwright test
```

См. [workflow runs](https://github.com/Furlos/kaliningrad-hackathon-2026/actions). При изменении API используйте соответствующий URL на этапе production-сборки. В E2E проверяется реальный HTTP backend; мобильный сценарий и импорт/export включены. Прохождение всех браузерных тестов требуется подтвердить отдельно.

## Production deployment

Соберите frontend с HTTPS API URL:

```bash
cd frontend
VITE_API_MODE=http VITE_API_BASE_URL=https://api.example.org/api/v1 npm run build
```

Разместите содержимое `frontend/dist/` как статический сайт в Space. Настройте backend отдельно как Node.js web service с `HOST=0.0.0.0`, `PORT` от платформы и `CORS_ORIGIN` равным точному HTTPS-origin сайта. Backend должен быть доступен только по HTTPS через хостинг или TLS reverse proxy. Для бесплатного пробного backend см. [DEPLOYMENT.md](DEPLOYMENT.md); шаги публикации frontend в Space — в [SPACE.md](SPACE.md). В браузерную сборку нельзя помещать `OPENAI_API_KEY` или другие секреты.

## Структура

- `frontend/` — интерфейс, HTTP/mock adapters и frontend tests.
- `src/` — API server, conversation, parsing, providers и procurement service.
- `modules/basket-optimizer/` — минимизация полной корзины с проверкой остатков, MOQ и доставки.
- `materials/` — официальный неизменённый каталог, запросы и эталонный оценщик.
- `test/` — backend regression and API tests.
