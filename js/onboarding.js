/**
 * Guided first-chat onboarding.
 *
 * A dismissible 5-step walkthrough on the welcome screen:
 *   1. Choose a provider   2. Get + paste a free API key   3. Pick a free model
 *   4. Send a starter prompt   5. Export the chat
 *
 * Progress lives in localStorage only (`cwiOnboarding`) — no account, no
 * backend, no analytics. It never blocks the app: Skip/Done dismiss it for
 * good, and a returning user who already has a key + model never sees it.
 */

import { AppState } from './state.js';

export const ONBOARDING_KEY = 'cwiOnboarding';

export const ONBOARDING_STEPS = [
  {
    id: 'provider',
    title: '1. Choose a provider',
    body: 'OpenRouter and Hugging Face both have free tiers. Local runs a model on this device and needs no key. You can switch any time in the sidebar.',
  },
  {
    id: 'key',
    title: '2. Get a free API key',
    body: 'Create a free key, then paste it into the sidebar and tap Authenticate. The key stays in this browser\'s memory — it is sent only to the provider you chose, never to a ChatWithIt server (there isn\'t one).',
  },
  {
    id: 'model',
    title: '3. Pick a free model',
    body: 'Free models are listed by default. The count under the picker shows the full catalog; enable "Include paid / unpriced" only if you want those too.',
  },
  {
    id: 'prompt',
    title: '4. Send your first prompt',
    body: 'Tap a suggestion below or type your own question in the composer. Replies stream in, and Stop discards a partial reply.',
  },
  {
    id: 'export',
    title: '5. Export your chat',
    body: 'Use Export (top right) to save the conversation as Markdown, JSON, PDF, or plain text. Nothing is kept on a server, so the export is your copy.',
  },
];

export function loadOnboardingState(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(ONBOARDING_KEY) || 'null');
    if (parsed && typeof parsed === 'object') {
      return { step: Math.min(Math.max(parsed.step | 0, 0), ONBOARDING_STEPS.length - 1), done: Boolean(parsed.done) };
    }
  } catch (_) { /* fall through to fresh state */ }
  return { step: 0, done: false };
}

export function saveOnboardingState(state, storage = globalThis.localStorage) {
  try { storage?.setItem(ONBOARDING_KEY, JSON.stringify({ step: state.step, done: state.done })); } catch (_) {}
}

/**
 * Show the walkthrough only to someone who hasn't finished/dismissed it and
 * isn't already set up. A returning user with a key and a model selected is
 * marked done silently by init().
 */
export function shouldShowOnboarding(state, { authed = false, hasModel = false } = {}) {
  if (state.done) return false;
  if (authed && hasModel) return false;
  return true;
}

export const Onboarding = {
  _state: null,

  init() {
    const host = document.getElementById('onboarding');
    if (!host) return;
    this._state = loadOnboardingState();
    const authed = AppState.isAuthenticatedFor(AppState.currentProvider);
    const hasModel = Boolean(AppState.selectedModel && AppState.selectedModel !== 'none');
    if (!shouldShowOnboarding(this._state, { authed, hasModel })) {
      if (!this._state.done) {
        // Already set up — don't nag on future visits either.
        this._state.done = true;
        saveOnboardingState(this._state);
      }
      host.hidden = true;
      return;
    }
    this._render(host);
  },

  _render(host) {
    const { step } = this._state;
    const current = ONBOARDING_STEPS[step];
    const isLast = step === ONBOARDING_STEPS.length - 1;
    host.hidden = false;
    host.innerHTML = `
      <div class="onboarding-card" role="region" aria-label="Getting started">
        <div class="onboarding-head">
          <strong>${current.title}</strong>
          <span class="onboarding-progress" aria-label="Step ${step + 1} of ${ONBOARDING_STEPS.length}">${step + 1} / ${ONBOARDING_STEPS.length}</span>
        </div>
        <p>${current.body}</p>
        <div class="onboarding-actions-extra">${this._stepExtra(current.id)}</div>
        <div class="onboarding-nav">
          <button type="button" class="btn btn-sm btn-ghost" data-onboarding="skip">Skip tour</button>
          ${step > 0 ? '<button type="button" class="btn btn-sm btn-ghost" data-onboarding="back">Back</button>' : ''}
          <button type="button" class="btn btn-sm btn-primary" data-onboarding="next">${isLast ? 'Done' : 'Next'}</button>
        </div>
      </div>`;

    host.querySelector('[data-onboarding="skip"]')?.addEventListener('click', () => this._finish(host));
    host.querySelector('[data-onboarding="back"]')?.addEventListener('click', () => {
      this._state.step = Math.max(0, this._state.step - 1);
      saveOnboardingState(this._state);
      this._render(host);
    });
    host.querySelector('[data-onboarding="next"]')?.addEventListener('click', () => {
      if (isLast) { this._finish(host); return; }
      this._state.step += 1;
      saveOnboardingState(this._state);
      this._render(host);
    });
    host.querySelectorAll('[data-onboarding-provider]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelector(`.ptab[data-provider="${btn.dataset.onboardingProvider}"]`)?.click();
      });
    });
    host.querySelector('[data-onboarding="starter"]')?.addEventListener('click', () => {
      const input = document.getElementById('userInput');
      if (input) {
        input.value = 'Explain quantum entanglement simply';
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  },

  _stepExtra(stepId) {
    if (stepId === 'provider') {
      return `
        <button type="button" class="btn btn-sm" data-onboarding-provider="openrouter">OpenRouter</button>
        <button type="button" class="btn btn-sm" data-onboarding-provider="huggingface">Hugging Face</button>
        <button type="button" class="btn btn-sm" data-onboarding-provider="local">Local (no key)</button>`;
    }
    if (stepId === 'key') {
      return `
        <a class="btn btn-sm" href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">Get an OpenRouter key →</a>
        <a class="btn btn-sm" href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">Get a Hugging Face token →</a>`;
    }
    if (stepId === 'prompt') {
      return '<button type="button" class="btn btn-sm" data-onboarding="starter">Use a starter prompt</button>';
    }
    return '';
  },

  _finish(host) {
    this._state.done = true;
    saveOnboardingState(this._state);
    host.hidden = true;
    host.innerHTML = '';
  },
};

export default Onboarding;
