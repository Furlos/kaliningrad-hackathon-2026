# АвтоСнаб — ядро закупщика

Прототип понимает заявку на русском языке, сопоставляет её с каталогом и рассчитывает поставку целыми упаковками. Стек приложения пока не выбран; интерфейс не входит в этот этап.

Есть backend API для поиска предложения, общей корзины, сравнения, пересчёта количества, каталога и официального batch. Контракт запросов и ответов находится в [API.md](API.md).

## Быстрый запуск

Требуются Node.js 24+ и Python 3.9+ только для официального оценщика. У приложения нет npm-зависимостей.

```bash
node src/cli.mjs materials/examples.json submission.json
python3 materials/evaluate.py materials/example_answers.json submission.json
node --test
cp .env.example .env
node src/server.mjs
```

Windows PowerShell:

```powershell
node src/cli.mjs materials/examples.json submission.json
node --test
py -3 materials/evaluate.py materials/example_answers.json submission.json
node src/server.mjs
```

CLI принимает массив `{ "request_id", "text" }`, путь результата и опциональные `--catalog path` и `--provider rules|openai-compatible|auto`. По умолчанию работает локальный RulesProvider. `.env.example` показывает настройки OpenRouter free-compatible provider; ключ задаётся только локально. Эталонные ответы используются тестом и официальным оценщиком, не рабочим алгоритмом.

## Структура

- `materials/` — неизменённые официальные материалы.
- `src/` — загрузка каталога, нормализация, провайдеры, совместимость, расчёт, единый backend API и CLI.
- `modules/basket-optimizer/` — интегрированный оптимизатор общей корзины.
- `test/` — открытый набор и независимые регрессионные тесты.
- `SPACE.md`, `AI_USAGE.md`, `ARCHITECTURE.md`, `TESTING.md` — ограничения публикации, роль ИИ и проверка.
- `DEPLOYMENT.md` — бесплатное размещение backend и эксплуатационные ограничения.

Установка Ollama приостановлена. RulesProvider работает без сети; OpenAI-compatible provider включается настройкой backend и не передаёт ключи браузеру.
