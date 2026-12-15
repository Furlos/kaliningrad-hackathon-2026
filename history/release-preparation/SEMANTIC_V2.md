# Semantic v2

The model receives the original natural-language request and a typed extraction schema, never catalog prices or offer IDs. It returns category, quantity, unit, required/excluded/allowed facts, per-package size and source evidence. Each fact is validated against the original text, known domains and independently observed constraints. The deterministic calculation remains authoritative for stock, pack counts, exact-before-analog selection and totals. Explicit substitutions require locally verified permission. Unsupported or conflicting semantics are rejected or remain unresolved. Bulk import still uses RulesProvider only. The semantic import route exposes provenance per row and limits each call to 8 rows.

The previous 100-request challenge is now a regression suite, not a held-out evaluation. Report scores separately for rules, actual LLM outputs, cached outputs and fallback. A successful response from the router is not necessarily a live inference.
