![ИИ понимает. Алгоритм считает.](hero.svg)

## Проверяемая архитектура

```mermaid
flowchart LR
    A["Заявка"] --> B["Извлечение параметров"]
    B --> C["Допустимые товары"]
    D["Каталог"] --> C
    C --> E["Точный расчёт"]
    E --> F["Результат + объяснение"]
```

LLM-адаптер предназначен для понимания запроса. **Решение принимает детерминированное ядро**, а не модель. RulesProvider доступен без внешнего ключа; внешний инференс пока не подтверждён.

### Воспроизвести результат

Перейдите в [интеграционную версию](https://github.com/Furlos/kaliningrad-hackathon-2026/tree/7b60efd74b43932cab898096581f1dd9a51fa965).

```bash
node src/cli.mjs materials/examples.json submission.json
python3 materials/evaluate.py materials/example_answers.json submission.json
npm test
```

| Проверка интеграционной версии | Результат |
|---|---:|
| Официальный открытый набор | 60/60 |
| Backend и оптимизатор | 121/121 |
| Frontend и HTTP-интеграция | 20/20 |
| GitHub Actions | Успешно |

[CI](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49354505513) · [Проверенная интеграция](https://github.com/Furlos/kaliningrad-hackathon-2026/tree/7b60efd74b43932cab898096581f1dd9a51fa965) · [Технический README](../../README.md)

[API](https://github.com/Furlos/kaliningrad-hackathon-2026/blob/integration/API.md) · [Архитектура](https://github.com/Furlos/kaliningrad-hackathon-2026/blob/integration/ARCHITECTURE.md) · [Запуск](https://github.com/Furlos/kaliningrad-hackathon-2026/blob/integration/README.md)

*Контрольные примеры и синтетический каталог организаторов. 60/60 — открытый набор, не итог конкурса. Внешний LLM и публичная версия ещё проходят подготовку.*
