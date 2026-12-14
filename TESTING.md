# Проверка и запуск

## Финальная ветка backend-final

- `npm test`: **127/127** backend-тестов, включая расширенную suite optimizer **38/38**; 120 сравнений с исчерпывающим oracle остаются зелёными.
- `npm run build --prefix frontend`: успешно; `npm test --prefix frontend`: **20/20**. Frontend в этой ветке не редактировался.
- `node src/cli.mjs materials/examples.json /tmp/submission.json` + неизменённый `python3 materials/evaluate.py ...`: **60/60**.
- Независимый semantic baseline: `node scripts/benchmark-semantic.mjs --provider=rules --limit=12 --repeats=2`; измерено 10/12 exact, 24/24 успешных извлечений, 12/12 стабильных фраз, среднее 1 мс, p95 3 мс в контейнере.
- Live LLM benchmark не выполнен: API-ключ отсутствует. HTTP mocks, категория-восстановление и simulated upstream outage проверяют кодовые пути, но не считаются модельным вызовом.
- Stress: 24 needs × 8 равноденежных предложений — менее 20 мс в локальных прогонах; отдельный тест подтверждает жёсткий search-node limit и ошибку без частичного результата.
- Интеграционный Playwright E2E: **2/12** на актуальной integration. Остальные проверки блокируются UI селекторами/ожидаемыми строками (излишек отображается как `0.25 kg`, mobile-контролы скрыты, текст no-feasible-basket отличается от ожидания теста); исходники frontend в backend-final не редактировались. Диалог изменения количества теперь отдельно покрыт backend unit test.

Нужны Node.js 24+ и Python 3.9+ для официального оценщика. npm-зависимостей нет.

```bash
node src/cli.mjs materials/examples.json submission.json
python3 materials/evaluate.py materials/example_answers.json submission.json
node --test
(cd modules/basket-optimizer && node --test)
```

Официальный `evaluate.py` дал 60/60 на 24 открытых запросах. Текущий полный прогон: 127/127 backend Node-тестов, включая 38/38 optimizer tests. В suite входят P043 90-яичный control, multi-item/natural-language challenges, диалоговые уточнения, rate limit/HTTP API, provider validation и 120 oracle-сверок перебора. Эталонные ответы используются тестами/evaluator, никогда — рабочим алгоритмом.

Для запуска API: `cp .env.example .env`, при необходимости заполнить серверный ключ, затем `npm run start`. Базовый provider — RulesProvider; внешний вызов включается через `AI_PROVIDER=auto` или `openai-compatible`. Для локального baseline `node scripts/benchmark-semantic.mjs --provider=rules --limit=12 --repeats=2`; после добавления реального ключа сравнить модель командой из `AI_USAGE.md`. Live endpoint не тестировался без ключа; mocks не выдаются за inference.

Дополнительные проверки охватывают units, десятичные разделители, кириллические/латинские коды, морфологию, неизвестные атрибуты, запреты/явные замены, stock, общую стоимость закупки, MOQ/доставку, независимые запросы, равную цену, 12 synthetic multi-item challenges, диалоговые контексты, пересчёт количества, rate limits и валидацию AI-ответа.

Открытые 24 запроса не гарантируют результат закрытых финальных запросов. До выдачи заданий evaluator запускался только на предоставленном открытом наборе.
