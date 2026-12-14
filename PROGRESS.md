# Состояние проекта

Реализовано математическое и семантическое ядро, единый HTTP API и адаптер basket optimizer на ES modules, без сторонних npm-зависимостей. Официальные шесть файлов находятся в `materials/` и не изменялись. Архив optimizer подключён как отдельный модуль; его README, demo и код изучены, локальная интегрированная копия использует fixed-point арифметику.

- Официальный набор после интеграции: **24/24 запросов, 60/60** по неизменённому `materials/evaluate.py`; top-1 и calculation rate равны 1.0, нарушений нет.
- Автотесты после финального аудита: **119/119** зелёных, включая core, basket, HTTP API, conversation и provider tests. Архивная suite отдельно: **36/36**, включая 120 детерминированных oracle-сравнений.
- Расхождение в API docs найдено и исправлено: официальный `P043` фасуется по 90 яиц, поэтому 45 шт. спроса даёт 90 шт. поставки и 45 излишка. Официальный каталог не менялся; реальный API и тест подтверждают 90.
- Добавлен `/conversation/turn`: natural-language list parsing, clarification prompts, quantity update with preserved attributes and basket re-optimization. Context is client-carried and survives API process restarts.
- Добавлены per-client quotas (120 general / 40 AI item-units per minute по умолчанию), body limit 1 MiB, max batch/basket 24, upstream timeout 20 sec, response cap 256 KiB и exact-origin CORS.
- Добавлен live-provider benchmark script; сейчас inference не запускался из-за отсутствующих `OPENAI_API_KEY`/`GROQ_API_KEY` и ограниченного исходящего доступа.
- Проведён повторный аудит 12 синтетических сложных фраз, мульти-потребности в одном сообщении и диалога с уточнением/изменением количества; regressions не обнаружены.
- Внешние провайдеры проверены по документации, а OpenAI-compatible адаптер — тестами с HTTP mock и timeout; реальный инференс не выполнялся и не имитировался.
- Basket control: точные позиции P011 + P043, S3, сумма **1 980 ₽**, доставка учтена один раз.
- Добавлены API маршруты `/health`, `/quote`, `/compare`, `/basket/optimize`, `/dialog/recalculate`, `/conversation/turn`, `/catalog`, `/suppliers`, `/batch`; контракт в `API.md`.
- Правило корзины: сначала ищется полное решение с точными товарами; разрешённые аналоги рассматриваются, только если exact-only корзина невозможна.
- Проверка официального Python-скрипта выполнена Python **3.12.16**.
- Рабочий режим по умолчанию: RulesProvider. Добавлен `OpenAICompatibleProvider` и режим `auto`; OpenRouter free-compatible preset документирован, настоящий внешний вызов не проверен, ключ не задан.
- Установка Ollama и загрузка qwen3:0.6b приостановлены по предыдущей инструкции пользователя.
- Среда этой задачи — Linux-контейнер Debian 13, x86_64, 9 доступных логических CPU, 9.7 GiB RAM (9.2 GiB доступно), GPU/VRAM не видны. `nvidia-smi` и Ollama отсутствуют. Пользовательский Windows-компьютер этими значениями не характеризуется.
- UI не разрабатывался. Space описывает статический сайт/SPA, а backend может потребовать отдельного размещения/туннеля; подробности в `SPACE.md`.

Локальная папка текущей среды — `/workspace/scratch/cf3870bc1573`; это отдельная рабочая среда, не Windows-путь и не checkout GitHub-репозитория. `.git` отсутствует, поэтому изменения не отправлены в GitHub. Backend stable checkpoint до этого аудита сохранён неизменённым как `checkpoints/backend-stable-60-60-20261214.tar.gz`; исходная математическая точка также сохранена как `checkpoints/autosnab-core-60-60-20261214.tar.gz`. Хеш стабильной контрольной точки: `32231608edab549ddb710eb6240175c35e6e98079630726df437c2f76f044e0b`.
