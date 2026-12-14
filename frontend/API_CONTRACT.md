# Frontend API integration

Frontend uses `src/api/contracts.ts` as the typed adapter boundary. `MockProcurementApi` and `HttpProcurementApi` implement the same contract; the UI selects one through settings or environment configuration. Provider credentials stay in backend configuration and are never requested or persisted in the browser.

## Select an API mode

Copy `.env.example` to `.env.local` for Vite and set:

```env
VITE_API_MODE=mock
VITE_API_BASE_URL=http://127.0.0.1:8787/api/v1
```

`VITE_API_MODE=mock` is the default when the variable is missing. To attach the backend, set `VITE_API_MODE=http`, start the backend on port `8787`, and set the exact frontend origin in backend `CORS_ORIGIN`. The settings panel can switch modes at runtime; it stores only mode and base URL in localStorage. It never stores API keys. The UI displays backend connection state and reports network/CORS/HTTP errors.

## Endpoint mapping

| UI operation | Backend endpoint | Behavior |
| --- | --- | --- |
| health status | `GET /health` | Displays provider/status returned by the server |
| catalog and search | `GET /catalog` | Fetches official offers; category, supplier, price, stock and sort controls filter the returned official data locally |
| supplier details | `GET /suppliers` | Shows `supplier_id`, minimum order, delivery and counts |
| one request | `POST /quote` | Sends `{request_id,text}` and joins the returned `offer_id` to the catalog |
| compare | `POST /compare` | Sends `{request_id,text}`; UI caps display to three API-returned offers |
| full basket calculation | `POST /basket/optimize` | Sends one `{request_id,text}` per draft line; refuses `no_feasible_basket` and rejects incomplete or duplicate line coverage |
| quantity edit | `POST /dialog/recalculate` | Re-evaluates the source text and edited quantity in single-item mode |
| official batch | `POST /batch` | Sends the request array, identifies missing response IDs, and disables export if any input lacks a result |

All API calls use JSON. Errors shaped as `{ "error": "invalid_request", "message": "..." }` are surfaced to the user. HTTP errors, malformed JSON, unknown `offer_id`, incomplete basket coverage, and inconsistent package quantities produce an error state. A partial response is never presented as a complete order.

## Deliberate v1 limits

The provided backend contract does not define a route that parses a free-form multi-product chat message into normalized basket needs. In HTTP basket mode the assistant therefore explains the limitation and does not submit a potentially incomplete request as a full order. Add each need as a separate draft row, then calculate the full basket. Single-item chat uses `/quote` and quantity edits use `/dialog/recalculate`.

The basket route accepts text lines rather than structured `{quantity, unit, required_attributes, allowed_offer_ids}` needs. Draft quantity and unit fields are useful in demo mode and for preparing text, but editing a backend-parsed need cannot guarantee the original characteristics survive. A future backend contract should accept normalized needs (or add a basket dialogue/recalculate route) before enabling safe structured quantity edits for an optimized basket. No frontend semantic parser or product substitution logic is included.

## Contract inconsistency found in the supplied example

The provided control-basket example returns `P043`, one pack, `quantity: 60`, `surplus: 15`. The official synthetic catalog describes P043 as one pack containing 90 eggs. The expected control result is 90 actual eggs and 45 excess for a request of 45. The HTTP adapter checks `packs × catalog.pack_quantity === quantity`; it rejects the inconsistent response with an explicit error. The mock control fixture returns 90 and 45, matching the catalog and expected result.

## Demo adapter

The mock adapter uses `src/data/catalog.json`, official example request/answer JSON, official supplier IDs, and the supplied tariffs: S1 600/200 ₽, S2 600/350 ₽, S3 1000/0 ₽, S4 1000/300 ₽, S5 0/0 ₽. It handles known prepared single-item examples, the specified control basket, explicit clarification cases, comparison fixtures, and an intentional API error demo. Unknown scenarios return unsupported/error states; the mock does not calculate prices or infer offer eligibility.

History is behind a small localStorage repository boundary in the UI and can be replaced by a server repository when the backend exposes history endpoints. Guest access remains available. Login and registration are clearly marked demo screens; passwords are never persisted.
