# Decision: chat-history persistence

**Status:** decided and implemented — Option C (opt-out, on by default).
**Decided:** 2026-12-15, closing the documentation mismatch this file
previously tracked as a proposal.

## Decision

Chat history saving stays **on by default** with a visible opt-out:

- "History settings" in the sidebar (`index.html`) has a
  "Save history on this device" toggle and a "Clear all history" button.
- `AppState.setHistoryEnabled(false)` (`js/state.js`) persists the choice,
  stops all writes to `cwiChatHistory`, and clears what is already stored.
- Stored history keeps the 7-day TTL and remains plain, unencrypted
  `localStorage`; the settings note says so, including that people with
  access to the browser profile may read it.

## Rationale

- Convenience: conversations surviving a reload is expected chat behavior,
  and the data never leaves the device.
- Honesty over default-off: the privacy risk is local (shared device /
  browser profile), and it is mitigated by a discoverable toggle, clear-all,
  the short TTL, and plain disclosure — without silently discarding history
  for existing users (Option B's migration cost).
- Rejected: always-on with fixed wording (Option A — no user control) and
  session-only (Option D — weakest convenience for a local-first app).

## Consequences

- README, PRIVACY.md, and this file describe the toggle; the earlier
  "always saved / opt-out tracked as an open decision" wording is gone.
- Encrypted local history remains a possible future step
  (see `docs/decisions/app-lock.md`); it is not part of this decision.
