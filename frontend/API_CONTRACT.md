# Frontend API integration

Frontend uses `src/api/contracts.ts` as the typed adapter boundary. `MockProcurementApi` and `HttpProcurementApi` implement the same contract; the UI selects one through settings or environment configuration. Provider credentials stay in backend configuration and are never requested or persisted in the browser.

## Select an API mode

Copy `.env.example` to `.env.local` for Vite and set:

```env
VITE_API_MODE=http
VITE_API_BASE_URL=http://127.0.0.1:8787/api/v1
```

`VITE_API_MODE=http` is the default when the variable is missing. To attach the backend, set `VITE_API_MODE=http`, start the backend on port `8787`, and set the exact frontend origin in backend `CORS_ORIGIN`. The settings panel can switch modes at runtime; it stores only mode and base URL in localStorage. It never stores API keys. The UI displays backend connection state and reports network/CORS/HTTP errors.

## Endpoint mapping

| UI operation | Backend endpoint | Behavior |
| --- | --- | --- |
| health status | `GET /health` | Displays provider/status returned by the server |
| catalog and search | `GET /catalog` | Fetches official offers; category, supplier, price, stock and sort controls filter the returned official data locally |
| supplier details | `GET /suppliers` | Shows `supplier_id`, minimum order, delivery and counts |
| natural-language conversation | `POST /conversation/turn` | Sends the latest message and client-carried context; supports multi-item requests, clarifications and quantity edits |
| one request | `POST /quote` | Sends `{request_id,text}` and joins the returned `offer_id` to the catalog |
| compare | `POST /compare` | Sends `{request_id,text}`; UI caps display to three API-returned offers |
| full basket calculation | `POST /basket/optimize` | Sends one `{request_id,text,quantity,unit}` per draft line; refuses `no_feasible_basket` and rejects incomplete or duplicate line coverage |
| quantity edit | `POST /dialog/recalculate` | Re-evaluates the source text and edited quantity in single-item mode |
| official batch | `POST /batch` | Sends the request array, identifies missing response IDs, and disables export if any input lacks a result |

All API calls use JSON. Errors shaped as `{ "error": "invalid_request", "message": "..." }` are surfaced to the user. HTTP errors, malformed JSON, unknown `offer_id`, incomplete basket coverage, and inconsistent package quantities produce an error state. A partial response is never presented as a complete order.

## Context and mock behavior

Conversation context is carried by the client and returned by the backend on every turn. Manually edited draft quantity/unit values are sent separately from the preserved original text. Selecting demo mode is explicit; failed HTTP requests never fall back to prepared mock answers. History remains in browser localStorage; login and registration remain clearly labeled demo screens.

## Official quantity fields

Backend responses separate `requested_quantity`, `fulfilled_quantity` and `surplus`; legacy `quantity` remains the delivered quantity. The official catalog defines P043 as one pack of 90 eggs. A 45-egg basket request returns 90 delivered and 45 excess; the milk-and-eggs control basket is P011 + P043 for 1,980 ₽ with 0 ₽ delivery. The official `/batch` output format remains unchanged.

## Demo adapter

The mock adapter uses `src/data/catalog.json`, official example request/answer JSON, official supplier IDs, and the supplied tariffs: S1 600/200 ₽, S2 600/350 ₽, S3 1000/0 ₽, S4 1000/300 ₽, S5 0/0 ₽. It handles known prepared single-item examples, the specified control basket, explicit clarification cases, comparison fixtures, and an intentional API error demo. Unknown scenarios return unsupported/error states; the mock does not calculate prices or infer offer eligibility.

History is behind a small localStorage repository boundary in the UI and can be replaced by a server repository when the backend exposes history endpoints. Guest access remains available. Login and registration are clearly marked demo screens; passwords are never persisted.

## Current account release

Account requests are same-origin /api/v1/account/* with cookie session; workspace persists in PostgreSQL or local SQLite, not localStorage. See ../ACCOUNTS.md and ../API.md. Public demo uses a single Node server for frontend and API.
