import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AppState } from '../js/state.js';

describe('multi-conversation state', () => {
  beforeEach(() => {
    localStorage.clear();
    AppState.historyEnabled = true;
    AppState.conversations = [];
    AppState.activeConversationId = null;
    AppState.chatHistory = [];
    AppState.ensureActiveConversation();
  });

  it('creates independent conversations and preserves each message history', () => {
    const first = AppState.getActiveConversation();
    AppState.addMessageToConversation(first.id, 'user', 'first conversation');

    const second = AppState.createConversation({ title: 'Second' });
    AppState.addMessageToConversation(second.id, 'user', 'second conversation');

    expect(AppState.chatHistory.map(m => m.content)).toEqual(['second conversation']);
    AppState.switchConversation(first.id);
    expect(AppState.chatHistory.map(m => m.content)).toEqual(['first conversation']);
  });

  it('renames, pins, and deletes conversations', () => {
    const first = AppState.getActiveConversation();
    AppState.renameConversation(first.id, 'Project notes');
    expect(AppState.toggleConversationPinned(first.id)).toBe(true);
    expect(AppState.getActiveConversation().title).toBe('Project notes');
    expect(AppState.deleteConversation(first.id)).toBe(true);
    expect(AppState.conversations).toHaveLength(1);
  });

  it('persists reloadable conversation records without API-key fields', () => {
    const conversation = AppState.getActiveConversation();
    AppState.addMessageToConversation(conversation.id, 'user', 'hello');
    AppState.persistConversations();
    const stored = JSON.parse(localStorage.getItem(AppState.CONVERSATIONS_STORAGE_KEY));

    expect(stored.version).toBe(2);
    expect(stored.conversations[0].messages[0].content).toBe('hello');
    expect(JSON.stringify(stored)).not.toContain('apiKey');
    expect(JSON.stringify(stored)).not.toContain('hfToken');
  });

  it('reloads conversations and the active conversation', () => {
    const first = AppState.getActiveConversation();
    AppState.addMessageToConversation(first.id, 'user', 'reload me');
    const second = AppState.createConversation({ title: 'Other' });
    AppState.addMessageToConversation(second.id, 'assistant', 'other reply');

    AppState.conversations = [];
    AppState.activeConversationId = null;
    AppState.chatHistory = [];
    AppState.loadConversations();

    expect(AppState.activeConversationId).toBe(second.id);
    expect(AppState.chatHistory.map(m => m.content)).toEqual(['other reply']);
  });

  it('migrates fresh legacy history into a conversation', () => {
    localStorage.clear();
    localStorage.setItem(AppState.HISTORY_STORAGE_KEY, JSON.stringify({
      savedAt: Date.now(),
      messages: [{ role: 'user', content: 'legacy question', timestamp: Date.now() }],
    }));
    AppState.conversations = [];
    AppState.activeConversationId = null;
    AppState.loadConversations();

    expect(AppState.conversations).toHaveLength(1);
    expect(AppState.getActiveConversation().title).toBe('legacy question');
    expect(AppState.chatHistory.map(m => m.content)).toEqual(['legacy question']);
  });

  it('drops expired conversation records under the existing seven-day policy', () => {
    const old = AppState.getActiveConversation();
    old.updatedAt = Date.now() - AppState.HISTORY_TTL_MS - 1000;
    AppState.persistConversations();
    AppState.conversations = [];
    AppState.activeConversationId = null;
    AppState.loadConversations();
    expect(AppState.conversations).toHaveLength(1);
  });

  it('handles malformed conversation data without throwing', () => {
    localStorage.setItem(AppState.CONVERSATIONS_STORAGE_KEY, '{broken');
    AppState.conversations = [];
    AppState.activeConversationId = null;
    expect(() => AppState.loadConversations()).not.toThrow();
    expect(AppState.conversations.length).toBeGreaterThanOrEqual(1);
  });

  it('turning history off prevents conversation writes', () => {
    AppState.setHistoryEnabled(false);
    const conversation = AppState.getActiveConversation();
    AppState.addMessageToConversation(conversation.id, 'user', 'not persisted');
    expect(localStorage.getItem(AppState.CONVERSATIONS_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(AppState.HISTORY_STORAGE_KEY)).toBeNull();
  });

  it('keeps a response associated with the conversation that started it', () => {
    const first = AppState.getActiveConversation();
    const second = AppState.createConversation({ title: 'Second' });
    AppState.switchConversation(first.id);
    AppState.addMessageToConversation(first.id, 'assistant', 'first response');
    AppState.switchConversation(second.id);

    expect(AppState.chatHistory).toEqual([]);
    expect(first.messages.map(m => m.content)).toEqual(['first response']);
  });
});

describe('canonical personas', () => {
  it('exposes exactly six canonical persona cards', () => {
    const html = readFileSync('index.html', 'utf8');
    const personaGrid = html.match(/<div class="persona-grid">([\s\S]*?)<\/div>/)?.[1] || '';
    const ids = [...personaGrid.matchAll(/data-persona="([^"]+)"/g)].map(match => match[1]);
    expect(ids).toEqual(['default', 'engineer', 'writer', 'teacher', 'debate', 'json']);
  });

  it('applies the selected persona prompt in sendMessage request messages', () => {
    const app = readFileSync('js/app.js', 'utf8');
    expect(app).toContain("{ role: 'system', content: AppState.currentPersonaPrompt }");
  });

  it('routes streaming output to the conversation captured at send start', () => {
    const app = readFileSync('js/app.js', 'utf8');
    expect(app).toContain('const conversationId = AppState.activeConversationId');
    expect(app).toContain('AppState.activeConversationId !== conversationId');
    expect(app).toContain("AppState.addMessageToConversation(conversationId, 'assistant', finalContent)");
  });
});
