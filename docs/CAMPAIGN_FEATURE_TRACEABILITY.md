# Campaign Feature Traceability

## Campaign source status

No Instagram campaign export, post copy, social-media source file, or supplied post material was found in the repository at the time of this specification. Therefore, no post numbers or original claim text are reconstructed or invented here.

This table is reusable. Add only claims that can be verified from the actual campaign source and link the original content artifact in the issue or verification notes.

## Register

| Instagram post number | Content pillar | Original claim | Corresponding feature | Current implementation status | Relevant source files | Verification method | GitHub issue | Release version | Publishing recommendation |
|---|---|---|---|---|---|---|---|---|---|
| N/A — source unavailable | N/A | N/A — no campaign source found | Privacy-first browser-only chat | Implemented | `index.html`, `js/app.js`, `js/api.js`, `js/state.js`, `vercel.json` | Source and test review | TBD | TBD | Publish only if the claim uses qualified provider-storage language |
| N/A — source unavailable | N/A | N/A — no campaign source found | OpenRouter + Hugging Face direct-browser chat | Implemented | `js/api.js`, `js/providers/openrouter.js`, `js/providers/huggingface.js` | Source review; live-provider test where credentials are available | TBD | TBD | Publish without claiming provider retention or guaranteed availability |
| N/A — source unavailable | N/A | N/A — no campaign source found | Browser-local GGUF inference | Implemented, network-dependent | `js/local-ui.js`, `js/providers/wllama.js`, `js/providers/wllama-engine.js`, `js/providers/hf-gguf.mjs` | Unit tests and browser smoke test | TBD | TBD | Publish with disclosure that engine/model downloads use jsDelivr/Hugging Face |
| N/A — source unavailable | N/A | N/A — no campaign source found | Text-file attachments | Implemented | `index.html`, `js/app.js` | Source review and attachment tests | TBD | TBD | Publish with text-only and size-limit wording |
| N/A — source unavailable | N/A | N/A — no campaign source found | Side-by-side model comparison | Planned | No implemented feature; `AppState.compareMode` exists as reserved state | Confirm absence in UI/source | TBD | TBD | Do not publish as shipped |
| N/A — source unavailable | N/A | N/A — no campaign source found | Projects | Planned | No project implementation found | Confirm absence in UI/source | TBD | TBD | Do not publish as shipped |
| N/A — source unavailable | N/A | N/A — no campaign source found | Voice input/output | Planned | No microphone/voice implementation found | Confirm absence in UI/source | TBD | TBD | Do not publish as shipped |
| N/A — source unavailable | N/A | N/A — no campaign source found | Image attachments | Planned | Image only appears for export screenshot/PDF behavior; no message image attachment | Confirm absence in composer/source | TBD | TBD | Do not publish as shipped |
| N/A — source unavailable | N/A | N/A — no campaign source found | Prompt library | Planned | No prompt-library storage/manager found | Confirm absence in UI/source | TBD | TBD | Do not publish as shipped |
| N/A — source unavailable | N/A | N/A — no campaign source found | SaaS or account mode | Permanently excluded | `PRIVACY.md`, `docs/CHATWITHIT_PRODUCT_MASTER_SPEC.md` | Architecture/document review | TBD | TBD | Do not publish; reinforce no-account browser-first positioning |
