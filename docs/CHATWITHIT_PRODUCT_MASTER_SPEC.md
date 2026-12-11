# ChatWithIt Product Master Specification

## Purpose

This is the definitive product specification for ChatWithIt. It separates verified current behavior from requirements that remain partial or planned. Source of truth for implementation remains the repository code, especially `index.html`, `js/state.js`, `js/api.js`, `js/providers/`, `sw.js`, `manifest.json`, and `vercel.json`.

## Product identity and positioning

ChatWithIt is a privacy-first, local-first, multi-model AI workspace that runs in a browser. It is open source and designed for direct use of AI providers without a ChatWithIt account or application backend.

The current product is a static PWA-style chat application for OpenRouter, Hugging Face Router, and browser-local GGUF inference. It is not a cloud workspace and must not be positioned as one.

## Non-negotiable architecture

- Permanently browser-only.
- No ChatWithIt application backend.
- No user accounts or authentication server.
- No centralized conversation database.
- No cloud synchronization.
- No server-side AI proxy.
- Direct browser-to-provider communication.
- Local-first data ownership.
- Open-source transparency.

No future feature may introduce SaaS, account, proxy, or synchronization architecture without changing this product definition and revising every privacy-facing document.

## Current feature inventory

### Implemented

- OpenRouter and Hugging Face chat providers.
- Local GGUF provider using wllama/WebAssembly.
- Streaming responses and stop/discard behavior.
- OpenRouter free-first model discovery with explicit paid/unpriced opt-in.
- Hugging Face live/curated model discovery.
- Parameter-size filtering and model search.
- Five built-in personas: Assistant, Tutor, Creative Writer, Code Reviewer, and Debate Coach.
- Text-file attachments with five-file and 200 KB-per-file limits.
- Generation controls for temperature and max tokens.
- Live estimated token/context usage and usage display.
- Cost labels that distinguish free, unavailable, or configured paid pricing.
- 7-day local chat-history TTL and clear/reset controls.
- Named API-key Profiles saved explicitly in localStorage.
- Local model file loading from disk and Hugging Face GGUF search/download.
- IndexedDB metadata registry for downloaded local models.
- Export to Markdown, JSON, TXT, PDF, and clipboard.
- Six themes, system preference, high contrast, and reduced motion.
- Responsive sidebar/drawer and PWA safe-area styles.
- Static PWA shell, web manifest, service worker, and Vercel static deployment.
- Vitest unit and source-regression tests.

### Implemented

- Independent browser-local conversations with create, switch, rename, pin, delete, search, and independent messages.
- Browser-local conversation persistence with legacy history migration and a seven-day retention policy.
- Visible history saving control and confirmed clear-all-history workflow.
- Canonical personas: Default, Engineer, Writer, Teacher, Debate, and JSON.

### Partial

- PWA offline support covers the cached app shell, but remote and local-model downloads require network access.
- Hugging Face and model/model-download availability depends on live provider catalog and network responses.
- Paid/unpriced OpenRouter information depends on upstream catalog metadata.
- Conversation context usage is estimated or provider-derived depending on available usage data.
- Local GGUF support depends on browser memory, WebAssembly support, CPU/WebGPU support, and model compatibility.
- API error and rate-limit handling is implemented, but provider-specific upstream behavior may change.

### Planned

- Side-by-side model comparison.
- Custom saved personas and prompt-library management.
- Message search across history.
- Drag-and-drop and image/multimodal attachments.
- Voice input and voice output.
- Conversation/project organization and project-scoped context.
- Real passphrase lock and encrypted-at-rest history.
- Additional direct-browser providers.
- Learned model routing.

Planned items must not be described or advertised as shipped functionality.

## Provider architecture

The provider contract is adapter-based under `js/providers/`. Registered adapters expose model listing and streaming chat operations. `js/api.js` remains the active UI-facing runtime path for provider requests.

OpenRouter requests use `https://openrouter.ai/api/v1`. Hugging Face chat requests use `https://router.huggingface.co/v1`. The browser supplies the provider token and chat content directly; ChatWithIt has no proxy.

OpenRouter is free-first: it excludes embeddings and defaults to `:free` or verified-zero-pricing entries. Paid/unpriced entries require a visible opt-in and must never be silently selected as a fallback. Hugging Face has no ChatWithIt-defined free/paid split and relies on the provider catalog and account entitlement.

Provider and model availability are not guaranteed. Catalog fallback, provider errors, account limits, overload responses, and upstream policy decisions must be shown honestly.

## Local inference architecture

Local mode uses wllama, a WebAssembly build of llama.cpp. The engine is downloaded lazily from jsDelivr on a pinned version. GGUF models can be loaded from a local file or downloaded by repository selection from Hugging Face.

Inference runs in the browser tab. It does not send conversation content to OpenRouter or Hugging Face. It still uses external network requests:

- jsDelivr serves the engine JavaScript and WebAssembly.
- Hugging Face serves model search metadata and GGUF model bytes.
- Those hosts can observe request metadata such as IP address and browser information.

Model metadata is stored in IndexedDB (`cwi-local-models`). Model bytes are managed by wllama's browser cache. Local chats are also written to the ordinary chat-history localStorage entry.

## Data storage and retention

| Data | Storage | Retention |
|---|---|---|
| API key in active session | JavaScript memory | Cleared after 30 minutes of inactivity and on page/tab lifecycle as applicable |
| Saved API-key Profiles | `localStorage` (`cwiProfiles`) | Raw, unencrypted; until profile deletion or site-data clearing |
| Chat history | `localStorage` (`cwiChatHistory`) | Plain text; 7-day TTL; currently always saved |
| Provider/model/UI preferences | `localStorage` (`cwiState`, theme and UI keys) | Until changed or site data cleared |
| Downloaded GGUF registry | IndexedDB (`cwi-local-models`) | Until model deletion or site-data clearing |
| Downloaded GGUF bytes | wllama browser cache | Until removed or site data cleared |

Chat history is capped in memory at 200 messages and is currently written in plain text. It is not encrypted.

## API-key lifecycle

1. The user enters a key.
2. The key is held in `AppState` memory.
3. The key may be used directly for provider model discovery and chat.
4. After 30 minutes without activity, in-memory keys are cleared.
5. With user opt-in through Profiles, the raw key is copied to `cwiProfiles` in localStorage.
6. Activating a Profile copies the raw key back into memory.
7. Deleting the Profile removes it from localStorage.

Documentation must disclose the localStorage behavior. It must not claim that keys never leave the browser or are never stored.

## Privacy and security model

ChatWithIt controls static application code and browser storage. It does not control provider logging, provider forwarding to underlying model hosts, Hugging Face hosting, jsDelivr logging, or browser/extension behavior.

Remote chat providers receive prompts, attached text contents, credentials, and request metadata. Local mode keeps prompts and replies in browser inference, but external engine/model downloads remain visible at the network and host level.

Security controls include static CSP/security headers, direct HTTPS provider calls, idle key clearing, text-only attachment limits, and open-source code. Browser storage is not a secure vault; localStorage is accessible to code running in the origin and is not encrypted. A passphrase lock is planned, not implemented.

## Main application areas

- Provider selection and authentication.
- Model discovery, search, and filters.
- Generation controls.
- Persona selection.
- Chat composer and text-file attachments.
- Streaming response area and stop control.
- Chat history and clear/export actions.
- Session stats and context/cost display.
- Themes, high contrast, low power, and responsive navigation.
- Local GGUF loading and downloaded-model management.
- PWA installation and service-worker shell caching.

## Six canonical personas

Six personas are implemented:

1. Default — balanced general helper.
2. Engineer — software and technical decisions.
3. Writer — original prose and storytelling.
4. Teacher — step-by-step learning.
5. Debate — arguments and steelmanned rebuttals.
6. JSON — valid structured output where appropriate.

Custom persona creation and persistence remain planned.

## Conversation and project requirements

Independent browser-local conversations are implemented with create, switch, rename, pin, delete, search, and a 200-message per-conversation cap. Projects are not implemented.

Future project requirements must preserve browser-only storage and include explicit project creation, renaming, deletion, project-scoped conversations, export, and a clear data-retention description. Project data must never imply server synchronization.

## Model comparison requirements

Model comparison is planned. Requirements include explicit side-by-side comparison, identical prompt/history inputs, clear provider/model labels, independent streaming or cancellation, and no automatic fallback or hidden paid selection. It must disclose provider/network costs and privacy implications.

## Prompt library requirements

A prompt library is planned, not shipped. Requirements include browser-local storage, create/edit/delete/search actions, category or tags, keyboard accessibility, import/export, and a clear distinction between prompt templates and conversation history. No remote prompt synchronization is allowed.

## Attachment and voice requirements

Text-file attachments are implemented as `.txt`, `.md`, `.json`, `.csv`, and supported code/text extensions, with a 200 KB limit per file and five-file limit.

Image and drag-and-drop attachments are planned. Voice input/output are planned. Any implementation must declare microphone permission, browser/API support, provider transmission, on-device processing limitations, and retention behavior before claiming privacy or shipping.

## PWA requirements

The manifest and service worker provide installability and shell caching. Release changes must preserve offline app-shell fallback and avoid caching provider API responses. Cache names must be bumped when cached application assets change. Installation behavior must remain browser-standard and require no account or backend.

## Accessibility requirements

All controls require keyboard operation, visible focus, accessible names, and appropriate state attributes. Status and error changes should use live regions without making high-volume streaming output noisy. Touch targets, mobile drawers, reduced motion, high contrast, and safe-area layout must remain usable. Decorative visuals must not carry required information.

## Testing requirements

Use the existing Vitest suite and add focused tests for:

- Provider direct-communication paths.
- Free-model filtering and paid opt-in boundaries.
- API-key memory/Profile persistence behavior.
- History TTL and clear behavior.
- Local GGUF loading and external-resource disclosure.
- PWA cache behavior.
- Documentation/privacy claims.
- Keyboard and accessible UI regressions.

Tests must verify behavior, not merely constants. Live provider behavior requires manual or environment-approved integration tests and must not be claimed without execution.

## Release acceptance criteria

A release may be presented as complete only when:

- The production static build succeeds.
- The relevant Vitest suite passes.
- Browser smoke testing covers primary chat, provider selection, stop, export, and profile behavior.
- PWA install/cache behavior is tested in at least one supported browser.
- Mobile layout and keyboard accessibility are manually checked.
- README, privacy/security, roadmap, landing page, and master spec agree.
- No new backend, account, proxy, cloud database, or synchronization dependency exists.
- Provider, local-resource, localStorage, chat-history, and profile limitations are disclosed.
- Planned features are not listed as shipped.

## Phased implementation roadmap

### Phase 1 — Foundation hardening

- Preserve browser-only architecture.
- Complete privacy/security documentation consistency.
- Strengthen provider error and fallback tests.
- Maintain free-first routing and explicit paid opt-in.

### Phase 2 — Conversation and prompt reliability

- Add explicit history persistence controls.
- Add message search if approved.
- Add projects only as browser-local project containers.
- Evaluate prompt-library storage and export.

### Phase 3 — Media and capability expansion

- Implement voice only after permission/privacy review.
- Implement image/drag-and-drop attachments only with provider capability and transmission disclosure.
- Add model comparison with explicit, user-controlled sends.

### Phase 4 — Privacy hardening

- Evaluate passphrase encryption and migration of existing plaintext history.
- Provide clear forgotten-passphrase/reset behavior.
- Add stronger local-data export and deletion controls.

### Phase 5 — Provider and PWA expansion

- Add direct-browser providers only when each adapter is audited.
- Improve offline shell behavior and cache release safety.
- Add provider billing totals only when an honest direct-browser integration exists.
