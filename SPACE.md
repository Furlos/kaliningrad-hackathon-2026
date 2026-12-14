# Публикация frontend в Space

Frontend — статический Vite SPA. Backend API должен быть развёрнут отдельно: сборка браузера не содержит Node server и не должна содержать provider keys.

1. Разверните backend как Node.js service. Установите `HOST=0.0.0.0`, используйте выданный платформой `PORT`, включите HTTPS/TLS и проверьте `GET /api/v1/health`.
2. Возьмите точный HTTPS URL опубликованного Space и задайте его единственным разрешённым origin в backend `CORS_ORIGIN` (без завершающего `/`).
3. Перед сборкой frontend задайте `VITE_API_MODE=http` и `VITE_API_BASE_URL=https://<backend-host>/api/v1`, затем запустите в `frontend/` `npm ci` и `npm run build`.
4. Опубликуйте содержимое `frontend/dist/` через поддерживаемый Space workflow: GitHub repository/branch либо загрузка статических файлов. Проверьте `/`, запросы `/health`, `/catalog`, `/conversation/turn`, CSV/XLSX imports и responsive layout.

Если Space предоставляет URL только после публикации, сначала соберите frontend с временным API URL или используйте `VITE_API_BASE_URL` в build pipeline после получения адреса. Не задавайте `VITE_OPENAI_API_KEY` и не помещайте серверные секреты в Vite env: все `VITE_*` значения попадают в публичный JavaScript.

Точная загрузка, HTTPS termination и управление переменными зависят от доступа к аккаунту разработчика и текущего интерфейса Space. В репозитории есть команды и артефакт сборки; публикация не выполнена автоматически.
