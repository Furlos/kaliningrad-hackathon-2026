# АвтоСнаб AI — журнал разработки
Дата фиксации: 15 декабря 2026. Ветка showcase-cinematic от scroll-cinematic (99d2601), без изменения main.

## Хронология
Порядок этапов восстановлен по истории коммитов; точные часы не подтверждены.

| Этап | Результат | Коммит |
|---|---|---|
| 1. Семантика | Извлечение требований, LLM с проверкой доказательств, RulesProvider | [cfc0a25](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/cfc0a25c888da8dca4f3bb54bdb170f5c054ac4a) |
| 2. Сложные случаи | Контекст, списки, отрицания, упаковки и неоднозначности | [fe52ed6](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/fe52ed6e4c4bbc4978cafbaf156c01c48fa131c6), [f92cfb0](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/f92cfb0078390b18581cc274b90a7bf12309b83a) |
| 3. Рабочие области | Гостевой режим, аккаунты, сессии, история в БД | [4f09a53](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/4f09a53f9b3528ba4952a7a229385b6ff10d4f5b) |
| 4. QA | PostgreSQL CI, браузерные сценарии, изоляция квот | [bada054](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/bada054cccef3b948f4c23b5893cc0e7ce732f8c), [beb2fc3](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/beb2fc30171db38b974b2dfd69b7cce14106f7d4) |
| 5. Консолидация | Принятый функционал и документация запуска | [e486b9b](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/e486b9b5cc2f6442b3fa84de29f9125af36ec713) |
| 6. Визуал | Three.js продукты, упаковки, свет, закреплённая навигация, снежный шар | [983184c](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/983184c8ee3c7568ed49b8f80dfc2d51a81d6590), [9f49f19](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/9f49f1985e0e5aa2f71e93ab032c9a8e8e4e9132) |
| 7. Main | Зимний дизайн с обязательной PostgreSQL на хостинге | [9760558](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/9760558ee06b6f7b0307ae230fcdc7a72966a07a) |
| 8. Scroll story | 6 сцен, обратимая прокрутка, ручные переключатели, reduced motion, fallback | [99d2601](https://github.com/Furlos/kaliningrad-hackathon-2026/commit/99d26018aeb566603c4233c4cc5cc6774467ac8b) |

## Доказательства
На 99d2601 проверены статусы GitHub Actions: [CI — success](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49420931390), [E2E — success](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49420931286).
README фиксирует 60/60 на 24 открытых запросах, 149/149 backend, 23/23 frontend, 23 локальных E2E + 1 intentional skip, 100/100 на известной регрессии, 12 000/12 000 на RulesProvider; публичные E2E аккаунтов 3/4 (тайм-аут). Это исторические метрики, не новый прогон, не независимая оценка LLM и не оценка жюри.

## Демонстрация
Пример из README: 12 л молока 3,2%, 45 яиц С1. P011 12×1 л — 1140 ₽; P043 1×90 — 840 ₽; корзина S3 — 1980 ₽, доставка 0 ₽, излишек 45 яиц. После уточнения до 90 яиц стоимость та же, излишка нет. Не выдавать иллюстрацию за запись приложения.

## Что ещё не готово
- Настоящие рендеры Blender: требуется получить оригинальные файлы и проверить композицию, вес и мобильный кадр. Пока Three.js, manifest последовательности выключен.
- Scroll preview отделён от production; по переданному отчёту использует RulesProvider и временную SQLite. URL этой копии не перепроверен.
- Финальная сдача Space не подтверждена.
- Рекламный ролик без озвучки: сначала субтитры и настоящий видеоряд, затем отдельная дорожка голоса. Не подменять реальные записи интерфейса макетами без маркировки.
