# GitHub Copilot Repository Instructions

## Project structure

This is a static, browser-only chat application built with vanilla JavaScript ES modules and plain CSS. The entry shell is `index.html`; orchestration is in `js/app.js`; state is in `js/state.js`; provider paths are in `js/api.js` and `js/providers/`.

Important directories:

- `js/` — application modules and DOM logic.
- `js/providers/` — provider adapters, model routing, local inference, and local model storage.
- `css/` — linked theme, layout, component, modal, local, profile, and PWA styles.
- `tests/` — Vitest tests.
- `docs/` — product, roadmap, and engineering decisions.
- `welcome/` — landing page.
- `dist/app.js` — generated esbuild bundle.
- `sw.js` and `manifest.json` — PWA shell.
- `vercel.json` — static build and security headers.

## JavaScript conventions

- Use vanilla JavaScript ES modules and browser APIs.
- Follow existing exports and module boundaries: state in `state.js`, DOM/UI in `ui.js`, provider behavior in adapters, app orchestration in `app.js`.
- Avoid React, TypeScript, frameworks, global state frameworks, or dependency-heavy utilities unless an issue explicitly approves them.
- Use named exports and default exports consistently with neighboring modules.
- Keep modules small and focused.
- Avoid direct provider-specific logic in UI modules; use the provider abstraction and existing AppState/API flow.
- Reset or clean test state in `afterEach`/`beforeEach`.
- Do not add hidden credentials, sample real keys, telemetry, or remote logging.

## CSS conventions

- Preserve the existing visual identity and loaded CSS split.
- Put shared tokens in `css/variables.css` and theme variants in `css/themes.css`.
- Keep responsive layout in `css/layout.css`, controls in `css/components.css`, and feature-specific styles in matching files.
- Do not assume `css/app.css` is loaded; it is legacy and not linked by `index.html`.
- Maintain reduced-motion, high-contrast, mobile, and safe-area behavior.
- Avoid broad resets or redesigns outside the requested scope.

## Provider architecture rules

- ChatWithIt must send supported provider calls directly from the browser.
- Do not add a ChatWithIt server, proxy route, server-side AI handler, or hidden API relay.
- Provider adapters must implement model listing and streaming chat behavior consistently.
- OpenRouter defaults to free/zero-pricing models; paid or unpriced models require explicit opt-in.
- Never silently select a paid model or a new provider as a fallback.
- Authentication, routing, and model availability failures must remain visible and actionable.

## Permanent no-backend rule

Do not introduce user accounts, authentication servers, centralized conversations, cloud synchronization, SaaS billing, or server-side inference. Static deployment and direct-browser provider communication are mandatory.

## Privacy and API-key rules

- API keys are memory-only by default.
- Only explicit saved Profiles may persist raw keys, and must continue to disclose unencrypted localStorage storage.
- Never claim that keys never leave the browser or that provider requests contain no credentials.
- Never claim that prompts or chat history are private from provider providers.
- Never claim that ChatWithIt controls provider retention or model-host retention.
- Local inference is on-device for inference, but engine and model downloads use jsDelivr/Hugging Face and expose network metadata.
- Chat history is plain localStorage and currently has a 7-day TTL; do not describe it as encrypted.
- Never claim "offline" for remote chat or local-model download.

## Accessibility standards

- Preserve semantic HTML, accessible names, visible focus, live status, and keyboard operation.
- Pair icons with labels or `aria-label`.
- Keep dialog, drawer, popover, and export actions keyboard-accessible.
- Preserve high-contrast and reduced-motion behavior.
- Do not rely on color alone to communicate state or errors.

## Error handling

- Surface provider authentication, rate limit, overload, missing-model, network, and cancellation errors.
- Distinguish account limits from upstream overloads.
- No silent paid fallback or model substitution.
- Keep partial streaming output handling explicit.
- Catch storage failures without falsely reporting success.

## Testing and validation

- Use `npm test` for the Vitest suite.
- Use `npm run build` for the production esbuild bundle.
- Use `npm run dev` for the esbuild development server.
- Use `npm start` for the static serve command.
- Run the smallest relevant test first, then the full suite for cross-cutting changes.
- Add focused regressions for provider filtering, key storage, history TTL, local inference, PWA, and privacy claims.
- Do not claim live provider or browser behavior unless it was tested.

## Documentation requirements

When functionality changes, update all relevant sources:

- `README.md`
- `PRIVACY.md`
- `SECURITY.md`
- `docs/ROADMAP.md`
- `docs/CHATWITHIT_PRODUCT_MASTER_SPEC.md`
- Landing page files when public claims change.
- Tests that enforce privacy or feature claims.

Clearly label implemented, partial, and planned functionality. Never advertise planned work as shipped.
