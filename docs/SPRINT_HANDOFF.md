# Sprint 02 Handoff

## Continuing Developer Checklist

1. Start on `feat/core-chat-workspace`; do not write directly to `main`.
2. Review `js/state.js` conversation storage and legacy migration.
3. Review `setupConversationListeners`, `renderConversationList`, `startNewConversation`, and `switchConversation` in `js/app.js`.
4. Preserve the `cwiChatHistory` compatibility key and seven-day TTL unless a reviewed storage change is approved.
5. Keep API keys out of conversation objects and provider credentials out of conversation exports.
6. Before changing personas, preserve the six canonical IDs and prompts.
7. Run `NODE_OPTIONS='--localstorage-file=/tmp/chatwithit-sprint02' npm test` and `npm run build`.

## Storage Keys

- `cwiConversations` — versioned conversation records.
- `cwiChatHistory` — compatibility mirror; legacy migration source.
- `cwiHistoryEnabled` — history persistence setting.

## Stop Before Sprint 03

- Verify conversation switching while a stream is active in a real browser.
- Verify mobile sidebar and composer behavior.
- Verify provider/model state restoration by switching conversations.
- Run live provider smoke tests only when credentials are available.
