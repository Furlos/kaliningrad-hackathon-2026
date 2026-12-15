# Проверки

```bash
npm install
npm test
node src/cli.mjs materials/examples.json submission.json
python3 materials/evaluate.py materials/example_answers.json submission.json
node scripts/benchmark-blind-100.mjs
npm run build
npm test --prefix frontend
cd frontend
npx playwright install chromium
npx playwright test
```

Для теста реального PostgreSQL задайте TEST_DATABASE_URL (в CI используется отдельный контейнер). Не направляйте тесты на пользовательскую production-базу.

## Результаты принятой сборки beb2fc3

- 149/149 backend, 23/23 frontend; [CI](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49402581832).
- 60/60 по неизменённому evaluate.py на 24 открытых примерах; также 60/60 в режиме router без ключей.
- 100/100 на известном семантическом регрессионном наборе после исправлений.
- 19 браузерных тестов пройдено, 1 намеренно пропущен (дублирующий мобильный сценарий в desktop); [E2E](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49402581802).
- Публичные API-проверки PostgreSQL, secure cookie, регистрация, вход, выход, изоляция, CSRF, ревизии, каталог и расчёт прошли; браузерные проверки 3/4, desktop не дождался ответа за 10 секунд, мобильный сценарий и оба фильтра прошли. [Публичный QA](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49404715209). Реальный перезапуск облачного сервера отдельно не проверялся; restart PostgreSQL проверен в CI.
- Пользователь вручную принял рабочую версию после контрольных запросов.

## Нагрузка и ИИ

На предшествующей сборке 9b41eb4 публичный RulesProvider обработал 12 000 заявок за 17,12 с без внешнего инференса ([лог](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49382052775)). Отдельный пользовательский файл из 12 000 строк дал 100% совпадений по семи полям с эталоном. Это синтетические семейства запросов, не 12 000 независимых сложных фраз.

Предыдущие новые запросы 12/12 (3 принятых ответа LLM, 9 fallback), затем 4/5 и 1/5 на особо сложных формулировках. Не выдаём fallback за модельный ответ. Незнакомые исправления внутри фразы, сложение количеств и редкие условные конструкции остаются ограничением. Закрытые запросы организаторов неизвестны.

Для независимой проверки модели см. AI_USAGE.md. Эталонные ответы не используются рабочим алгоритмом.

## Зимний дизайн 9f49f19

[Проверки ядра](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49411384725) прошли. [E2E](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49411384715): 23 passed, 1 skipped. [Публичный визуальный QA](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49411504853): GLOBE, SCENE, STICKY_OK, WORKSPACE_OK на desktop/mobile. В main восстановлено исходное обязательное PostgreSQL для хостинга; повторная проверка main выполняется отдельным CI.

## Кандидат для жюри (scroll-cinematic)

`npm run judge:check` запускает новый конкурсный CLI, формирует submission.json и проверяет его неизменённым materials/evaluate.py. CI требует 60/60 на открытом наборе именно через этот entrypoint. `test/judge.test.mjs` проверяет независимые запросы, no_match, контракт и отсутствие зависимости от настроек внешней модели. Результат нового коммита смотрите в GitHub Actions; исторические цифры выше не означают прохождение скрытого набора.
