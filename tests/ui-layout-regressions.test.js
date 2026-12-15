import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { App } from '../js/app.js';
import { AppState } from '../js/state.js';
import { UI } from '../js/ui.js';

describe('UI layout and interaction regressions', () => {
  beforeEach(() => {
    localStorage.clear();
    AppState.apiKey = '';
    AppState.hfToken = '';
    AppState.currentProvider = 'openrouter';
    AppState.selectedModel = 'none';
    AppState.allModels = [];
    AppState.chatHistory = [];
    App._sending = false;
  });

  it('sidebar cards do not squash vertically and conversations-card does not clip history-settings', () => {
    const layout = readFileSync('css/layout.css', 'utf8');
    const comp = readFileSync('css/components.css', 'utf8');
    expect(layout).toMatch(/\.sidebar\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/);
    expect(comp).not.toMatch(/\.conversations-card\s*\{[^}]*max-height:\s*42vh/);
    expect(comp).toMatch(/\.conversation-list\s*\{[^}]*overflow-y:\s*auto/);
    expect(comp).toMatch(/\.conversation-item\s*\{[^}]*flex-shrink:\s*0/);
  });

  it('collapsed sidebar includes Conversations section toggle and removes dead #lockBtn rule', () => {
    const html = readFileSync('index.html', 'utf8');
    const layout = readFileSync('css/layout.css', 'utf8');
    expect(html).toMatch(/id="conversationsTitle"[^>]*sidebar-section-toggle[^>]*data-icon="💬"/);
    expect(layout).not.toContain('#lockBtn');
  });

  it('model picker menu scrolls independently and profiles panel uses viewport-clamped fixed placement', () => {
    const comp = readFileSync('css/components.css', 'utf8');
    const profiles = readFileSync('css/profiles.css', 'utf8');
    const local = readFileSync('css/local.css', 'utf8');
    expect(comp).toMatch(/\.model-picker-list\s*\{[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/);
    expect(comp).toMatch(/\.model-picker-option\s*\{[^}]*flex-shrink:\s*0/);
    expect(profiles).toMatch(/#profilesPanel\s*\{[^}]*position:\s*fixed[^}]*overflow-y:\s*auto/);
    expect(local).toMatch(/\.hf-row\s*\{[^}]*flex-shrink:\s*0/);
  });

  it('checks authentication before selectedModel === none on send so unauthenticated users see auth guidance', async () => {
    document.body.innerHTML = '<textarea id="userInput">Hello</textarea>';
    window.DOMPurify = {};
    const toast = vi.spyOn(UI, 'toast').mockImplementation(() => {});
    await App.sendMessage();
    expect(toast).toHaveBeenCalledWith('Please authenticate first', 'warning');
  });

  it('aligns UI.updateContextBar() with estimateContext() even when cumulative tokens are zero', () => {
    document.body.innerHTML = '<span id="ctxInfo"></span><div id="ctxTrack"><div id="ctxBar"></div></div><textarea id="userInput"></textarea>';
    AppState.currentPersonaPrompt = 'A'.repeat(400);
    AppState.chatHistory = [{ role: 'user', content: 'B'.repeat(400) }];
    AppState.totalPromptTokens = 0;
    AppState.totalCompletionTokens = 0;
    AppState.modelContextMap['m'] = 1000;
    AppState.selectedModel = 'm';
    UI.updateContextBar();
    expect(document.getElementById('ctxInfo').textContent).toBe('20% of 1,000');
  });

  it('cooldown countdown preserves OpenRouter pricing tags in option labels', () => {
    AppState.currentProvider = 'openrouter';
    const text = App._formatModelOptionText({
      id: 'm1',
      name: 'Test Model',
      isFree: false,
      pricing: { prompt: 0.000001, completion: 0.000002 },
      uncensored: false,
    });
    expect(text).toContain('Test Model');
    expect(text).toContain('/M in');
    expect(text).toContain('/M out');
  });
});
