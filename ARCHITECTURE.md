# Архитектура

```mermaid
flowchart TD
 UI["frontend: React/Vite"] --> HTTP["src/server.mjs"]
 HTTP --> AC["src/accounts.mjs"]
 AC --> DB["PostgreSQL / SQLite"]
 HTTP --> S["src/service.mjs"]
 S --> P["src/providers: Cloudflare / RulesProvider"]
 P --> V["Валидация и нормализация"]
 V --> M["matching + math"]
 CAT["materials/catalog.json"] --> M
 M --> B["basket-optimizer"]
 B --> S
```

## Ответственность модулей

| Модуль | Назначение |
|---|---|
| frontend/src | Интерфейс, HTTP-адаптер, состояние и сохранение |
| src/server.mjs | HTTP, статическая сборка, маршрутизация и ограничения |
| src/accounts.mjs | Пользователи, сессии, сохранение с ревизиями |
| src/conversation.mjs | Диалог и контекст закупки |
| src/providers/ | Извлечение семантики и резервный режим |
| src/products.mjs, semantic-polarity.mjs, units.mjs | Категории, свойства, разрешения, отрицания, количество |
| src/matching.mjs, math.mjs | Проверка каталога, упаковки, остатки, цены |
| modules/basket-optimizer/ | Оптимизация полной корзины с MOQ и доставкой |
| materials/ | Официальные исходники |
| test/, scripts/ | Проверки и бенчмарки |

Модель не получает эталонные ответы, не назначает offer_id и не вычисляет стоимость. Правила каталога детерминированы: сначала точные совпадения, затем явно разрешённые аналоги; округление упаковок вверх, контроль остатка, минимальная стоимость и tie-break. Для корзины MOQ и доставка учитываются по поставщику.

Сессия на сервере хранит хеш случайного токена, cookie содержит сам токен. Пароли хешируются scrypt; снимок рабочей области хранится в БД с optimistic revision. Гостевой владелец может зарегистрироваться без потери истории. Backend и frontend обслуживаются одним origin. Локальный dev использует SQLite; размещённый сервер требует PostgreSQL.

Подробности: [API](API.md), [ИИ](AI_USAGE.md), [аккаунты](ACCOUNTS.md), [запуск](DEPLOYMENT.md).
