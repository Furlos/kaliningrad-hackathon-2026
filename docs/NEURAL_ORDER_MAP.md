# Neural order map — isolated design preview

Experimental branch only. Production app, official Space version and frozen release are not changed.

The map reads the existing BasketQuote and supplier API. Product images are illustrative real-time Three.js geometry (not photographs of the supplied goods). A shared renderer draws product portraits and animates them on pointer hover; the signal is a single sequential SVG dot moving from product to order. Large baskets group categories, allow drilling down and paginate. The list mode retains all original editing, comparison and explanation actions. The preview uses the existing real RulesProvider and temporary isolated SQLite, not production credentials or a mock response. No external LLM credentials are copied. Supplier IDs and tariffs come from the API; no invented business names.
