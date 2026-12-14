# Проверка и запуск

Нужны Node.js 24+ и Python 3.9+ для официального оценщика. npm-зависимостей нет.

```bash
node src/cli.mjs materials/examples.json submission.json
python3 materials/evaluate.py materials/example_answers.json submission.json
node --test
(cd modules/basket-optimizer && node --test)
```

Официальный `evaluate.py` дал 60/60 на 24 открытых запросах. Последний полный прогон после аудита: 119/119 Node-тестов; отдельно пакет basket optimizer — 36/36. В suite входят P043 90-яичный control, multi-item/natural-language challenges, диалоговые уточнения, rate limit/HTTP API, provider validation и 120 oracle-сверок перебора. Эталонные ответы используются тестами/evaluator, никогда — рабочим алгоритмом.

Для запуска API: `cp .env.example .env`, при необходимости заполнить серверный ключ, затем `npm run start`. Базовый provider — RulesProvider; внешний вызов включается явно через `AI_PROVIDER=openai-compatible` или устойчивый режим `AI_PROVIDER=auto`. Для настоящего model comparison запустить `node scripts/benchmark-model.mjs --limit=12`. Внешний endpoint не тестировался без ключа; mock-тест не выдаётся за inference. Не отправляйте реальные персональные/коммерческие данные внешнему API.

Дополнительные проверки охватывают units, десятичные разделители, кириллические/латинские коды, морфологию, неизвестные атрибуты, запреты/явные замены, stock, общую стоимость закупки, MOQ/доставку, независимые запросы, равную цену, 12 synthetic multi-item challenges, диалоговые контексты, пересчёт количества, rate limits и валидацию AI-ответа.

Открытые 24 запроса не гарантируют результат закрытых финальных запросов. До выдачи заданий evaluator запускался только на предоставленном открытом наборе.
