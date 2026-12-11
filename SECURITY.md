# Security Policy

## Our Security Model

ChatWithIt is designed with privacy and security as core principles:

- **No ChatWithIt application backend** — the static app has no server that receives your data or proxies AI requests.
- **Keys in browser memory by default** — API keys are held in JavaScript memory for the current session and cleared after 30 minutes of inactivity or when the tab closes. The optional Profiles feature explicitly saves a raw key unencrypted in `localStorage` (`cwiProfiles`) until the profile is deleted.
- **Direct provider calls** — messages and credentials travel from your browser directly to OpenRouter or Hugging Face over HTTPS.
- **No ChatWithIt telemetry** — the app itself does not run analytics or tracking pixels.
- **CSP enforced** — Content Security Policy and related security headers are set in `vercel.json`.
- **MIT licensed** — the entire codebase is auditable.

### What is stored locally

| Data | Storage | Notes |
|------|---------|-------|
| API keys | Browser memory by default; optional raw Profile in `localStorage` (`cwiProfiles`) | Memory: 30-minute idle timeout or page unload; Profiles: until deleted |
| Theme / UI prefs | `localStorage` (`cwiState`, `cwi_theme`, `cwi_high_contrast`, `cwi_sidebar_collapsed`) | Non-sensitive preferences |
| Chat history | `localStorage` (`cwiChatHistory`) | Plain text, 7-day TTL, clearable |
| Local GGUF model registry | IndexedDB (`cwi-local-models`) | Metadata until deleted or site data is cleared |

Provider privacy policies still apply to any data you send to OpenRouter or Hugging Face.

---

## Supported Versions

| Version | Supported |
|---------|----------|
| Latest (`main`) | ✅ |
| Older forks | ❌ (please update) |

---

## Reporting a Vulnerability

Please **do not** report security vulnerabilities in public GitHub Issues.

Instead, use one of the following:

1. **GitHub Private Advisory** — [Report a vulnerability](https://github.com/researchsociety1999-hub/Chat-With-It/security/advisories/new) *(preferred)*
2. **Email** — contact the maintainer directly via the GitHub profile

Please include:
- A description of the vulnerability
- Steps to reproduce it
- Potential impact
- A suggested fix if you have one

You will receive a response within **72 hours**.

---

## Scope

In scope:
- XSS or injection vulnerabilities in the UI
- CSP bypass techniques
- API key leakage vectors
- Any mechanism that could expose user data to a third party

Out of scope:
- Issues with OpenRouter or Hugging Face's own security
- Self-hosted deployments where the user has modified the code
- Social engineering attacks
