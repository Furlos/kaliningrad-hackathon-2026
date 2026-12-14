# Frontend

React + TypeScript + Vite. Для полноценной работы запускайте из корня проекта npm install, npm run build, npm start. Рабочая сборка использует same-origin /api/v1, чтобы сессии и история работали с PostgreSQL. В режиме разработки Vite проксирует /api к 127.0.0.1:8787. Не используйте отдельный static frontend без account API.

```bash
npm ci
npm run build
npm test
npx playwright install chromium
npx playwright test
```

В интерфейсе: ассистент, корзина, каталог, поставщики, импорт, история, аналитика, личный кабинет. Гостевой доступ открыт; demo admin/admin включается на сервере. Снимки истории хранятся в БД, а не localStorage. Пароли и ключи провайдера остаются на backend.

[README проекта](../README.md) · [API](../API.md) · [Аккаунты](../ACCOUNTS.md) · [Запуск](../DEPLOYMENT.md).
