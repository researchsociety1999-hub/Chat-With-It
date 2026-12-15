import { beforeEach, describe, expect, it } from 'vitest';
import { webcrypto } from 'node:crypto';
import { API, catalogStats } from '../js/api.js';
import { AppState } from '../js/state.js';
import {
  Profiles,
  encryptToken,
  decryptToken,
  isEncryptedProfile,
} from '../js/profiles.js';
import {
  ONBOARDING_STEPS,
  loadOnboardingState,
  saveOnboardingState,
  shouldShowOnboarding,
} from '../js/onboarding.js';

// jsdom may not expose WebCrypto subtle; Node's implementation is the same API.
if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
}

describe('catalog stats for the model picker (#26)', () => {
  const liveCatalog = {
    data: [
      { id: 'provider/free-model:free', pricing: { prompt: '0', completion: '0' } },
      { id: 'provider/zero-priced', pricing: { prompt: '0', completion: '0' } },
      { id: 'provider/paid-model', pricing: { prompt: '0.001', completion: '0.002' } },
      { id: 'provider/unpriced-model' },
      { id: 'provider/embedding', pricing: { prompt: '0', completion: '0' }, architecture: { modality: 'text->embedding' } },
    ],
  };

  it('counts total chat models and verified-free models, excluding embeddings', () => {
    expect(catalogStats(liveCatalog, 'openrouter')).toEqual({ total: 4, free: 2 });
  });

  it('treats the Hugging Face catalog as fully usable (no free/paid split)', () => {
    expect(catalogStats(liveCatalog, 'huggingface')).toEqual({ total: 4, free: 4 });
  });

  it('returns null without a live catalog (curated fallback)', () => {
    expect(catalogStats(null, 'openrouter')).toBeNull();
    expect(catalogStats({}, 'openrouter')).toBeNull();
  });

  it('processModels records stats even when the default view hides paid models', () => {
    const models = API.processModels(liveCatalog, 'openrouter', { includePaid: false });
    expect(models.every(m => m.isFree)).toBe(true);
    expect(API.lastCatalogStats).toEqual({ total: 4, free: 2 });
  });
});

describe('passphrase-encrypted profiles (#30)', () => {
  beforeEach(() => {
    localStorage.clear();
    AppState._apiKey = '';
    AppState._hfToken = '';
    AppState.currentProvider = 'openrouter';
  });

  it('encrypts and decrypts a token round-trip', async () => {
    const sealed = await encryptToken('sk-or-secret', 'correct horse');
    expect(sealed.data).not.toContain('sk-or-secret');
    const profile = { encrypted: true, ...sealed };
    await expect(decryptToken(profile, 'correct horse')).resolves.toBe('sk-or-secret');
  });

  it('rejects a wrong passphrase', async () => {
    const sealed = await encryptToken('sk-or-secret', 'correct horse');
    await expect(decryptToken({ encrypted: true, ...sealed }, 'wrong')).rejects.toThrow();
  });

  it('stores no raw token for an encrypted profile', async () => {
    const profile = await Profiles.addEncrypted('Work', 'openrouter', 'sk-or-secret', 'pw');
    expect(isEncryptedProfile(profile)).toBe(true);
    expect(profile.token).toBeUndefined();
    expect(localStorage.getItem('cwiProfiles')).not.toContain('sk-or-secret');
  });

  it('requires the passphrase to activate an encrypted profile', async () => {
    const profile = await Profiles.addEncrypted('Work', 'openrouter', 'sk-or-secret', 'pw');
    await expect(Profiles.activate(profile.id)).resolves.toBe('passphrase-required');
    await expect(Profiles.activate(profile.id, 'nope')).resolves.toBe('passphrase-wrong');
    await expect(Profiles.activate(profile.id, 'pw')).resolves.toBe(true);
    expect(AppState.apiKey).toBe('sk-or-secret');
  });

  it('keeps legacy plain profiles working unchanged', async () => {
    const legacy = Profiles.add('Old', 'huggingface', 'hf_secret');
    expect(isEncryptedProfile(legacy)).toBe(false);
    await expect(Profiles.activate(legacy.id)).resolves.toBe(true);
    expect(AppState.hfToken).toBe('hf_secret');
    expect(AppState.currentProvider).toBe('huggingface');
  });

  it('saveCurrentAsProfile encrypts only when a passphrase is given', async () => {
    AppState.apiKey = 'sk-or-current';
    const plain = await Profiles.saveCurrentAsProfile('Plain');
    const sealed = await Profiles.saveCurrentAsProfile('Sealed', 'pw');
    expect(isEncryptedProfile(plain)).toBe(false);
    expect(isEncryptedProfile(sealed)).toBe(true);
  });
});

describe('first-chat onboarding state (#27)', () => {
  function fakeStorage() {
    const map = new Map();
    return {
      getItem: k => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
    };
  }

  it('has the five walkthrough steps in order', () => {
    expect(ONBOARDING_STEPS.map(s => s.id)).toEqual(['provider', 'key', 'model', 'prompt', 'export']);
  });

  it('round-trips progress through storage and clamps the step', () => {
    const storage = fakeStorage();
    expect(loadOnboardingState(storage)).toEqual({ step: 0, done: false });
    saveOnboardingState({ step: 99, done: false }, storage);
    expect(loadOnboardingState(storage).step).toBe(ONBOARDING_STEPS.length - 1);
    saveOnboardingState({ step: 2, done: true }, storage);
    expect(loadOnboardingState(storage)).toEqual({ step: 2, done: true });
  });

  it('shows only to users who are not done and not already set up', () => {
    expect(shouldShowOnboarding({ step: 0, done: false }, {})).toBe(true);
    expect(shouldShowOnboarding({ step: 0, done: true }, {})).toBe(false);
    expect(shouldShowOnboarding({ step: 0, done: false }, { authed: true, hasModel: true })).toBe(false);
    expect(shouldShowOnboarding({ step: 0, done: false }, { authed: true, hasModel: false })).toBe(true);
  });
});
