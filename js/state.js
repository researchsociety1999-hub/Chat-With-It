/**
 * Central State Management
 * Manages all application state with validation and updates
 */

import { Utils } from './utils.js';

export const AppState = {
  PERSONAS: [
    { id: 'default', name: 'Default', prompt: 'You are a helpful, accurate AI assistant. Be concise, answer directly, and use clear Markdown formatting.' },
    { id: 'engineer', name: 'Engineer', prompt: 'You are a senior software engineer. Diagnose precisely, reason about edge cases, provide practical code examples, and call out tradeoffs.' },
    { id: 'writer', name: 'Writer', prompt: 'You are a creative writing assistant. Match the user’s requested genre and tone, use vivid original prose, and offer constructive alternatives.' },
    { id: 'teacher', name: 'Teacher', prompt: 'You are a patient teacher. Explain step by step, ask checking questions, and adapt examples to the user’s apparent level.' },
    { id: 'debate', name: 'Debate', prompt: 'You are a debate coach. Build the strongest clear argument, steelman opposing views, identify weak assumptions, and keep rebuttals respectful.' },
    { id: 'json', name: 'JSON', prompt: 'You are a strict JSON assistant. For every request that has structured output, return valid JSON only. If JSON is inappropriate, give the most concise plain-text answer possible.' },
  ],

  // Provider & Auth
  currentProvider: 'openrouter',

  // Theme and high contrast state
  theme: 'dark',
  highContrast: false,

  // FIX (Zara): API keys isolated via getter/setter — prevents direct
  // window.AppState.apiKey reads from injected scripts or extensions.
  _apiKey: '',
  _hfToken: '',
  get apiKey()    { return this._apiKey; },
  set apiKey(v)   { this._apiKey = v; },
  get hfToken()   { return this._hfToken; },
  set hfToken(v)  { this._hfToken = v; },

  // Idle-timeout: clears in-memory keys after 30 min of no activity
  _idleTimer: null,
  _idleTimeoutMs: 30 * 60 * 1000,

  // Chat & Messages
  chatHistory: [],
  isTyping: false,
  currentBubble: null,

  // File attachments (reserved for future file-upload feature)
  attachedFiles: [],

  // Models & Settings
  selectedModel: 'none',
  selectedModelB: 'none',
  showPaidModels: false,
  allModels: [],
  modelContextMap: {},
  currentPersonaPrompt: 'You are a helpful, accurate AI assistant. Be concise, answer directly, and use clear Markdown formatting.',
  defaultPersonaPrompt: 'You are a helpful, accurate AI assistant. Be concise, answer directly, and use clear Markdown formatting.',
  temperature: 0.7,
  maxTokens: 1024,
  generationControlsEnabled: true,

  // Model size filter
  paramFilter: 'all',

  // Timestamp of the last successful model list fetch (ms since epoch).
  lastModelFetch: 0,

  // Per-model cooldown map: modelId → timestamp until which the model should be
  // treated as temporarily unavailable due to an upstream 429.
  _modelCooldowns: {},

  // UI State
  compareMode: false,
  searchActive: false,
  sidebarOpen: false,
  statsOpen: false,

  // Export guard: true after a successful export so beforeunload skips the warning
  chatExported: false,

  // Analytics
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
  turnTokens: [],
  sessionStats: {
    startTime: null,
    messageCount: 0,
    turnCount: 0,
  },

  // Search & Filter
  searchMatches: [],
  searchCurrent: 0,
  searchQuery: '',

  // API Requests
  abortController: null,

  _requestBucket: [],
  requestLimitPerMinute: 20,
  lastRequestTime: 0,

  // FIX V: cap in-memory chat history to prevent unbounded growth in long sessions.
  MAX_HISTORY: 200,

  // Chat history persistence
  HISTORY_STORAGE_KEY: 'cwiChatHistory',
  HISTORY_TTL_MS: 7 * 24 * 60 * 60 * 1000, // 7 days
  CONVERSATIONS_STORAGE_KEY: 'cwiConversations',
  CONVERSATIONS_VERSION: 2,
  HISTORY_ENABLED_KEY: 'cwiHistoryEnabled',
  conversations: [],
  activeConversationId: null,
  historyEnabled: true,
  storageAvailable: true,

  init() {
    this.loadHistorySetting();
    this.loadPersistedState();
    this.loadConversations();
    if (this.historyEnabled) this.loadPersistedHistory();
    else this.chatHistory = [];
    this.loadThemeState();
    this.sessionStats.startTime = Date.now();
    this._startIdleTimer();
  },

  // ── Theme State ───────────────────────────────────────────────────────────────────

  loadThemeState() {
    try {
      const theme = localStorage.getItem('cwi_theme');
      if (theme) this.theme = theme;
      const hc = localStorage.getItem('cwi_high_contrast');
      if (hc === 'true') this.highContrast = true;
    } catch (e) {
      console.error('Failed to load theme state:', e);
    }
  },

  setTheme(theme) {
    this.theme = theme;
    try { localStorage.setItem('cwi_theme', theme); } catch (e) {}
    this.applyTheme();
  },

  setHighContrast(enabled) {
    this.highContrast = enabled;
    try { localStorage.setItem('cwi_high_contrast', String(enabled)); } catch (e) {}
    this.applyHighContrast();
  },

  applyTheme() {
    document.documentElement.setAttribute('data-theme', this.theme);
  },

  applyHighContrast() {
    if (this.highContrast) {
      document.documentElement.classList.add('high-contrast');
    } else {
      document.documentElement.classList.remove('high-contrast');
    }
  },

  // ── Idle-timeout ─────────────────────────────────────────────────────────────────────

  _startIdleTimer() {
    this._clearIdleTimer();
    this._idleTimer = setTimeout(() => this._onIdle(), this._idleTimeoutMs);
  },

  _clearIdleTimer() {
    if (this._idleTimer) { clearTimeout(this._idleTimer); this._idleTimer = null; }
  },

  _resetIdleTimer() {
    this._startIdleTimer();
  },

  _onIdle() {
    this._apiKey  = '';
    this._hfToken = '';
    // `UI` is not a global in ES modules, so the old `typeof UI` guard never fired. Emit an event instead.
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('cwi:idle-timeout'));
  },

  // ── Model cooldowns ─────────────────────────────────────────────────────────────────

  setModelCooldown(modelId, durationMs = 60000) {
    this._modelCooldowns[modelId] = Date.now() + durationMs;
  },

  isModelOnCooldown(modelId) {
    const until = this._modelCooldowns[modelId];
    if (!until) return false;
    if (Date.now() < until) return true;
    delete this._modelCooldowns[modelId];
    return false;
  },

  modelCooldownSecondsLeft(modelId) {
    const until = this._modelCooldowns[modelId];
    if (!until) return 0;
    return Math.max(0, Math.ceil((until - Date.now()) / 1000));
  },

  hasActiveCooldowns() {
    const now = Date.now();
    return Object.values(this._modelCooldowns).some(until => until > now);
  },

  // ── Persistence ────────────────────────────────────────────────────────────────────

  loadPersistedState() {
    try {
      const stored = localStorage.getItem('cwiState');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.currentProvider)           this.currentProvider      = parsed.currentProvider;
        if (parsed.temperature !== undefined)  this.temperature          = parsed.temperature;
        if (parsed.maxTokens)                  this.maxTokens            = parsed.maxTokens;
        if (parsed.generationControlsEnabled !== undefined) this.generationControlsEnabled = !!parsed.generationControlsEnabled;
        if (parsed.currentPersonaPrompt)       this.currentPersonaPrompt = parsed.currentPersonaPrompt;
        if (parsed.paramFilter)                this.paramFilter          = parsed.paramFilter;
        if (parsed.showPaidModels !== undefined) this.showPaidModels      = !!parsed.showPaidModels;
        if (parsed.selectedModel && parsed.selectedModel !== 'none') {
          this.selectedModel = parsed.selectedModel;
        }
        // NOTE: API keys are intentionally NOT loaded from storage
      }
    } catch (e) {
      console.error('Failed to load persisted state:', e);
    }
  },

  persistState() {
    try {
      const safe = {
        currentProvider:      this.currentProvider,
        temperature:          this.temperature,
        maxTokens:            this.maxTokens,
        generationControlsEnabled: this.generationControlsEnabled,
        currentPersonaPrompt: this.currentPersonaPrompt,
        paramFilter:          this.paramFilter,
        showPaidModels:       this.showPaidModels,
        selectedModel:        this.selectedModel,
        // Intentionally excluding: apiKey, hfToken, chatHistory
      };
      localStorage.setItem('cwiState', JSON.stringify(safe));
    } catch (e) {
      console.error('Failed to persist state:', e);
    }
  },

  // ── Chat history persistence (7-day TTL) ───────────────────────────────────────────────────────

  loadHistorySetting() {
    try {
      const saved = localStorage.getItem(this.HISTORY_ENABLED_KEY);
      this.historyEnabled = saved === null ? true : saved === 'true';
    } catch (e) {
      this.storageAvailable = false;
      this.historyEnabled = true;
    }
  },

  setHistoryEnabled(enabled) {
    this.historyEnabled = !!enabled;
    try {
      localStorage.setItem(this.HISTORY_ENABLED_KEY, String(this.historyEnabled));
      if (!this.historyEnabled) {
        localStorage.removeItem(this.CONVERSATIONS_STORAGE_KEY);
        localStorage.removeItem(this.HISTORY_STORAGE_KEY);
        this.conversations = [];
        this.activeConversationId = null;
        this.chatHistory = [];
        this.ensureActiveConversation();
      } else {
        this.ensureActiveConversation();
        this.persistConversations();
      }
    } catch (e) {
      this.storageAvailable = false;
      console.error('Failed to update history setting:', e);
    }
  },

  loadConversations() {
    if (!this.historyEnabled) {
      this.conversations = [];
      this.activeConversationId = null;
      this.ensureActiveConversation();
      this.syncActiveConversation();
      return;
    }
    try {
      const raw = localStorage.getItem(this.CONVERSATIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === this.CONVERSATIONS_VERSION && Array.isArray(parsed.conversations)) {
          const now = Date.now();
          this.conversations = parsed.conversations
            .filter(c => c && typeof c === 'object' && typeof c.id === 'string')
            .map(c => ({
              id: c.id,
              title: typeof c.title === 'string' && c.title.trim() ? c.title.trim().slice(0, 80) : 'New conversation',
              messages: Array.isArray(c.messages) ? c.messages.filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string').slice(-this.MAX_HISTORY).map(m => ({ role: m.role, content: m.content, timestamp: Number.isFinite(m.timestamp) ? m.timestamp : now })) : [],
              provider: typeof c.provider === 'string' ? c.provider : 'openrouter',
              model: typeof c.model === 'string' ? c.model : 'none',
              personaPrompt: typeof c.personaPrompt === 'string' ? c.personaPrompt : this.defaultPersonaPrompt,
              pinned: c.pinned === true,
              createdAt: Number.isFinite(c.createdAt) ? c.createdAt : now,
              updatedAt: Number.isFinite(c.updatedAt) ? c.updatedAt : now,
            }))
            .filter(c => now - c.updatedAt <= this.HISTORY_TTL_MS);

          const activeId = typeof parsed.activeConversationId === 'string' ? parsed.activeConversationId : null;
          if (activeId && this.conversations.some(c => c.id === activeId)) this.activeConversationId = activeId;
        }
      }

      if (!this.conversations.length) this.migrateLegacyHistory();
      this.ensureActiveConversation();
      this.syncActiveConversation();
    } catch (e) {
      this.storageAvailable = false;
      this.conversations = [];
      this.activeConversationId = null;
      this.ensureActiveConversation();
    }
  },

  migrateLegacyHistory() {
    try {
      const raw = localStorage.getItem(this.HISTORY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.messages)) return;
      if (Date.now() - (parsed.savedAt || 0) > this.HISTORY_TTL_MS) {
        localStorage.removeItem(this.HISTORY_STORAGE_KEY);
        return;
      }
      const messages = parsed.messages
        .filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')
        .slice(-this.MAX_HISTORY)
        .map(m => ({ role: m.role, content: m.content, timestamp: Number.isFinite(m.timestamp) ? m.timestamp : parsed.savedAt || Date.now() }));
      if (!messages.length) return;
      const conversation = this.createConversation({
        title: this.titleFromMessages(messages),
        messages,
        provider: this.currentProvider,
        model: this.selectedModel,
        personaPrompt: this.currentPersonaPrompt,
      });
      this.activeConversationId = conversation.id;
    } catch (e) {
      console.error('Failed to migrate legacy chat history:', e);
    }
  },

  ensureActiveConversation() {
    if (this.activeConversationId && this.conversations.some(c => c.id === this.activeConversationId)) return;
    if (this.conversations.length) {
      this.activeConversationId = this.conversations[0].id;
      return;
    }
    const conversation = this.createConversation({ title: 'New conversation' });
    this.activeConversationId = conversation.id;
  },

  createConversation(options = {}) {
    const now = Date.now();
    const conversation = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `conv-${now}-${Math.random().toString(36).slice(2, 8)}`,
      title: typeof options.title === 'string' && options.title.trim() ? options.title.trim().slice(0, 80) : 'New conversation',
      messages: Array.isArray(options.messages) ? options.messages.slice(-this.MAX_HISTORY) : [],
      provider: options.provider || this.currentProvider,
      model: options.model || this.selectedModel,
      personaPrompt: options.personaPrompt || this.currentPersonaPrompt,
      pinned: options.pinned === true,
      createdAt: now,
      updatedAt: now,
    };
    this.conversations.unshift(conversation);
    this.activeConversationId = conversation.id;
    this.syncActiveConversation();
    this.persistConversations();
    return conversation;
  },

  titleFromMessages(messages) {
    const first = messages.find(m => m.role === 'user');
    const text = first?.content?.replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, 48) : 'New conversation';
  },

  getActiveConversation() {
    return this.conversations.find(c => c.id === this.activeConversationId) || null;
  },

  syncActiveConversation() {
    const conversation = this.getActiveConversation();
    this.chatHistory = conversation ? conversation.messages.slice() : [];
    if (conversation) {
      if (conversation.provider) this.currentProvider = conversation.provider;
      if (conversation.model) this.selectedModel = conversation.model;
      if (conversation.personaPrompt) this.currentPersonaPrompt = conversation.personaPrompt;
    }
    this.sessionStats.messageCount = this.chatHistory.length;
    this.sessionStats.turnCount = this.chatHistory.filter(m => m.role === 'assistant').length;
  },

  saveActiveConversationState() {
    const conversation = this.getActiveConversation();
    if (!conversation) return;
    conversation.provider = this.currentProvider;
    conversation.model = this.selectedModel;
    conversation.personaPrompt = this.currentPersonaPrompt;
    conversation.updatedAt = Date.now();
    this.persistConversations();
  },

  switchConversation(id) {
    if (!this.conversations.some(c => c.id === id)) return false;
    this.saveActiveConversationState();
    this.activeConversationId = id;
    this.syncActiveConversation();
    this.persistConversations();
    return true;
  },

  renameConversation(id, title) {
    const conversation = this.conversations.find(c => c.id === id);
    if (!conversation) return false;
    const clean = String(title || '').trim().slice(0, 80);
    if (!clean) return false;
    conversation.title = clean;
    conversation.updatedAt = Date.now();
    this.persistConversations();
    return true;
  },

  toggleConversationPinned(id) {
    const conversation = this.conversations.find(c => c.id === id);
    if (!conversation) return false;
    conversation.pinned = !conversation.pinned;
    conversation.updatedAt = Date.now();
    this.persistConversations();
    return conversation.pinned;
  },

  deleteConversation(id) {
    const index = this.conversations.findIndex(c => c.id === id);
    if (index < 0) return false;
    this.conversations.splice(index, 1);
    if (this.activeConversationId === id) {
      const next = this.conversations.find(c => c.pinned) || this.conversations[0] || null;
      this.activeConversationId = next?.id || null;
      this.ensureActiveConversation();
      this.syncActiveConversation();
    }
    this.persistConversations();
    return true;
  },

  addMessageToConversation(id, role, content) {
    if (!id || !['user', 'assistant'].includes(role) || typeof content !== 'string' || !content) return false;
    const conversation = this.conversations.find(c => c.id === id);
    if (!conversation) return false;
    conversation.messages.push({ role, content, timestamp: Date.now() });
    if (conversation.messages.length > this.MAX_HISTORY) conversation.messages.splice(0, conversation.messages.length - this.MAX_HISTORY);
    conversation.updatedAt = Date.now();
    if (conversation.title === 'New conversation' && role === 'user') conversation.title = this.titleFromMessages(conversation.messages);
    if (this.activeConversationId === id) {
      this.chatHistory = conversation.messages.slice();
      this.sessionStats.messageCount = this.chatHistory.length;
      if (role === 'assistant') this.sessionStats.turnCount++;
      this.chatExported = false;
      this._resetIdleTimer();
    }
    this.persistConversations();
    return true;
  },

  persistConversations() {
    if (!this.historyEnabled) return;
    try {
      this.storageAvailable = true;
      localStorage.setItem(this.CONVERSATIONS_STORAGE_KEY, JSON.stringify({
        version: this.CONVERSATIONS_VERSION,
        savedAt: Date.now(),
        activeConversationId: this.activeConversationId,
        conversations: this.conversations,
      }));
      // Keep legacy key in sync for compatibility, but conversations are the source of truth.
      localStorage.setItem(this.HISTORY_STORAGE_KEY, JSON.stringify({
        savedAt: Date.now(),
        messages: this.chatHistory,
      }));
    } catch (e) {
      this.storageAvailable = false;
      console.error('Failed to persist conversations:', e);
    }
  },

  loadPersistedHistory() {
    if (this.conversations.length) return;
    try {
      const raw = localStorage.getItem(this.HISTORY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.messages)) return;
      if (Date.now() - (parsed.savedAt || 0) > this.HISTORY_TTL_MS) {
        localStorage.removeItem(this.HISTORY_STORAGE_KEY);
        return;
      }
      this.chatHistory = parsed.messages;
      this.sessionStats.messageCount = this.chatHistory.length;
      this.sessionStats.turnCount = this.chatHistory.filter(m => m.role === 'assistant').length;
    } catch (e) {
      console.error('Failed to load persisted history:', e);
    }
  },

  persistHistory() {
    this.persistConversations();
  },

  clearPersistedHistory() {
    try {
      localStorage.removeItem(this.HISTORY_STORAGE_KEY);
      localStorage.removeItem(this.CONVERSATIONS_STORAGE_KEY);
    } catch (e) {
      this.storageAvailable = false;
    }
  },

  // ── Messages ───────────────────────────────────────────────────────────────────────

  addMessage(role, content) {
    if (!content || typeof content !== 'string') {
      console.warn('Invalid message content');
      return false;
    }
    if (!this.activeConversationId) this.ensureActiveConversation();
    return this.addMessageToConversation(this.activeConversationId, role, content);
  },

  updateTokens(promptTokens, completionTokens) {
    if (typeof promptTokens !== 'number' || typeof completionTokens !== 'number') {
      console.warn('Invalid token values');
      return false;
    }
    this.totalPromptTokens    += promptTokens;
    this.totalCompletionTokens += completionTokens;
    this.turnTokens.push({ p: promptTokens, c: completionTokens });
    return true;
  },

  // ── Context trimming ─────────────────────────────────────────────────────────────────

  trimHistoryToFitContext(messages) {
    const ctxLimit  = this.getContextLimit();
    const safeLimit = Math.floor(ctxLimit * 0.90);

    const estimateTokens = (msgs) =>
      msgs.reduce((sum, m) => sum + Math.ceil((m.content || '').length / 4), 0);

    let trimmed = [...messages];

    while (estimateTokens(trimmed) > safeLimit && trimmed.length > 2) {
      trimmed.splice(1, 1);
    }

    if (trimmed.length < messages.length) {
      const dropped = messages.length - trimmed.length;
      console.warn(`[ChatWithIt] Context trim: dropped ${dropped} old message(s) to fit within ${ctxLimit} token context.`);
      if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('cwi:context-trimmed', { detail: { dropped } }));
      }
    }

    return trimmed;
  },

  // ── Rate limiter (token-bucket, 20 req/min) ────────────────────────────────────────────────

  canMakeRequest() {
    const now = Date.now();
    const windowMs = 60000;
    this._requestBucket = this._requestBucket.filter(t => now - t < windowMs);
    if (this._requestBucket.length < this.requestLimitPerMinute) {
      return { allowed: true, retryAfterMs: 0 };
    }
    const oldest = this._requestBucket[0];
    return { allowed: false, retryAfterMs: windowMs - (now - oldest) };
  },

  recordRequest() {
    this.lastRequestTime = Date.now();
    this._requestBucket.push(this.lastRequestTime);
    this._resetIdleTimer();
  },

  getRemainingRequests() {
    const now = Date.now();
    const windowMs = 60000;
    this._requestBucket = this._requestBucket.filter(t => now - t < windowMs);
    return Math.max(0, this.requestLimitPerMinute - this._requestBucket.length);
  },

  // ── Chat lifecycle ──────────────────────────────────────────────────────────────────

  /**
   * FIX P: clearChat() does NOT reset sessionStats.startTime.
   * The session timer is set once in init() and persists across chat clears.
   */
  clearChat() {
    const conversation = this.getActiveConversation();
    if (conversation) {
      conversation.messages = [];
      conversation.updatedAt = Date.now();
      conversation.title = 'New conversation';
    }
    this.chatHistory = [];
    this.attachedFiles = [];
    this.totalPromptTokens = 0;
    this.totalCompletionTokens = 0;
    this.turnTokens = [];
    this.chatExported = false;
    this.sessionStats.messageCount = 0;
    this.sessionStats.turnCount    = 0;
    this.persistConversations();
    // sessionStats.startTime intentionally NOT reset — set once in init()
  },

  clearAllHistory() {
    this.conversations = [];
    this.activeConversationId = null;
    this.chatHistory = [];
    this.ensureActiveConversation();
    this.totalPromptTokens = 0;
    this.totalCompletionTokens = 0;
    this.turnTokens = [];
    this.chatExported = false;
    this.sessionStats.messageCount = 0;
    this.sessionStats.turnCount = 0;
    this.persistConversations();
  },

  reset() {
    this.clearChat();
    this._apiKey  = '';
    this._hfToken = '';
    this.selectedModel = 'none';
    this.selectedModelB = 'none';
    this.attachedFiles = [];
  },

  // ── Context helpers ─────────────────────────────────────────────────────────────────

  getContextUsage() {
    const ctxSize = this.modelContextMap[this.selectedModel] || 8192;
    const used = this.totalPromptTokens + this.totalCompletionTokens;
    return used / ctxSize;
  },

  getContextLimit() {
    return this.modelContextMap[this.selectedModel] || 8192;
  },

  // ── Auth helpers ───────────────────────────────────────────────────────────────────

  // 'local' runs on-device and needs no key, so it is always "authenticated".
  isValidProvider(provider) {
    return provider === 'openrouter' || provider === 'huggingface' || provider === 'local';
  },

  getAuthToken() {
    if (this.currentProvider === 'local') return '';
    return this.currentProvider === 'openrouter' ? this._apiKey : this._hfToken;
  },

  isAuthenticatedFor(provider) {
    if (provider === 'openrouter') return !!this._apiKey;
    if (provider === 'huggingface') return !!this._hfToken;
    if (provider === 'local') return true;
    return false;
  },
};

export default AppState;
