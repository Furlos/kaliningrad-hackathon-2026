# Дизайн

Main содержит одобренный зимний лендинг и рабочую область. `/` — главная, `/app` — кабинет. `/app?auth=login` и `/app?auth=register` открывают существующие формы. Three.js: процедурные модели продуктов, фронтальные этикетки, scroll/pointer motion, снежный шар в закреплённой шапке; статические SVG fallback и reduced motion. Рабочая логика сохранена.

Отдельный сервер design-landing использует временную SQLite и RulesProvider только для дизайна. Main не содержит разрешения на SQLite в hosted runtime; production требует DATABASE_URL. Основной рабочий сервер accounts-preview пока не переключён.

[Публичная проверка desktop/mobile](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49411504853) · [E2E 23 passed, 1 skipped](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49411384715).
