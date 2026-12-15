/**
 * Main Application Controller
 * Orchestrates state, UI, and API interactions.
 */

import { AppState } from './state.js';
import { UI } from './ui.js';
import { API, PROVIDERS, PARAM_TIERS } from './api.js';
import { gatedStream, syncGateFromModels, ModelGate } from './model-gate.js';
import { suggestFreeAlternative, inferIntent } from './providers/routing.mjs';
import { Utils } from './utils.js';
import { Profiles } from './profiles.js';
import DOMPurify from 'dompurify';

export const App = {
  _sending: false,
  _reqId: 0,
  _failedSend: false,
  _cooldownInterval: null,
  _scrollScheduled: false, // FIX Marcus: rAF scroll throttle flag
  _modelRefreshId: 0,

  async init() {
    try {
      AppState.init();
      AppState.applyTheme();
      AppState.applyHighContrast();
      UI.loadTheme();
      UI.loadSidebarState();

      // DOMPurify is bundled via npm — if the import failed the app cannot
      // safely render markdown, so disable chat and surface a banner.
      if (typeof DOMPurify === 'undefined' || !DOMPurify.sanitize) {
        UI.showSecurityBanner('⚠️ Security library (DOMPurify) failed to load — chat disabled. Please refresh the page.');
        const sendBtn = UI.el('sendBtn');
        if (sendBtn) sendBtn.disabled = true;
        console.error('DOMPurify not loaded — chat disabled for security.');
        return;
      }

      // FIX B2: keep window.DOMPurify in sync so sendMessage()'s guard works.
      // The bundle imports DOMPurify as an ES module; window.DOMPurify was never
      // assigned, so the guard in sendMessage() (checking window.DOMPurify) always
      // fired and disabled chat even though the library loaded fine.
      window.DOMPurify = DOMPurify;

      this.setupProviderListeners();
      this.syncModelCatalogControls();
      this.setupAuthListeners();
      this.buildParamFilter();
      this.setupModelListeners();
      this.setupChatListeners();
      this.setupConversationListeners();
      this.setupAttachListeners();
      // Load preferences
      UI.loadLowPowerMode();
      this.setupUIListeners();
      this.setupSearchListeners();
      this.setupExportListeners();
      this._setupBeforeUnload();
      this._setupKeyboardShortcuts();
      this._setupHighContrastToggle();

      // Phase 4: profiles panel is a module — init it directly
      if (typeof Profiles !== 'undefined' && typeof Profiles.init === 'function') {
        Profiles.init();
      }

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (!AppState.isAuthenticatedFor(AppState.currentProvider)) return;
        const stale = Date.now() - (AppState.lastModelFetch || 0) > 5 * 60 * 1000;
        if (stale) {
          AppState.lastModelFetch = Date.now();
          this.refreshModels();
        }
      });

      this.syncProviderUI(AppState.currentProvider);
      await this.refreshModels();
      this._restorePersonaCard();
      UI.initScrollBtn();

      // Start typing immediately where that is safe: pointer devices only, because focusing on a
      // phone would open the virtual keyboard over the empty state before the user has acted.
      if (window.matchMedia('(pointer: fine)').matches) UI.el('userInput')?.focus({ preventScroll: true });
      UI.updateWelcomeHint();

      // state.js is not allowed to import the UI (and a bare `UI` is not a global in a module),
      // so it emits events and the app layer turns them into UI.
      document.addEventListener('cwi:profile-activated', () => {
        this.syncProviderUI(AppState.currentProvider);
        this.refreshModels();
      });

      document.addEventListener('cwi:idle-timeout', () => {
        UI.setAuthState(false, 'Session expired — please re-authenticate');
        UI.toast('⏱ Session timed out. Please re-authenticate.', 'warning', 6000);
      });
      document.addEventListener('cwi:context-trimmed', (e) => {
        const dropped = e.detail?.dropped || 0;
        UI.toast(`ℹ️ ${dropped} old message${dropped > 1 ? 's' : ''} trimmed to fit context window.`, 'info', 5000);
      });

    } catch (error) {
      console.error('Init error:', error);
      UI.toast('Failed to initialise application', 'error');
    }
  },

  // FIX Marcus: rAF-throttled scroll — called per streaming token
  _scheduleScroll() {
    if (this._scrollScheduled) return;
    this._scrollScheduled = true;
    requestAnimationFrame(() => {
      const chat = UI.el('chatBody');
      if (chat) chat.scrollTop = chat.scrollHeight;
      this._scrollScheduled = false;
    });
  },

  buildParamFilter() {
    const sel = UI.el('paramFilter');
    if (!sel) return;
    sel.innerHTML = '';
    PARAM_TIERS.forEach(tier => {
      const opt = document.createElement('option');
      opt.value = tier.value;
      opt.textContent = tier.label;
      if (tier.value === AppState.paramFilter) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.addEventListener('change', (e) => {
      const previousModel = AppState.selectedModel;
      AppState.paramFilter = e.target.value;
      AppState.persistState();
      this.refreshModels(previousModel);
    });
  },

  syncProviderUI(provider = AppState.currentProvider) {
    const active = AppState.isValidProvider(provider) ? provider : 'openrouter';
    const isLocal = active === 'local';
    const isHF = active === 'huggingface';

    this.syncModelCatalogControls();

    document.querySelectorAll('.ptab').forEach(b => {
      const on = b.dataset.provider === active;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });

    ['apiKeyInput', 'authBtn', 'authHint', 'clearAuthBtn'].forEach(id => {
      UI.el(id)?.classList.toggle('hidden', isLocal);
    });
    document.querySelector('.profiles-wrapper')?.classList.toggle('hidden', isLocal);
    UI.el('localPanel')?.classList.toggle('hidden', !isLocal);
    const paramFilter = UI.el('paramFilter');
    if (paramFilter) paramFilter.hidden = isLocal;

    const input = UI.el('apiKeyInput');
    if (input) input.placeholder = isHF ? 'hf_…' : 'sk-or-…';

    const hint = UI.el('authHint');
    const hintLink = UI.el('authHintLink');
    if (hint && hint.childNodes[0]) {
      if (isHF) {
        hint.childNodes[0].textContent = 'Use your Hugging Face token (hf_…) — ';
        if (hintLink) { hintLink.textContent = 'Get token →'; hintLink.href = 'https://huggingface.co/settings/tokens'; }
      } else {
        hint.childNodes[0].textContent = 'Use your OpenRouter key (sk-or-…) — ';
        if (hintLink) { hintLink.textContent = 'Get key →'; hintLink.href = 'https://openrouter.ai/keys'; }
      }
    }

    const tierHint = UI.el('freeTierHint');
    if (tierHint && isLocal) {
      tierHint.hidden = false;
      tierHint.textContent = 'Prompts run on-device · engine/model downloads use external hosts · speed depends on your CPU';
    }

    if (isLocal) {
      UI.setAuthState(true, 'On-device · no key needed');
    } else {
      const isAuth = AppState.isAuthenticatedFor(active);
      const name = PROVIDERS[active]?.name || active;
      UI.setAuthState(isAuth, isAuth ? `${name} authenticated` : 'Not authenticated');
    }
    UI.updateDiagnostics(active, AppState.selectedModel);
  },

  setupProviderListeners() {
    document.querySelectorAll('.ptab').forEach(btn => {
      btn.addEventListener('click', () => {
        const provider = btn.dataset.provider;
        if (!AppState.isValidProvider(provider)) return;
        AppState.currentProvider = provider;
        AppState.persistState();
        AppState.saveActiveConversationState();
        this.syncProviderUI(provider);
        this.refreshModels();
        const label = PROVIDERS[provider]?.name || (provider === 'local' ? 'Local model' : provider);
        UI.toast(`Provider: ${label}`, 'info');
      });
    });
  },

  setupAuthListeners() {
    UI.el('authBtn').addEventListener('click', () => this.authenticate());
    UI.el('apiKeyInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.authenticate();
    });
    UI.el('clearAuthBtn').addEventListener('click', () => {
      if (AppState.currentProvider === 'openrouter') AppState.apiKey = '';
      else if (AppState.currentProvider === 'huggingface') AppState.hfToken = '';
      UI.el('apiKeyInput').value = '';
      UI.setAuthState(false, 'Not authenticated');
      this._clearSelectedModelUI('— authenticate first —');
      UI.toast('Authentication cleared', 'info');
    });
  },

  async authenticate() {
  try {
    const input = UI.el('apiKeyInput');
    const key = input?.value.trim();
    if (!Utils.isValidApiKey(key)) {
      UI.toast('Invalid API key format', 'error');
      if (input) input.focus();
      return;
    }
    if (AppState.currentProvider === 'openrouter') AppState.apiKey = key;
    else AppState.hfToken = key;
    input.value = '';
    // FIX B3: only flip to "Authenticated" after the provider actually accepts the
    // key. refreshModels() returns false when the /models fetch failed (bad key),
    // so a green "Authenticated" + silent curated fallback no longer happens.
    const ok = await this.refreshModels();
    if (!ok) throw new Error('Model list could not be loaded — check your API key.');
    UI.setAuthState(true, `${PROVIDERS[AppState.currentProvider].name} authenticated`);
    UI.toast('✅ Authenticated', 'success');
  } catch (err) {
    UI.toast(err.message === 'Model list could not be loaded — check your API key.'
      ? err.message
      : 'Authentication failed', 'error');
    UI.setAuthState(false, 'Authentication failed');
  }
},

  syncModelCatalogControls() {
    const openRouterActive = AppState.currentProvider === 'openrouter';
    const control = UI.el('paidModelsControl');
    const notice = UI.el('paidModelsNotice');
    const toggle = UI.el('showPaidModelsToggle');
    const tierHint = UI.el('freeTierHint');
    if (control) control.hidden = !openRouterActive;
    if (toggle) toggle.checked = AppState.showPaidModels;
    if (notice) notice.hidden = !openRouterActive || !AppState.showPaidModels;
    if (tierHint) {
      tierHint.hidden = !openRouterActive;
      if (openRouterActive) UI.updateRateLimitInfo(AppState.getRemainingRequests());
    }
  },

  _formatModelPriceTag(m) {
    if (AppState.currentProvider !== 'openrouter') return '';
    if (m.isFree) return ' · Free';
    if (m.pricing) {
      const fmt = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
      return ` · $${fmt.format(m.pricing.prompt * 1_000_000)}/M in · $${fmt.format(m.pricing.completion * 1_000_000)}/M out`;
    }
    return ' · Price unknown';
  },

  _formatModelOptionText(m) {
    const cooldownSecs = AppState.modelCooldownSecondsLeft(m.id);
    const cooldownTag  = cooldownSecs > 0 ? ` ⏳ ${cooldownSecs}s` : '';
    return m.name + this._formatModelPriceTag(m) + (m.uncensored ? ' 🔓' : '') + cooldownTag;
  },

  _formatModelMeta(model) {
    const ctxK = model.ctx ? `${(model.ctx / 1000).toFixed(0)}k ctx` : '';
    const priceInfo = AppState.currentProvider === 'openrouter'
      ? (model.isFree ? 'Free' : model.pricing ? 'Paid · price shown in list' : 'Price unknown · may be paid')
      : '';
    return [model.paramTier, ctxK, priceInfo, model.uncensored ? '🔓 uncensored' : ''].filter(Boolean).join(' · ');
  },

  _syncModelPickerButton(text, { loading = false, error = false, disabled = false } = {}) {
    const btn = UI.el('modelPickerBtn');
    const txt = UI.el('modelPickerText');
    if (txt) txt.textContent = text;
    if (btn) {
      btn.classList.toggle('loading', loading);
      btn.classList.toggle('error', error);
      btn.disabled = Boolean(disabled);
    }
  },

  _clearSelectedModelUI(placeholder = '— authenticate first —', { error = false, resetSelection = true } = {}) {
    const sel = UI.el('modelSelect');
    if (sel) {
      sel.classList.remove('loading');
      sel.classList.toggle('error', error);
      sel.innerHTML = `<option value="none" disabled selected>${placeholder}</option>`;
    }
    if (resetSelection) AppState.selectedModel = 'none';
    this._syncModelPickerButton(placeholder, { loading: false, error, disabled: true });
    const list = UI.el('modelPickerList');
    if (list) list.innerHTML = `<div class="model-picker-empty">${placeholder}</div>`;
    const meta = UI.el('modelMeta');
    if (meta) meta.textContent = '';
    const hint = UI.el('modelFilterHint');
    if (hint) hint.textContent = '';
    UI.updateModelLabel('No model selected');
    UI.updateModelCount(0, 0);
    UI.updateCostInfo(null);
    UI.updateDiagnostics(AppState.currentProvider, 'none');
  },

  _positionModelPickerMenu() {
    const btn = UI.el('modelPickerBtn');
    const menu = UI.el('modelPickerMenu');
    if (!btn || !menu) return;
    const anchorRect = btn.getBoundingClientRect();
    const width = Math.min(Math.max(anchorRect.width, 300), window.innerWidth - 24);
    menu.style.position = 'fixed';
    menu.style.margin = '0';
    menu.style.right = 'auto';
    menu.style.width = `${Math.round(width)}px`;
    const menuRect = menu.getBoundingClientRect();
    const menuH = menuRect.height || 340;
    let top = anchorRect.bottom + 6;
    if (top + menuH > window.innerHeight - 12) {
      top = Math.max(12, anchorRect.top - menuH - 6);
    }
    const left = Math.max(12, Math.min(anchorRect.left, window.innerWidth - width - 12));
    menu.style.top = `${Math.round(top)}px`;
    menu.style.left = `${Math.round(left)}px`;
  },

  setupModelListeners() {
    UI.el('modelSelect').addEventListener('change', (e) => {
      AppState.selectedModel = e.target.value;
      AppState.persistState();
      AppState.saveActiveConversationState();

      AppState.totalPromptTokens     = 0;
      AppState.totalCompletionTokens = 0;
      AppState.turnTokens            = [];
      UI.updateStats(0, 0);
      UI.updateContextBar();

      const model = AppState.allModels.find(m => m.id === AppState.selectedModel);
      if (model) {
        UI.el('modelMeta').textContent = this._formatModelMeta(model);
        UI.updateModelLabel(model.name);
        UI.updateCostInfo(API.estimateCost(model));
        UI.updateDiagnostics(AppState.currentProvider, model.id);
        AppState.modelContextMap[model.id] = model.ctx || 8192;
        this._syncModelPickerButton(this._formatModelOptionText(model));
      }
      const list = UI.el('modelPickerList');
      if (list) {
        list.querySelectorAll('.model-picker-option').forEach(opt => {
          opt.setAttribute('aria-selected', String(opt.dataset.value === AppState.selectedModel));
        });
      }
    });

    const pickerBtn = UI.el('modelPickerBtn');
    const pickerMenu = UI.el('modelPickerMenu');
    const pickerList = UI.el('modelPickerList');
    const pickerSearch = UI.el('modelPickerSearch');
    if (pickerBtn && pickerMenu && pickerList) {
      pickerMenu.addEventListener('toggle', (event) => {
        const isOpen = event.newState === 'open';
        pickerBtn.setAttribute('aria-expanded', String(isOpen));
        if (isOpen) {
          this._positionModelPickerMenu();
          const active = pickerList.querySelector('.model-picker-option[aria-selected="true"]');
          if (active && typeof active.scrollIntoView === 'function') {
            active.scrollIntoView({ block: 'nearest' });
          }
          if (pickerSearch && window.matchMedia('(pointer: fine)').matches) {
            pickerSearch.focus();
          }
        }
      });

      window.addEventListener('resize', () => {
        if (pickerMenu.matches(':popover-open')) this._positionModelPickerMenu();
      });

      pickerMenu.addEventListener('keydown', (e) => {
        const options = Array.from(pickerList.querySelectorAll('.model-picker-option'));
        if (!options.length) return;
        const idx = options.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          options[Math.min(options.length - 1, idx + 1)].focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (idx <= 0 && pickerSearch) pickerSearch.focus();
          else options[Math.max(0, idx - 1)].focus();
        } else if (e.key === 'Home') {
          e.preventDefault();
          options[0].focus();
        } else if (e.key === 'End') {
          e.preventDefault();
          options[options.length - 1].focus();
        } else if (e.key === 'Escape') {
          try { pickerMenu.hidePopover(); } catch (_) {}
          pickerBtn.focus();
        }
      });
    }

    const paidModelsToggle = UI.el('showPaidModelsToggle');
    if (paidModelsToggle) {
      paidModelsToggle.checked = AppState.showPaidModels;
      paidModelsToggle.addEventListener('change', () => {
        const previousModel = AppState.selectedModel;
        AppState.showPaidModels = paidModelsToggle.checked;
        AppState.persistState();
        this.syncModelCatalogControls();
        this.refreshModels(previousModel);
      });
    }
  },

  // FIX B3: returns true when models actually loaded, false otherwise (not
  // authenticated, empty, or fetch error). authenticate() gates its success
  // toast on this so a bad key can never look green.
  async refreshModels(restoreModelId) {
    const sel = UI.el('modelSelect');
    if (!sel) return false;
    const refreshId = ++this._modelRefreshId;
    if (!AppState.isAuthenticatedFor(AppState.currentProvider)) {
      this._clearSelectedModelUI('— authenticate first —');
      return false;
    }

    sel.classList.add('loading');
    sel.classList.remove('error');
    sel.innerHTML = '<option value="none" disabled selected>Loading…</option>';
    this._syncModelPickerButton('Loading…', { loading: true, error: false, disabled: true });

    try {
      const models = await API.fetchModels(AppState.currentProvider, AppState.paramFilter || 'all');
      if (refreshId !== this._modelRefreshId) return false;
      AppState.lastModelFetch = Date.now();
      // FIX Dev: single source of truth — no separate AppState-level _allModelsCache
      AppState.allModels = models;
      AppState.modelContextMap = {};
      models.forEach(m => { AppState.modelContextMap[m.id] = m.ctx || 8192; });
      if (AppState.currentProvider === 'openrouter') syncGateFromModels(models);

      sel.innerHTML = '';
      if (!models.length) {
        const isLocal = AppState.currentProvider === 'local';
        const emptyLabel = isLocal ? '— load a .gguf file —' : 'No free models for this filter';
        this._clearSelectedModelUI(emptyLabel, { error: !isLocal });
        return false;
      }

      UI.updateModelCount(models.length, models.length);
      this._renderModelOptions(models, sel);

      const preferred = restoreModelId || AppState.selectedModel;
      const found = preferred !== 'none' && models.find(m => m.id === preferred && !AppState.isModelOnCooldown(m.id));
      const preferredAny = preferred !== 'none' && models.find(m => m.id === preferred);
      const pick = found
        || models.find(m => !AppState.isModelOnCooldown(m.id))
        || preferredAny
        || models[0];

      sel.value = pick.id;
      AppState.selectedModel = pick.id;
      AppState.persistState();
      UI.updateModelLabel(pick.name);
      AppState.modelContextMap[pick.id] = pick.ctx || 8192;
      UI.el('modelMeta').textContent = this._formatModelMeta(pick);
      UI.updateCostInfo(API.estimateCost(pick));
      UI.updateDiagnostics(AppState.currentProvider, pick.id);
      sel.classList.remove('loading', 'error');
      this._syncModelPickerButton(this._formatModelOptionText(pick));
      const pickerList = UI.el('modelPickerList');
      if (pickerList) {
        pickerList.querySelectorAll('.model-picker-option').forEach(opt => {
          opt.setAttribute('aria-selected', String(opt.dataset.value === pick.id));
        });
      }
      return true;
    } catch (error) {
      if (refreshId !== this._modelRefreshId) return false;
      console.error('refreshModels error:', error);
      this._clearSelectedModelUI('Failed to load', { error: true, resetSelection: false });
      UI.toast(`Model load failed: ${error.message}`, 'error');
      return false;
    }
  },

  _renderModelOptions(models, sel) {
    // Badge kept for header/meta only — do not prepend OR/HF to dropdown labels
    sel.innerHTML = '';
    const hint = UI.el('modelFilterHint');
    const searchVal = (UI.el('searchInput')?.value || UI.el('modelPickerSearch')?.value || '').trim();
    // FIX Dev: use AppState.allModels directly
    const total = AppState.allModels.length;
    if (hint) {
      hint.textContent = (searchVal && models.length < total)
        ? `${models.length} of ${total} models shown`
        : '';
    }
    const pickerList = UI.el('modelPickerList');
    if (pickerList) pickerList.textContent = '';

    models.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = this._formatModelOptionText(m);
      if (m.id === AppState.selectedModel) opt.selected = true;
      sel.appendChild(opt);

      if (pickerList) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'model-picker-option';
        item.setAttribute('role', 'option');
        item.dataset.value = m.id;
        item.setAttribute('aria-selected', String(m.id === AppState.selectedModel));
        const title = document.createElement('span');
        title.className = 'model-picker-opt-title';
        const cooldownSecs = AppState.modelCooldownSecondsLeft(m.id);
        title.textContent = m.name + (m.uncensored ? ' 🔓' : '') + (cooldownSecs > 0 ? ` ⏳ ${cooldownSecs}s` : '');
        const meta = document.createElement('span');
        meta.className = 'model-picker-opt-meta';
        meta.textContent = this._formatModelMeta(m) || m.id;
        item.append(title, meta);
        item.addEventListener('click', () => {
          sel.value = m.id;
          sel.dispatchEvent(new Event('change'));
          try { UI.el('modelPickerMenu')?.hidePopover(); } catch (_) {}
          UI.el('modelPickerBtn')?.focus();
        });
        pickerList.appendChild(item);
      }
    });

    if (pickerList && !models.length) {
      const empty = document.createElement('div');
      empty.className = 'model-picker-empty';
      empty.textContent = 'No matching models';
      pickerList.appendChild(empty);
    }

    this._startCooldownCountdown(models, sel);
  },

  _startCooldownCountdown(models, sel) {
    if (!AppState.hasActiveCooldowns()) {
      if (this._cooldownInterval) {
        clearInterval(this._cooldownInterval);
        this._cooldownInterval = null;
      }
      return;
    }
    if (this._cooldownInterval) return;

    this._cooldownInterval = setInterval(() => {
      if (!AppState.hasActiveCooldowns()) {
        clearInterval(this._cooldownInterval);
        this._cooldownInterval = null;
        return;
      }
      Array.from(sel.options).forEach(opt => {
        const model = models.find(m => m.id === opt.value);
        if (!model) return;
        opt.textContent = this._formatModelOptionText(model);
      });
      const pickerList = UI.el('modelPickerList');
      if (pickerList) {
        pickerList.querySelectorAll('.model-picker-option').forEach(item => {
          const model = models.find(m => m.id === item.dataset.value);
          if (!model) return;
          const title = item.querySelector('.model-picker-opt-title');
          const secs = AppState.modelCooldownSecondsLeft(model.id);
          if (title) title.textContent = model.name + (model.uncensored ? ' 🔓' : '') + (secs > 0 ? ` ⏳ ${secs}s` : '');
        });
      }
      const active = models.find(m => m.id === AppState.selectedModel);
      if (active) this._syncModelPickerButton(this._formatModelOptionText(active));
    }, 1000);
  },

  setupConversationListeners() {
    const newBtn = UI.el('newConversationBtn');
    const search = UI.el('conversationSearch');
    const historyToggle = UI.el('historyEnabledToggle');
    const clearHistory = UI.el('clearHistoryBtn');

    if (historyToggle) {
      historyToggle.checked = AppState.historyEnabled;
      historyToggle.addEventListener('change', () => {
        AppState.setHistoryEnabled(historyToggle.checked);
        if (!historyToggle.checked) {
          AppState.clearAllHistory();
          UI.renderConversationHistory();
        }
        this.renderConversationList();
        UI.toast(historyToggle.checked ? 'Conversation history saving enabled' : 'Conversation history saving disabled', 'info');
      });
    }

    if (newBtn) {
      newBtn.addEventListener('click', () => this.startNewConversation());
    }

    if (search) {
      search.addEventListener('input', () => this.renderConversationList(search.value));
    }

    if (clearHistory) {
      clearHistory.addEventListener('click', () => {
        UI.confirmModal(
          'Clear all saved conversations and chat history from this device?',
          () => {
            AppState.clearAllHistory();
            UI.renderConversationHistory();
            this.renderConversationList();
            UI.toast('All conversation history cleared', 'info');
          },
          { confirmLabel: 'Clear all history', cancelLabel: 'Cancel' }
        );
      });
    }

    this.renderConversationList();
  },

  renderConversationList(query = '') {
    const list = UI.el('conversationList');
    if (!list) return;
    const needle = String(query || '').trim().toLowerCase();
    const conversations = AppState.conversations
      .slice()
      .filter(conversation => {
        if (!needle) return true;
        const messageText = (conversation.messages || []).map(m => m.content).join(' ');
        return `${conversation.title} ${messageText}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);

    list.innerHTML = '';
    if (!conversations.length) {
      const empty = document.createElement('div');
      empty.className = 'conversation-empty';
      empty.textContent = needle ? 'No matching conversations' : 'No saved conversations';
      list.appendChild(empty);
      return;
    }

    for (const conversation of conversations) {
      const item = document.createElement('div');
      item.className = 'conversation-item';
      item.setAttribute('role', 'listitem');
      if (conversation.id === AppState.activeConversationId) item.classList.add('active');

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'conversation-main';
      main.setAttribute('aria-current', conversation.id === AppState.activeConversationId ? 'true' : 'false');
      const title = document.createElement('span');
      title.className = 'conversation-title';
      title.textContent = conversation.pinned ? `📌 ${conversation.title}` : conversation.title;
      const meta = document.createElement('span');
      meta.className = 'conversation-meta';
      meta.textContent = `${conversation.messages.length} message${conversation.messages.length === 1 ? '' : 's'} · ${this.formatConversationTime(conversation.updatedAt)}`;
      main.append(title, meta);
      main.addEventListener('click', () => this.switchConversation(conversation.id));

      const actions = document.createElement('div');
      actions.className = 'conversation-actions';
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'conversation-action';
      pin.setAttribute('aria-label', conversation.pinned ? 'Unpin conversation' : 'Pin conversation');
      pin.title = conversation.pinned ? 'Unpin' : 'Pin';
      pin.textContent = conversation.pinned ? '●' : '○';
      pin.addEventListener('click', () => {
        AppState.toggleConversationPinned(conversation.id);
        this.renderConversationList(query);
      });
      const rename = document.createElement('button');
      rename.type = 'button';
      rename.className = 'conversation-action';
      rename.setAttribute('aria-label', `Rename ${conversation.title}`);
      rename.title = 'Rename';
      rename.textContent = '✎';
      rename.addEventListener('click', () => {
        UI.renameModal(conversation.title, titleValue => {
          AppState.renameConversation(conversation.id, titleValue);
          this.renderConversationList(query);
        });
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'conversation-action';
      remove.setAttribute('aria-label', `Delete ${conversation.title}`);
      remove.title = 'Delete';
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        UI.confirmModal(`Delete "${conversation.title}"?`, () => {
          AppState.deleteConversation(conversation.id);
          UI.renderConversationHistory();
          this.renderConversationList(query);
          UI.toast('Conversation deleted', 'info');
        }, { confirmLabel: 'Delete', cancelLabel: 'Cancel' });
      });
      actions.append(pin, rename, remove);
      item.append(main, actions);
      list.appendChild(item);
    }
  },

  formatConversationTime(timestamp) {
    const diff = Date.now() - timestamp;
    if (diff < 60 * 1000) return 'just now';
    if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)}h ago`;
    return new Date(timestamp).toLocaleDateString();
  },

  startNewConversation() {
    if (this._sending) {
      API.cancelRequest();
      this._sending = false;
      this._reqId++;
      UI.setSendButtonState(true);
      UI.setChatBusy(false);
      UI.removeTyping();
    }
    AppState.saveActiveConversationState();
    AppState.createConversation({ title: 'New conversation' });
    AppState.totalPromptTokens = 0;
    AppState.totalCompletionTokens = 0;
    AppState.turnTokens = [];
    AppState.chatExported = false;
    AppState.sessionStats.messageCount = 0;
    AppState.sessionStats.turnCount = 0;
    UI.hideUnsavedBanner();
    UI.renderConversationHistory();
    this.renderConversationList();
    UI.el('userInput')?.focus();
  },

  switchConversation(id) {
    if (!AppState.switchConversation(id)) return;
    AppState.totalPromptTokens = 0;
    AppState.totalCompletionTokens = 0;
    AppState.turnTokens = [];
    AppState.chatExported = false;
    UI.hideUnsavedBanner();
    UI.renderConversationHistory();
    this.renderConversationList();
    this.syncProviderUI(AppState.currentProvider);
    this._restorePersonaCard();
    this.refreshModels(AppState.selectedModel);
  },

  setupChatListeners() {
    const userInput = UI.el('userInput');

    userInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.sendMessage(); }
    });

    // FIX Marcus: debounce textarea resize to avoid forced reflow on every keystroke
    const resizeInput = Utils.debounce((el) => {
      el.style.height = 'auto';
      const cap = parseFloat(getComputedStyle(el).maxHeight) || 180; // CSS owns the cap
      el.style.height = Math.min(el.scrollHeight, cap) + 'px';
    }, 16);

    userInput.addEventListener('input', (e) => {
      UI.updateCharCount(e.target.value.length);
      resizeInput(e.target);
    });

    UI.el('sendBtn').addEventListener('click', () => this.sendMessage());

    UI.el('stopBtn').addEventListener('click', () => {
      if (!this._sending) return;
      API.cancelRequest();
      this._reqId++;
      this._sending = false;
      UI.setSendButtonState(true);
      UI.setChatBusy(false);
      UI.removeTyping();
      // Discard in-flight stream bubbles immediately (abort catch also cleans up).
      document.querySelectorAll('.msg-bubble.streaming').forEach((el) => UI.removeStreamBubble(el));
      // Product contract: Stop discards the partial answer; it is not saved to history.
      UI.toast('Generation stopped. Any partial response was discarded.', 'info');
      UI.announce('Generation stopped. Partial response discarded.');
      userInput.focus();
    });

    document.querySelectorAll('.persona-card').forEach(card => {
      const activate = () => {
        const prompt = card.dataset.prompt;
        if (!prompt) return;
        AppState.currentPersonaPrompt = prompt;
        AppState.persistState();
        AppState.saveActiveConversationState();
        // FIX Priya: update aria-pressed on all persona cards
        document.querySelectorAll('.persona-card').forEach(c => {
          c.classList.remove('active');
          c.setAttribute('aria-pressed', 'false');
        });
        card.classList.add('active');
        card.setAttribute('aria-pressed', 'true');
        const name = card.querySelector('strong')?.textContent || 'Persona';
        UI.setPersonaLabel(name);
        // FIX Sofia: insert a divider in chat when persona changes mid-conversation
        if (AppState.chatHistory.length > 0) {
          UI.appendDivider(`Persona changed to ${name}`);
        }
        UI.toast(`Persona: ${name}`, 'info');
        this._updateWelcomeChips(name);
      };
      card.addEventListener('click', activate); // real <button>: Enter/Space already fire click
    });

    document.querySelectorAll('.chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const userInput = UI.el('userInput');
        if (!userInput) return;
        const chipPersona = chip.dataset.persona;
        if (chipPersona) {
          const personaMap = {
            default: document.querySelector('.persona-card[data-persona="default"]'),
            engineer: document.querySelector('.persona-card[data-persona="engineer"]'),
            writer: document.querySelector('.persona-card[data-persona="writer"]'),
            teacher: document.querySelector('.persona-card[data-persona="teacher"]'),
            debate: document.querySelector('.persona-card[data-persona="debate"]'),
            json: document.querySelector('.persona-card[data-persona="json"]'),
          };
          const targetCard = personaMap[chipPersona];
          if (targetCard && !targetCard.classList.contains('active')) {
            targetCard.click();
          }
        }
        userInput.value = chip.textContent.trim();
        UI.updateCharCount(userInput.value.length);
        userInput.focus();
        this.sendMessage();
      });
    });
  },

  _updateWelcomeChips(personaName) {
    const chipSets = {
      'Default': [
        'Explain quantum entanglement simply',
        'Write a Python web scraper',
        'Summarise this in 3 bullet points',
        'What are the pros and cons of microservices?',
      ],
      'Engineer': [
        'Review this function for edge cases',
        'What design pattern fits this problem?',
        'Spot the bug in this code',
        'How would you refactor this class?',
      ],
      'Teacher': [
        'Walk me through recursion step by step',
        'Explain Big O notation with examples',
        'How does gradient descent work?',
        'Quiz me on JavaScript closures',
      ],
      'Writer': [
        'Write a noir opening paragraph',
        'Give me a plot twist for my story',
        'Describe a futuristic city in 3 sentences',
        'Write dialogue between two rivals',
      ],
      'Debate': [
        'Steelman the opposing argument',
        'Find the weakest point in this position',
        'How do I rebut "slippery slope"?',
        'Give me the strongest counter-argument',
      ],
      'JSON': [
        'Return a JSON object describing this task',
        'Convert this text into a JSON array',
        'Produce a JSON schema for a user profile',
        'Return valid JSON only',
      ],
    };
    const chips = document.querySelectorAll('.chip');
    const prompts = chipSets[personaName];
    if (!prompts || !chips.length) return;
    chips.forEach((chip, i) => {
      if (prompts[i]) chip.textContent = prompts[i];
    });
  },

  _estimateMessagesTokens(messages) {
    return messages.reduce((sum, m) => sum + Math.ceil((m.content || '').length / 4), 0);
  },

  async sendMessage(options = {}) {
    // FIX Zara/Dev: guard against DOMPurify not loaded
    if (!window.DOMPurify) {
      UI.toast('Security library missing. Chat disabled.', 'error');
      return;
    }

    if (this._sending) return;
    const { isRetry = false } = options;
    if (!AppState.activeConversationId) AppState.ensureActiveConversation();

    const userInput = UI.el('userInput');
    const typed = userInput?.value.trim() || '';
    const text = this._buildMessageWithAttachments(typed);
    if (!text) return;
    const conversationId = AppState.activeConversationId;

    if (!AppState.isAuthenticatedFor(AppState.currentProvider)) {
      UI.toast('Please authenticate first', 'warning');
      return;
    }

    if (AppState.selectedModel === 'none') {
      if (AppState.currentProvider === 'local') {
        UI.toast('Load a .gguf model in the Local panel first', 'warning');
      } else {
        UI.toast('Please select a model first', 'warning');
      }
      return;
    }

    // Free-only guard: never send to a model that is not in the current free list.
    if (AppState.allModels?.length && !AppState.allModels.some(m => m.id === AppState.selectedModel)) {
      UI.toast('That model is not in the free list. Please pick one from the model menu.', 'warning');
      return;
    }

    // FIX S: retries bypass the rate-limit bucket — they are re-attempts,
    // not new requests, and should not consume an additional slot.
    // Record only after a successful stream so a failed first send does not
    // burn the local UX bucket (OpenRouter's own limits still apply).
    if (!isRetry) {
      const rateCheck = AppState.canMakeRequest();
      if (!rateCheck.allowed) {
        UI.toast(`Local send throttle — try again in ${Math.ceil(rateCheck.retryAfterMs / 1000)}s`, 'warning');
        return;
      }
    }

    // Explicit retry clears the gate negative-cache for this model.
    if (isRetry && AppState.selectedModel) {
      ModelGate.clearUnavailable(AppState.selectedModel);
    }

    // Retrying a FAILED send re-uses the user message already in history/UI instead of duplicating it.
    const lastMsg = AppState.chatHistory[AppState.chatHistory.length - 1];
    const resendingFailed = isRetry && this._failedSend && lastMsg?.role === 'user' && lastMsg.content === text;
    this._failedSend = false;
    const history = resendingFailed ? AppState.chatHistory.slice(0, -1) : AppState.chatHistory;

    const rawMessages = [
      { role: 'system', content: AppState.currentPersonaPrompt },
      ...history.map(m => ({ role: m.role, content: m.content })),
      { role: 'user', content: text },
    ];
    const messages = AppState.trimHistoryToFitContext(rawMessages);
    const sentContextUsage = this._estimateMessagesTokens(messages) / AppState.getContextLimit();

    this._lastUserText = text;
    UI.removeRetryButton();
    if (!resendingFailed) AppState.addMessageToConversation(conversationId, 'user', text);
    AppState.attachedFiles = [];
    this._renderAttachments();
    userInput.value = '';
    userInput.style.height = 'auto';
    UI.updateCharCount(0);
    UI.showChat();
    if (!resendingFailed) UI.appendMessage('user', text);
    UI.setSendButtonState(false);
    if (AppState.activeConversationId === conversationId) UI.showTyping();
    UI.updateLiveUsage({ completionTokens: 0, streaming: true });
    UI.hideUnsavedBanner();
    this._sending = true;

    let streamBubble = null;
    let fullContent  = '';
    let firstToken   = true;

    // Request token: a Stop followed by a quick new Send must not let the OLD request's
    // cleanup clobber the NEW request's state (typing indicator, busy flag, Send button).
    const reqId = ++this._reqId;
    const isCurrent = () => reqId === this._reqId;
    UI.setChatBusy(true);
    if (document.activeElement === UI.el('sendBtn')) userInput.focus();

    API.createAbortController();

    try {
      // FIX: wire Utils.retryWithBackoff for transient network errors (not auth/rate-limit errors).
      // We define the streaming call as a thunk and wrap it — on a genuine network drop it will
      // retry up to 2 times with exponential backoff before surfacing the error to the user.
      const doStream = () => gatedStream({
        provider: AppState.currentProvider,
        modelId: AppState.selectedModel,
        messages,
        onToken: (delta) => {
          if (AppState.activeConversationId !== conversationId) return;
          if (firstToken) {
            UI.removeTyping();
            streamBubble = UI.createStreamBubble();
            firstToken = false;
          }
          fullContent += delta;
          UI.appendStreamToken(streamBubble, delta);
          UI.updateLiveUsage({ completionTokens: Math.max(1, Math.ceil(fullContent.length / 4)), streaming: true });
          // FIX Marcus: throttled rAF scroll instead of direct scrollTop
          this._scheduleScroll();
        },
        options: AppState.generationControlsEnabled
          ? { temperature: AppState.temperature, maxTokens: AppState.maxTokens }
          : {},
      });

      // Only retry on transient network failures — propagate API error codes immediately.
      const response = await Utils.retryWithBackoff(
        doStream,
        2,    // max retries
        800,  // base delay ms
        (err) => !err.code   // only retry when there is no structured error code
      ).catch(err => { throw err; });

      if (streamBubble) {
        if (AppState.activeConversationId === conversationId) UI.finaliseStreamBubble(streamBubble, fullContent);
      } else {
        UI.removeTyping();
        const content = response?.choices?.[0]?.message?.content || '';
        fullContent = content;
        if (fullContent && AppState.activeConversationId === conversationId) UI.appendMessage('assistant', fullContent);
      }

      const finalContent = fullContent || response?.choices?.[0]?.message?.content || '';
      if (finalContent) {
        if (!isRetry) AppState.recordRequest();
        AppState.addMessageToConversation(conversationId, 'assistant', finalContent);
        const { promptTokens, completionTokens, estimated } = API.extractTokenUsage(response);
        AppState.updateTokens(promptTokens, completionTokens);
        UI.updateStats(AppState.totalPromptTokens, AppState.totalCompletionTokens);
        UI.updateLiveUsage({ promptTokens, completionTokens, estimated });
        UI.updateContextBar();
        UI.updateCostInfo(API.estimateCost(
          AppState.allModels.find(m => m.id === AppState.selectedModel)
        ));
        if (sentContextUsage > 0.9) {
          UI.toast('⚠️ Context nearly full (>90%). Consider exporting and starting a new chat.', 'warning', 7000);
        }
        UI.updateRateLimitInfo(AppState.getRemainingRequests());
        UI.updateDiagnostics(AppState.currentProvider, AppState.selectedModel);
        UI.addRetryButton(() => this._retryLastMessage());
        UI.maybeShowUnsavedBanner(() => this.exportChat('md'));
      }

    } catch (error) {
      if (isCurrent()) UI.removeTyping();
      if (streamBubble) UI.removeStreamBubble(streamBubble);

      if (error.code === 'ABORTED') {
        // User pressed Stop; the Stop handler already told them. Nothing more to show.
      } else if (error.code === 'UPSTREAM_RATE_LIMIT') {
        AppState.setModelCooldown(AppState.selectedModel, 60000);
        this._renderModelOptions(AppState.allModels, UI.el('modelSelect'));
        const intent = inferIntent(text);
        const alt = suggestFreeAlternative(AppState.allModels, AppState.selectedModel, {
          intent,
          isUsable: (id) => !AppState.isModelOnCooldown(id),
        });
        const altHint = alt ? ` Try another free model: ${alt.name}` : ' Wait ~60s or pick another free model.';
        const msg = (error.message || 'This free model is temporarily overloaded.') + altHint;
        UI.toast(msg, 'warning', 8000);
        if (isCurrent()) this._failedSend = true;
        if (isCurrent()) UI.showSendError({
          message: msg,
          onRetry: () => this._retryLastMessage(),
          suggestion: alt ? { label: alt.name, onUse: () => this._useModel(alt.id) } : null,
        });
      } else if (error.code === 'RATE_LIMIT') {
        const msg = error.message || 'OpenRouter free-tier rate limit — wait and retry, or try another free model.';
        const alt = suggestFreeAlternative(AppState.allModels, AppState.selectedModel, {
          isUsable: (id) => !AppState.isModelOnCooldown(id),
        });
        UI.toast(msg, 'warning', 8000);
        if (isCurrent()) this._failedSend = true;
        if (isCurrent()) UI.showSendError({
          message: msg,
          onRetry: () => this._retryLastMessage(),
          suggestion: alt ? { label: alt.name, onUse: () => this._useModel(alt.id) } : null,
        });
      } else if (error.code === 'AUTH') {
        AppState.apiKey  = '';
        AppState.hfToken = '';
        UI.setAuthState(false, 'Authentication failed');
        UI.toast(error.message || 'Authentication error — please re-enter your API key', 'error');
        const input = UI.el('apiKeyInput');
        if (input) { input.value = ''; input.focus(); }
      } else if (['MODEL_NOT_FREE', 'MODEL_MISSING', 'MODEL_UNAVAILABLE'].includes(error.code)) {
        // A privacy/data-policy block is an account setting: no model switch, no list refresh.
        const blocked = error.code === 'MODEL_UNAVAILABLE' || error.kind === 'POLICY_BLOCKED';
        const msg = blocked
          ? (error.code === 'MODEL_UNAVAILABLE' ? error.message : 'OpenRouter blocked this free model because of your OpenRouter privacy settings. In OpenRouter, open Settings → Privacy and allow free models, or choose a paid model.')
          : 'This free model is not available right now.';
        // Ask first: only a model that is in the current free list can be suggested, and only a click switches.
        let alt = blocked ? null : AppState.allModels.find(m => m.id === error.replacement && m.id !== AppState.selectedModel);
        if (!blocked && !alt) {
          alt = suggestFreeAlternative(AppState.allModels, AppState.selectedModel, {
            intent: inferIntent(text),
            isUsable: (id) => !AppState.isModelOnCooldown(id),
          });
        }
        if (isCurrent()) this._failedSend = true;
        UI.toast(msg, 'error', 6000);
        if (isCurrent()) UI.showSendError({
          message: msg,
          onRetry: () => this._retryLastMessage(),
          suggestion: alt ? { label: alt.name, onUse: () => this._useModel(alt.id) } : null,
        });
        if (!blocked) await this.refreshModels();
      } else {
        if (isCurrent()) this._failedSend = true;
        const msg = error.message || 'Request failed — please try again';
        UI.toast(msg, 'error');
        if (isCurrent()) UI.showSendError({ message: msg, onRetry: () => this._retryLastMessage() });
      }
    } finally {
      if (isCurrent()) {
        this._sending = false;
        UI.setSendButtonState(true);
        UI.setChatBusy(false);
      }
    }
  },

  // Switch model through the same path as the dropdown, then resend the failed message.
  _useModel(id) {
    const sel = UI.el('modelSelect');
    if (!sel || !AppState.allModels.some(m => m.id === id)) return;
    sel.value = id;
    sel.dispatchEvent(new Event('change'));
    this._retryLastMessage();
  },

  _retryLastMessage() {
    if (!this._lastUserText || this._sending) return;
    const userInput = UI.el('userInput');
    if (userInput) userInput.value = this._lastUserText;
    const saved = this._lastUserText;
    this.sendMessage({ isRetry: true });
    if (!this._lastUserText) this._lastUserText = saved;
  },

  setupUIListeners() {
    const modal     = UI.el('shortcuts-modal');
    const themeMenu = UI.el('theme-menu');

    UI.el('statsBtn').addEventListener('click', () => UI.toggleStats());
    UI.el('rp-close').addEventListener('click', () => UI.closeStats({ restoreFocus: true }));
    UI.el('moreBtn')?.addEventListener('click', () => UI.toggleActionTray());
    UI.el('sidebarClose')?.addEventListener('click', () => {
      if (UI.el('sidebar')?.classList.contains('open')) UI.toggleSidebar();
    });
    UI.bindPopover(UI.el('export-menu'), UI.el('exportBtn'));
    UI.bindPopover(themeMenu, UI.el('themeBtn'));
    UI.bindVisualViewport();

    // FIX Sofia/Zara: replaced native confirm() with accessible modal
    UI.el('clearBtn').addEventListener('click', () => {
      UI.closeActionTray({ restoreFocus: true });
      const doClear = () => {
        UI.clearChat();
        UI.hideUnsavedBanner();
        UI.toast('Chat cleared', 'info');
      };
      if (AppState.chatHistory.length && !AppState.chatExported) {
        UI.confirmModal('Clear this conversation? It has not been exported.', doClear, { confirmLabel: 'Clear chat' });
      } else {
        doClear();
      }
    });

    const resetBtn = UI.el('resetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        UI.closeActionTray({ restoreFocus: true });
        UI.confirmModal('Reset session (API key, model and chat)?', () => {
          AppState.reset();
          UI.clearChat();
          UI.hideUnsavedBanner();
          const input = UI.el('apiKeyInput');
          if (input) input.value = '';
          UI.setAuthState(false, 'Not authenticated');
          const sel = UI.el('modelSelect');
          if (sel) sel.innerHTML = '<option value="none" disabled selected>— authenticate first —</option>';
          UI.updateModelLabel('No model selected');
          UI.toast('Session reset', 'info');
        }, { confirmLabel: 'Reset session' });
      });
    }

    UI.el('shortcutsBtn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (modal && !modal.open) modal.showModal();
    });
    // Keep gen toggle from expanding/collapsing the <details> card.
    UI.el('genControlsToggle')?.closest('.gen-toggle')?.addEventListener('click', (e) => {
      e.stopPropagation();
    });
    UI.el('shortcutsClose')?.addEventListener('click', () => {
      if (modal) modal.close();
    });
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) modal.close();
    });

    const sidebarToggle = UI.el('sidebarToggle');
    sidebarToggle?.setAttribute('aria-pressed', 'false');
    sidebarToggle?.addEventListener('click', () => UI.toggleSidebar());
    UI.el('mobileOverlay')?.addEventListener('click', () => {
      if (UI.el('sidebar')?.classList.contains('open')) UI.toggleSidebar();
      UI.closeStats({ restoreFocus: true });
      UI.closeActionTray({ restoreFocus: true });
    });

    document.querySelectorAll('.sidebar-section-toggle, details.sidebar-advanced > summary').forEach(sectionToggle => {
      sectionToggle.addEventListener('click', (e) => {
        if (!window.matchMedia('(min-width: 769px)').matches || !document.body.classList.contains('sidebar-collapsed')) return;
        const details = sectionToggle.closest('details.sidebar-advanced');
        if (details && sectionToggle.tagName === 'SUMMARY') {
          e.preventDefault();
          details.open = true;
        }
        document.body.classList.remove('sidebar-collapsed');
        try { localStorage.setItem('cwi_sidebar_collapsed', 'false'); } catch (_) {}
        sectionToggle.closest('.card')?.querySelector('input, select, textarea, button:not(.sidebar-section-toggle), [tabindex="0"]')?.focus();
        sidebarToggle?.setAttribute('aria-pressed', 'false');
      });
    });

    let wasPhone = window.matchMedia('(max-width: 768px)').matches;
    let wasMobile = window.matchMedia('(max-width: 1100px)').matches;
    window.addEventListener('resize', () => {
      const isPhone = window.matchMedia('(max-width: 768px)').matches;
      const isMobile = window.matchMedia('(max-width: 1100px)').matches;
      if (wasPhone && !isPhone) {
        UI.el('sidebar')?.classList.remove('open');
        document.body.classList.remove('sidebar-open');
        AppState.sidebarOpen = false;
        sidebarToggle?.setAttribute('aria-expanded', 'false');
        UI.loadSidebarState();
      } else if (!wasPhone && isPhone) {
        document.body.classList.remove('sidebar-collapsed');
        sidebarToggle?.setAttribute('aria-pressed', 'false');
      }
      if (!wasMobile && isMobile) {
        document.body.classList.remove('stats-open');
        UI.el('rightPanel')?.classList.remove('open');
        UI.el('statsBtn')?.setAttribute('aria-expanded', 'false');
      }
      if (wasMobile && !isMobile) {
        UI.closeActionTray();
        UI.loadSidebarState();
      }
      wasPhone = isPhone;
      wasMobile = isMobile;
      UI.syncMobileOverlay();
    });

    themeMenu?.querySelectorAll('.theme-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        const theme = opt.dataset.theme;
        AppState.setTheme(theme);
        UI.setTheme(theme);
        try { themeMenu.hidePopover(); } catch (e) {}
        UI.toast(`Theme: ${opt.textContent.trim()}`, 'info');
      });
    });

    const tempSlider = UI.el('tempSlider');
    const tempVal    = UI.el('tempVal');
    const maxSlider  = UI.el('maxTokensSlider');
    const maxVal     = UI.el('maxTokensVal');
    const genToggle  = UI.el('genControlsToggle');
    const genPanel   = UI.el('genControlsPanel');
    const genHint    = UI.el('genControlsOffHint');
    const genLabel   = genToggle?.closest('.gen-toggle')?.querySelector('.gen-toggle-label');

    const syncGenControlsUI = () => {
      const on = !!AppState.generationControlsEnabled;
      if (genToggle) genToggle.checked = on;
      if (genPanel) genPanel.classList.toggle('hidden', !on);
      if (genHint) genHint.classList.toggle('hidden', on);
      if (genLabel) genLabel.textContent = on ? 'On' : 'Off';
      if (tempSlider) tempSlider.disabled = !on;
      if (maxSlider) maxSlider.disabled = !on;
    };

    if (tempSlider) {
      tempSlider.value = AppState.temperature;
      if (tempVal) tempVal.textContent = AppState.temperature.toFixed(1);
      tempSlider.addEventListener('input', (e) => {
        AppState.temperature = parseFloat(e.target.value);
        if (tempVal) tempVal.textContent = AppState.temperature.toFixed(1);
        AppState.persistState();
      });
    }

    if (maxSlider) {
      maxSlider.value = AppState.maxTokens;
      if (maxVal) maxVal.textContent = AppState.maxTokens.toLocaleString();
      maxSlider.addEventListener('input', (e) => {
        AppState.maxTokens = parseInt(e.target.value, 10);
        if (maxVal) maxVal.textContent = AppState.maxTokens.toLocaleString();
        AppState.persistState();
      });
    }

    if (genToggle) {
      genToggle.addEventListener('change', () => {
        AppState.generationControlsEnabled = genToggle.checked;
        AppState.persistState();
        syncGenControlsUI();
      });
    }
    syncGenControlsUI();

    const lowPowerToggle = UI.el('lowPowerToggle');
    if (lowPowerToggle) {
      lowPowerToggle.addEventListener('change', () => {
        const on = lowPowerToggle.checked;
        try { localStorage.setItem('cwi_low_power', on ? 'true' : 'false'); } catch (e) {}
        UI.setLowPowerAttribute(on);
        const lbl = UI.el('lowPowerLabel');
        if (lbl) lbl.textContent = on ? 'On' : 'Off';
      });
    }

    // FIX R: single consolidated Escape handler — no duplicate listeners
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (UI._isPhone() && UI.el('sidebar')?.classList.contains('open')) {
        UI.toggleSidebar();
        return;
      }
      if (document.body.classList.contains('stats-open')) {
        UI.closeStats({ restoreFocus: true });
        return;
      }
      if (document.body.classList.contains('actions-open')) UI.closeActionTray({ restoreFocus: true });
    });

    // Popovers natively handle closing when clicking outside
  },

  setupSearchListeners() {
    const searchInput = UI.el('searchInput');
    const pickerSearch = UI.el('modelPickerSearch');
    if (!searchInput && !pickerSearch) return;

    const doSearch = Utils.debounce((query) => {
      const sel    = UI.el('modelSelect');
      // FIX Dev: use AppState.allModels directly
      const models = AppState.allModels;
      if (!models?.length || !sel) return;

      const q = query.trim().toLowerCase();
      const filtered = q
        ? models.filter(m => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q))
        : models;

      UI.updateModelCount(filtered.length, models.length);
      this._renderModelOptions(filtered, sel);

      if (filtered.find(m => m.id === AppState.selectedModel)) {
        sel.value = AppState.selectedModel;
      }
    }, 150);

    const onSearchChange = (source, target) => (e) => {
      if (target && target.value !== e.target.value) target.value = e.target.value;
      doSearch(e.target.value);
    };

    if (searchInput) {
      searchInput.addEventListener('input', onSearchChange(searchInput, pickerSearch));
      searchInput.addEventListener('search', onSearchChange(searchInput, pickerSearch));
    }
    if (pickerSearch) {
      pickerSearch.addEventListener('input', onSearchChange(pickerSearch, searchInput));
      pickerSearch.addEventListener('search', onSearchChange(pickerSearch, searchInput));
    }
  },

  setupExportListeners() {
    const exportBtn  = UI.el('exportBtn');
    const exportMenu = UI.el('export-menu');

    const closeExport = () => {
      try { exportMenu?.hidePopover(); } catch(e) {}
    };

    UI.el('exportMd')?.addEventListener('click',   () => { this.exportChat('md');   closeExport(); });
    UI.el('exportJson')?.addEventListener('click',  () => { this.exportChat('json'); closeExport(); });
    UI.el('exportTxt')?.addEventListener('click',   () => { this.exportChat('txt');  closeExport(); });
    UI.el('exportCopy')?.addEventListener('click',  () => { this.exportChat('copy'); closeExport(); });
    // Phase 4: PDF export
    UI.el('exportPdf')?.addEventListener('click',   () => { this.exportChat('pdf'); closeExport(); });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        this.exportChat('md');
      }
    });
  },

  exportChat(format) {
    return this._exportChat(format);
  },

  _exportChat(format) {
    if (!AppState.chatHistory.length) {
      UI.toast('Nothing to export', 'info');
      return;
    }
    const ts   = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const base = `chatwithit-${ts}`;

    try {
      if (format === 'json') {
        const data = JSON.stringify({
          exported:   new Date().toISOString(),
          provider:   AppState.currentProvider,
          model:      AppState.selectedModel,
          promptTokens:     AppState.totalPromptTokens,
          completionTokens: AppState.totalCompletionTokens,
          totalTokens:      AppState.totalPromptTokens + AppState.totalCompletionTokens,
          turns:      AppState.sessionStats.turnCount,
          messages:   AppState.chatHistory,
        }, null, 2);
        Utils.downloadAsFile(`${base}.json`, data, 'application/json');

      } else if (format === 'txt') {
        const lines = AppState.chatHistory.map(m =>
          `[${m.role.toUpperCase()}] ${new Date(m.timestamp).toLocaleTimeString()}\n${m.content}`
        );
        Utils.downloadAsFile(`${base}.txt`, lines.join('\n\n---\n\n'), 'text/plain');

      } else if (format === 'copy') {
        const md = AppState.chatHistory.map(m =>
          `**${m.role === 'user' ? 'You' : 'Assistant'}:** ${m.content}`
        ).join('\n\n---\n\n');
        navigator.clipboard.writeText(md)
          .then(() => UI.toast('📋 Copied to clipboard', 'success'))
          .catch(() => UI.toast('Clipboard copy failed', 'error'));
        AppState.chatExported = true;
        UI.hideUnsavedBanner();
        return;

      } else if (format === 'pdf') {
        this._exportPdf(base);
        return;

      } else {
        const header = [
          `# ChatWithIt Export`,
          `**Date:** ${new Date().toLocaleString()}`,
          `**Provider:** ${AppState.currentProvider}`,
          `**Model:** ${AppState.selectedModel}`,
          `**Tokens:** ${AppState.totalPromptTokens + AppState.totalCompletionTokens} total (${AppState.totalPromptTokens} prompt + ${AppState.totalCompletionTokens} completion)`,
          `**Turns:** ${AppState.sessionStats.turnCount}`,
          '',
          '---',
          '',
        ].join('\n');
        const body = AppState.chatHistory.map(m =>
          `### ${m.role === 'user' ? '👤 You' : '🤖 Assistant'} \`${new Date(m.timestamp).toLocaleTimeString()}\`\n\n${m.content}`
        ).join('\n\n---\n\n');
        Utils.downloadAsFile(`${base}.md`, header + body, 'text/markdown');
      }

      AppState.chatExported = true;
      UI.hideUnsavedBanner();
      UI.toast(`✅ Exported as ${format.toUpperCase()}`, 'success');
    } catch (err) {
      console.error('Export error:', err);
      UI.toast(`Export failed: ${err.message || 'unknown error'}`, 'error', 5000);
    }
  },

  /**
   * Phase 4: PDF export via html2canvas + jsPDF.
   * Renders the chat messages area to canvas, then saves as a PDF with a header.
   */
  async _exportPdf(base) {
    try {
      const { default: html2canvas } = await import('html2canvas');
      const { jsPDF } = await import('jspdf');

      const chat = UI.el('chatBody');
      if (!chat) { UI.toast('Nothing to export', 'info'); return; }

      UI.toast('Rendering PDF…', 'info', 2000);

      const canvas = await html2canvas(chat, {
        backgroundColor: getComputedStyle(document.body).backgroundColor || '#ffffff',
        scale: 2,
        useCORS: true,
        logging: false,
      });

      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 24;
      const headerH = 56;

      // ── Header ────────────────────────────────────────────────────────────
      const title = AppState.chatHistory[0]?.content?.slice(0, 60) || 'ChatWithIt Conversation';
      const modelName = (AppState.allModels.find(m => m.id === AppState.selectedModel)?.name) || AppState.selectedModel || 'unknown';
      const dateStr = new Date().toLocaleString();

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(14);
      pdf.text('ChatWithIt Export', margin, margin + 4);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.setTextColor(90);
      pdf.text(`Title: ${title}`, margin, margin + 20);
      pdf.text(`Model: ${modelName}`, margin, margin + 32);
      pdf.text(`Date: ${dateStr}`, margin, margin + 44);
      pdf.setTextColor(0);

      // divider line
      pdf.setDrawColor(200);
      pdf.line(margin, margin + headerH - 8, pageW - margin, margin + headerH - 8);

      // ── Image (chat screenshot) ─────────────────────────────────────────────
      const imgW = pageW - margin * 2;
      const imgH = (canvas.height / canvas.width) * imgW;

      let heightLeft = imgH;
      let position = margin + headerH;
      pdf.addImage(imgData, 'PNG', margin, position, imgW, imgH);
      heightLeft -= (pageH - (margin + headerH));

      while (heightLeft > 0) {
        pdf.addPage();
        position = margin - (imgH - heightLeft);
        pdf.addImage(imgData, 'PNG', margin, position, imgW, imgH);
        heightLeft -= (pageH - margin * 2);
      }

      pdf.save(`${base}.pdf`);
      AppState.chatExported = true;
      UI.hideUnsavedBanner();
      UI.toast('✅ Exported as PDF', 'success');
    } catch (err) {
      console.error('PDF export error:', err);
      UI.toast(`PDF export failed: ${err.message || 'unknown error'}`, 'error', 5000);
    }
  },

  _setupBeforeUnload() {
    window.addEventListener('beforeunload', (e) => {
      // FIX: only warn if there are at least 3 messages (not just 1 orphan)
      if (AppState.chatHistory.length >= 3 && !AppState.chatExported) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  },

  // Phase 3: Keyboard shortcuts and high contrast toggle
  _setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      // Ctrl+Enter → send message
      if (e.ctrlKey && !e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        if (typeof this.sendMessage === 'function') this.sendMessage();
      }

      // Ctrl+Shift+E → toggle export popover menu
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        const exportMenu = UI.el('export-menu');
        if (exportMenu && typeof exportMenu.togglePopover === 'function') {
          try { exportMenu.togglePopover(); } catch (_) {}
        }
      }

      // Command palette (Ctrl+K) - focus model search (expanding collapsed sidebar if needed)
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.matchMedia('(min-width: 769px)').matches && document.body.classList.contains('sidebar-collapsed')) {
          UI.collapseSidebarDesktop();
        }
        const s = UI.el('searchInput');
        if (s) { s.focus(); s.select(); }
      }
    });

    // Add tooltips to buttons for desktop
    const buttons = document.querySelectorAll('.btn');
    buttons.forEach(btn => {
      if (!btn.title) btn.title = btn.textContent.trim();
    });
  },

  _setupHighContrastToggle() {
    // FIX R2: bind to the static #highContrastBtn already present in index.html
    // instead of creating a duplicate at runtime. Creating a second would leave
    // two buttons with the same id and neither click would work as expected.
    const hcBtn = UI.el('highContrastBtn');
    if (!hcBtn) return;

    hcBtn.addEventListener('click', () => {
      const enabled = !AppState.highContrast;
      AppState.setHighContrast(enabled);
      UI.toast(`High contrast ${enabled ? 'enabled' : 'disabled'}`, 'info');
    });
  },


  // ── File attachments (text only) ──────────────────────────────────────────

  setupAttachListeners() {
    const input = UI.el('fileInput');
    const btn = UI.el('attachBtn');
    if (!input || !btn) return;

    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      input.value = '';
      for (const file of files) {
        await this._addAttachment(file);
      }
      this._renderAttachments();
    });
  },

  async _addAttachment(file) {
    if (!file) return;
    const MAX_BYTES = 200 * 1024;
    const MAX_COUNT = 5;
    const ALLOWED = new Set([
      '.txt', '.md', '.json', '.csv', '.py', '.js', '.ts', '.tsx', '.jsx',
      '.html', '.css', '.xml', '.yml', '.yaml', '.toml', '.sh', '.sql', '.log',
    ]);
    const name = file.name || 'file';
    const ext = name.includes('.') ? '.' + name.split('.').pop().toLowerCase() : '';
    if (!ALLOWED.has(ext)) {
      UI.toast('Unsupported type: ' + name, 'warning');
      return;
    }
    if (file.size > MAX_BYTES) {
      UI.toast(name + ' exceeds 200 KB limit', 'warning');
      return;
    }
    if (AppState.attachedFiles.length >= MAX_COUNT) {
      UI.toast('Maximum 5 attachments', 'warning');
      return;
    }
    if (AppState.attachedFiles.some(f => f.name === name && f.size === file.size)) return;
    try {
      const text = await file.text();
      AppState.attachedFiles.push({ name, size: file.size, type: file.type || 'text/plain', content: text });
      UI.toast('Attached ' + name, 'success');
    } catch (err) {
      UI.toast('Could not read ' + name, 'error');
    }
  },

  _renderAttachments() {
    const list = UI.el('attachList');
    if (!list) return;
    list.innerHTML = '';
    AppState.attachedFiles.forEach((f, idx) => {
      const chip = document.createElement('div');
      chip.className = 'attach-chip';
      const label = document.createElement('span');
      label.textContent = f.name;
      label.title = f.name + ' (' + Math.round(f.size / 1024) + ' KB)';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove ' + f.name);
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        AppState.attachedFiles.splice(idx, 1);
        this._renderAttachments();
      });
      chip.appendChild(label);
      chip.appendChild(remove);
      list.appendChild(chip);
    });
  },

  _buildMessageWithAttachments(userText) {
    if (!AppState.attachedFiles.length) return userText;
    const blocks = AppState.attachedFiles.map(f => {
      const ext = (f.name.split('.').pop() || 'text').toLowerCase();
      const fence = ext === 'md' ? 'markdown' : ext;
      return '📎 **' + f.name + '**\n\n```' + fence + '\n' + f.content + '\n```';
    });
    const body = userText ? userText + '\n\n' : '';
    return body + blocks.join('\n\n');
  },

  _restorePersonaCard() {
    const saved = AppState.currentPersonaPrompt;
    if (!saved) return;
    const compatibility = [
      ['helpful AI assistant', 'default'],
      ['Socratic tutor', 'teacher'],
      ['creative writing', 'writer'],
      ['code reviewer', 'engineer'],
      ['debate coach', 'debate'],
    ];
    let compatibleId = null;
    for (const [fragment, id] of compatibility) {
      if (saved.includes(fragment)) compatibleId = id;
    }
    let matched = false;
    document.querySelectorAll('.persona-card').forEach(card => {
      const match = card.dataset.prompt === saved || (compatibleId && card.dataset.persona === compatibleId);
      card.classList.toggle('active', match);
      card.setAttribute('aria-pressed', String(match));
      if (match) {
        matched = true;
        const name = card.querySelector('strong')?.textContent || '';
        UI.setPersonaLabel(name);
        this._updateWelcomeChips(name);
      }
    });
    if (!matched) {
      AppState.currentPersonaPrompt = AppState.defaultPersonaPrompt;
      AppState.persistState();
      const defaultCard = document.querySelector('.persona-card[data-persona="default"]');
      if (defaultCard) {
        defaultCard.classList.add('active');
        defaultCard.setAttribute('aria-pressed', 'true');
        const name = defaultCard.querySelector('strong')?.textContent || 'Default';
        UI.setPersonaLabel(name);
      }
    }
  },
};

document.addEventListener('DOMContentLoaded', () => App.init());

export default App;
