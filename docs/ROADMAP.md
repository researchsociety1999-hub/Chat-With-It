# ChatWithIt roadmap — IMPLEMENTED vs PLANNED

Constraint: **OpenRouter defaults to free models** (`:free` or verified zero pricing). Paid and unpriced models are available only through an explicit UI opt-in; automatic routing and suggestions remain free-only.

## IMPLEMENTED

| Area | Status |
|---|---|
| Browser-only personal mode | Yes |
| OpenRouter + Hugging Face providers | Yes |
| Free-model discovery + send-time free guard | Yes |
| Availability gate (`availability.mjs` / `model-gate.js`) | Yes |
| Ask-first free-model suggestion on failure | Yes |
| Rule-based free routing helpers (`routing.mjs`) | Yes |
| Local token/context tracking | Yes |
| Honest cost label (never invents $ for free) | Yes |
| Streaming + Stop (discards partial) | Yes |
| Progressive sidebar (Generation / Persona collapsed) | Yes |
| Six themes + high-contrast + reduced motion | Yes |
| PWA / service worker | Yes |
| Local history (7-day TTL) | Yes |
| Independent local conversations | Yes |
| Conversation search / rename / pin / delete | Yes |
| History saving toggle and clear-all workflow | Yes |
| Six canonical personas | Yes |
| Vitest suite | Yes |
| Privacy / security docs | Yes |

## PLANNED (not claimed as shipped)

| Area | Notes |
|---|---|
| SaaS auth, multi-tenant API, billing | Permanently excluded; conflicts with browser-only, no-account architecture |
| Additional providers (Anthropic, Google, Ollama, …) | Requires the no-backend provider-adapter architecture to remain direct-browser |
| Learned / ML model routing | Interface ready via `pickFreeModel` |
| RAG / vector store | Foundation only — not fake |
| TypeScript strict migration | Optional; current stack is vanilla ES modules |
| Real passphrase app lock | See `docs/decisions/app-lock.md` (cosmetic lock removed) |
| SSO / RBAC / audit logs | Permanently excluded; conflicts with no-account, browser-only architecture |
| Daily/monthly cost totals from provider invoices | Future provider-billing integration; must remain browser-direct and no centralized accounts |

## Known limitations (honest)

- OpenRouter free-tier account limits (~20/min, ~50/day without credits) are **provider-enforced**; the app can only explain them and suggest other free models.
- Client-side rate bucket is UX protection, not security.
- Keys saved as Profiles are stored unencrypted in `localStorage` (documented).
- `css/app.css` is legacy and **not** loaded; live styles are the split CSS files linked from `index.html`.
