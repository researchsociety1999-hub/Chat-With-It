# 💬 ChatWithIt

### Privacy-first, browser-only AI workspace.

**Multi-model chat. Zero ChatWithIt backend. API keys remain in memory unless you explicitly save a Profile.**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/researchsociety1999-hub/Chat-With-It)
[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/researchsociety1999-hub/Chat-With-It/actions/workflows/ci.yml/badge.svg)](https://github.com/researchsociety1999-hub/Chat-With-It/actions/workflows/ci.yml)
[![Deploy status](https://github.com/researchsociety1999-hub/Chat-With-It/actions/workflows/deploy-status.yml/badge.svg)](https://github.com/researchsociety1999-hub/Chat-With-It/actions/workflows/deploy-status.yml)
[![No Backend](https://img.shields.io/badge/backend-none-brightgreen.svg)]()
[![Privacy First](https://img.shields.io/badge/tracking-none-red.svg)]()
[![PWA Ready](https://img.shields.io/badge/PWA-ready-purple.svg)]()

[**Live Demo →**](https://chat-with-it.vercel.app) · [**View Source**](https://github.com/researchsociety1999-hub/Chat-With-It) · [**Privacy**](./PRIVACY.md) · [**Security**](./SECURITY.md)

---

## Why ChatWithIt?

Most AI chat apps require you to trust their servers with your API keys and conversations.

ChatWithIt is different.

> **By default your API key lives only in browser memory for this session. The optional Profiles feature can save a key in this browser's localStorage if you tap "Save current key" — unencrypted by default, or encrypted with a passphrase you set (AES-GCM; a forgotten passphrase cannot be recovered). Keys are never sent to any server other than OpenRouter or Hugging Face, over HTTPS.**

That is not a claim. [You can read the source.](./js/api.js) and [PRIVACY.md](./PRIVACY.md).

> **Note:** Keys are not persisted to `cwiState`; the only key persistence is the explicit, unencrypted Profiles feature. Non-sensitive preferences and chat history (7-day TTL, on by default with an opt-out toggle; see docs/decisions/history-persistence.md) stay local to your device.

The app is **framework-free modular JavaScript** (no React, no TypeScript, no component library). State lives in a single `AppState` object; the UI is plain DOM + CSS.

---

## Product Decisions

| Decision | Why |
|---|---|
| No backend | Eliminates server-side key and conversation exposure |
| Vanilla JS + esbuild | Keeps the surface area small, fast, and auditable |
| Free-first model discovery | Free models are listed by default; paid or unpriced OpenRouter models require an explicit opt-in |
| On-device Local mode (wllama) | Lets you chat with a GGUF model without any provider; the engine and model files still come from public hosts (see Privacy) |
| Personas | Gives users a clear starting job-to-be-done |
| Local history (7-day TTL, on by default, opt-out toggle) | Balances convenience with privacy |
| Health checks via GitHub Actions | Catches production regressions after every push |

---

## Start in 60 seconds

```bash
git clone https://github.com/researchsociety1999-hub/Chat-With-It.git
cd Chat-With-It
npm install
npm run build
npm start
# open http://localhost:3000
```

Or use the live site: https://chat-with-it.vercel.app (`npm run build` runs on Vercel via `vercel.json`.)

### Setup

1. Open the app
2. Choose OpenRouter, Hugging Face, or Local
3. For OpenRouter or Hugging Face, paste your API key (kept in session memory unless you save a Profile). For Local, load a `.gguf` file or tap "Get from Hugging Face"; no key is needed
4. Pick a model and chat. OpenRouter is free-first by default; enable **Include paid / unpriced** to browse the full chat catalog

---

## Deployment status

Production is checked automatically after every push to `main` (and once daily):

| Check | Endpoint |
|---|---|
| Health JSON | https://chat-with-it.vercel.app/health.json |
| App shell | https://chat-with-it.vercel.app/ |
| Bundle | https://chat-with-it.vercel.app/dist/app.js |
| Styles | https://chat-with-it.vercel.app/css/components.css |

Workflow: [Deploy status](https://github.com/researchsociety1999-hub/Chat-With-It/actions/workflows/deploy-status.yml)

---

## Features (current — implemented)

### Chat
- OpenRouter + Hugging Face providers, plus on-device Local mode
- Independent local conversations with create, switch, search, rename, pin, and delete
- OpenRouter model discovery is free-first by default (`:free` suffix or verified zero pricing); paid/unpriced chat models require **Include paid / unpriced**
- The opt-in shows per-million-token rates when available and labels unknown prices; embeddings are never listed
- Availability gate and model-failure suggestions always use verified free models, even when paid models are visible
- Upstream model overloads return an ask-first free alternative; the app never silently changes models or selects a paid fallback
- Streaming responses with stop control (Stop discards partial output)
- The model picker shows the full catalog size next to the free count (e.g. "320 models available · 15 free"), so the free-first default never hides how much is reachable via the opt-in
- Guided first-chat onboarding: a dismissible 5-step walkthrough (provider → free key → free model → starter prompt → export); progress is kept in localStorage only
- Personas: Default, Engineer, Writer, Teacher, Debate, JSON
- Text file attachments (.txt, .md, .json, .csv, code files)
- Keyboard shortcuts (Enter send, Shift+Enter newline, Ctrl/Cmd+K model search)

### Local (on-device) mode
- A third provider tab that runs a `.gguf` model inside your browser tab with [wllama](https://github.com/ngxson/wllama) (llama.cpp compiled to WebAssembly). No API key or provider account is needed, and speed depends on your CPU
- Load a `.gguf` file from your disk, or search public Hugging Face GGUF repositories and download one inside the app
- A Downloaded models panel lists the models you saved, with Load, Unload and Delete. The list lives in IndexedDB (`cwi-local-models`); the model files stay in the engine's own browser cache, so nothing is stored twice
- Prompts and replies are processed in browser memory and are not sent to any provider or ChatWithIt server. Local chats are saved in `localStorage` like other chats (7-day TTL)
- Network requests still happen: the engine files come from `cdn.jsdelivr.net`, and model search and downloads come from `huggingface.co`. Those hosts can see your IP address. See [PRIVACY.md](./PRIVACY.md)

### Generation controls
- On/off toggle for temperature and max-tokens
- When off, those parameters are omitted from the provider request (provider defaults apply)
- Values and toggle state are persisted in localStorage (`cwiState`); API keys are excluded. Only explicit saved Profiles persist API keys in `cwiProfiles` — plain by default, or passphrase-encrypted if you set one.

### Session tools
- Live token / context usage and session stats
- Honest cost labels for free and paid models; paid rates are shown per token in usage stats and per million tokens in the picker
- Export Markdown / JSON / TXT / PDF / clipboard
- Local chat history (7-day TTL, on by default). History settings in the sidebar can turn saving off (which clears what is stored) or clear all history now; see docs/decisions/history-persistence.md.

### Customize & accessibility
- Themes: Dark, Light, Violet, Ember, Forest, Aurora + system preference
- High-contrast mode
- Reduced-motion support
- Conversation-first sidebar: Provider + Model primary; Generation / Persona collapsed by default
- Collapsible desktop sidebar; mobile drawer; stats panel secondary
- PWA safe-area (iOS / notched devices) styles

### Deploy
- Static PWA (`manifest.json` + `sw.js`)
- esbuild bundle (`npm run build` → `dist/app.js`)
- Security headers via `vercel.json`
- Production health checks via GitHub Actions

---

## Architecture

```
ChatWithIt/
├── index.html              # App shell
├── health.json             # Production probe
├── css/
│   ├── variables.css       # Design tokens
│   ├── themes.css          # Theme definitions
│   ├── layout.css          # Responsive layout
│   ├── components.css
│   ├── local.css           # Local tab, Downloaded models panel, Hugging Face dialog
│   ├── app.css             # Legacy orphan — not linked by index.html
│   ├── modals.css
│   ├── profiles.css
│   └── pwa-safe-area.css
├── js/
│   ├── app.js              # Orchestration, event wiring
│   ├── api.js              # Provider requests (OpenRouter + HF)
│   ├── model-gate.js       # Free-model availability bridge
│   ├── local-bridge.js     # Registers the Local provider with the app
│   ├── local-ui.js         # Local tab behaviour
│   ├── local-models-ui.js  # Downloaded models panel
│   ├── hf-gguf-ui.js       # Hugging Face GGUF search and download dialog
│   ├── state.js            # AppState (keys memory-only)
│   ├── ui.js
│   ├── profiles.js
│   ├── utils.js
│   └── providers/          # Adapters, availability gate, free routing, wllama engine, IndexedDB model list
├── dist/app.js             # Bundled output
├── sw.js                   # Service worker (bump CACHE_NAME on asset changes)
├── manifest.json
├── PRIVACY.md
├── SECURITY.md
└── vercel.json
```

### State model

`AppState` (exported from `js/state.js`) is the single source of truth for provider, model, temperature, maxTokens, generationControlsEnabled, theme, and UI flags. Non-sensitive prefs are loaded from / written to localStorage key `cwiState` (**API keys are intentionally excluded**). There is no React context, Redux, or observable library.

Service worker `sw.js` precaches the app shell. Any change to JS/CSS that must reach existing installed PWAs requires incrementing `CACHE_NAME`.

### Provider and routing flow

- `App` in `js/app.js` owns provider/model controls, refreshes the catalog, and coordinates sends.
- `API.fetchModels` in `js/api.js` loads the provider catalog. OpenRouter's default view accepts only `:free` IDs or models with both prices explicitly zero; the opt-in adds paid and unpriced chat models. Hugging Face keeps its separate live/curated model policy.
- OpenRouter catalog entries carry `isFree` and pricing metadata. `js/model-gate.js` syncs the mixed visible list into the availability gate without inventing zero prices; the gate indexes only verified free models.
- `js/providers/routing.mjs` independently filters free candidates before suggesting an alternative. An upstream overload is surfaced to the user with a free alternative; switching requires an explicit action.
- The registered provider adapters in `js/providers/` implement the same free-default/explicit-paid contract for future migration from the current `API` runtime path.
- `showPaidModels` is a non-sensitive preference stored in `cwiState`; it defaults to `false`. API keys remain excluded from that state.

### Overload and rate-limit errors

`This model is temporarily overloaded` means the selected model's upstream provider returned an overload/rate-limit response (HTTP 429); it is distinct from the account-level OpenRouter free-tier request limit. The app cools down that model for 60 seconds and offers a free alternative for the user to select. Other options are to wait and retry, or use another currently available free model. Paid models may be shown by opt-in, but are never selected automatically as a fallback.

---

## Development & merge policy

- Prefer source commits over one-off CI patch workflows.
- CI (`ci.yml`) and the deploy-status check must pass before merge.
- Avoid introducing new framework dependencies; keep the surface area vanilla JS + CSS.
- When changing cached assets, bump the service-worker cache version in the same PR.

Tests: `npm test` (vitest). Bundle: `npm run build`.

---

## Roadmap

See **[docs/ROADMAP.md](./docs/ROADMAP.md)** for IMPLEMENTED vs PLANNED (no blurred claims).

Still planned (not shipped):

- Image / drag-and-drop multimodal attach
- Encrypted local history passphrase (see `docs/decisions/app-lock.md`)
- Custom saved personas
- Side-by-side model compare
- Message search across history
- Additional providers beyond OpenRouter / Hugging Face / Local
- Learned model routing (rule-based free routing helpers exist today)
- SaaS / multi-tenant mode — permanently excluded

---

## License

MIT — built by [Rishi](https://www.linkedin.com/in/hrushikesh-singh-revops) — AI product & operations builder.
