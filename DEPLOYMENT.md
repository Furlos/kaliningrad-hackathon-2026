# Backend deployment notes

## Recommended no-cost trial: Render Web Service

The API is dependency-free Node.js, so a Dockerfile is unnecessary. Render natively starts the project with a web-service command and provides an HTTPS `onrender.com` address plus managed TLS. Configure:

- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Health check: `/api/v1/health`
- `HOST=0.0.0.0`
- `AI_PROVIDER=auto` if an upstream provider key is configured; otherwise `rules`
- `OPENAI_BASE_URL`, `OPENAI_MODEL`, `OPENAI_API_KEY` as dashboard environment variables/secrets
- `CORS_ORIGIN` as the exact deployed frontend origin, not `*`
- Optional `GENERAL_RATE_LIMIT_PER_MINUTE=120`, `GENERAL_GLOBAL_RATE_LIMIT_PER_MINUTE=600`, `AI_RATE_LIMIT_PER_MINUTE=40`, `AI_GLOBAL_RATE_LIMIT_PER_MINUTE=40`

`PORT` is supplied by Render. The server reads it automatically. Never commit `.env` or paste a provider key into frontend settings.

Render Free is suitable for a demo, not reliable always-on production: a service idles down after 15 minutes without traffic and its next wake can take about a minute. It has an ephemeral filesystem and no persistent disk; the conversation context is returned to the frontend and sent back each turn, so backend restarts do not erase it. Render documents 750 free instance hours per workspace/month; exceeding some usage limits can suspend service, and external API calls count as outbound traffic. Check the current dashboard limits before a public demo. [Free plan limits](https://render.com/docs/free), [Node service/HTTPS/port setup](https://render.com/docs/web-services).

For deployment, set `CORS_ORIGIN` to the actual static-site origin (for example the Space URL once assigned). Space can serve the static frontend; this Node API must be deployed separately. The Render HTTPS URL then becomes the frontend's API base URL.

## Alternative: Koyeb Free

Koyeb's currently documented Free Instance is 512 MB RAM, 0.1 vCPU and 2 GB SSD; one per organization, no persistent volume, and scales to zero after one hour. This can host the small RulesProvider API for a preview, but has less headroom and the same no-persistent-local-state constraint. [Current free instance details](https://www.koyeb.com/docs/reference/instances).

Northflank advertises up to $20/month of included resources and always-on service, but its free plan requires a valid payment method and resource overages can become billable. It is not selected for this no-purchase setup. [Current pricing](https://northflank.com/pricing).

## Context and rate-limit persistence

The conversation endpoint is stateless: frontend sends back the returned `context`. The in-process API rate limiter resets on process restart and is per instance. That is sufficient for the single-instance contest demo. For multi-instance/long-term public operation, move rate limiting to a shared edge/gateway before scaling; do not assume the in-memory counters are global or durable.

Basket optimization has a deterministic one-million-node search budget. Pathological baskets return HTTP 503 (`optimization_limit`) instead of monopolizing the Node event loop; no partial basket is returned. The HTTP request timeout alone cannot preempt synchronous CPU-bound JavaScript, so this explicit search budget is the relevant CPU safeguard.

## Deployment status

No account, repository connection, provider key, service, custom domain, or paid feature was created. Deployment was not run because this scratch workspace is not the GitHub checkout and the API key is not configured. After the code is pushed to the private GitHub repository, connect that repository in Render's Git-provider flow, provide the environment variables above, and deploy. Docker is optional and currently not used.
