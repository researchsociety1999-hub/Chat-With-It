import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API, CURATED_FREE } from '../js/api.js';
import { DEPRECATED_IDS } from '../js/providers/availability.mjs';
import { AppState } from '../js/state.js';

describe('free provider model discovery', () => {
  beforeEach(() => {
    AppState._apiKey = '';
    AppState._hfToken = '';
    AppState.currentProvider = 'openrouter';
    AppState.showPaidModels = false;
    vi.restoreAllMocks();
  });

  it('returns curated free models without credentials and does not call the provider', async () => {
    globalThis.fetch = vi.fn();

    const models = await API.fetchModels('openrouter');

    expect(models.length).toBeGreaterThan(0);
    // 'openrouter/free' is OpenRouter's free router: free by routing, not by a ':free' suffix.
    expect(models.every(model => model.id.endsWith(':free') || model.id === 'openrouter/free')).toBe(true);
    expect(models.some(model => model.id === 'openrouter/free')).toBe(true);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('keeps only free OpenRouter chat models from a live response', async () => {
    AppState.apiKey = 'sk-' + 'x'.repeat(20);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        { id: 'provider/free-model:free', name: 'Free Model', context_length: 16384, pricing: { prompt: '0', completion: '0' } },
        { id: 'provider/paid-model', name: 'Paid Model', pricing: { prompt: '0.001', completion: '0.002' } },
        { id: 'provider/embedding', name: 'Embedding', pricing: { prompt: '0', completion: '0' }, architecture: { modality: 'text->embedding' } },
      ] }),
    });

    const models = await API.fetchModels('openrouter');

    expect(models.map(model => model.id)).toEqual(['provider/free-model:free']);
  });

  it('lists paid OpenRouter chat models only when the opt-in is enabled and retains their prices', async () => {
    AppState.apiKey = 'sk-' + 'x'.repeat(20);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        { id: 'provider/free-model:free', name: 'Free Model', pricing: { prompt: '0', completion: '0' } },
        { id: 'provider/paid-model', name: 'Paid Model', pricing: { prompt: '0.000001', completion: '0.000002' } },
        { id: 'provider/embedding', name: 'Embedding', pricing: { prompt: '0.000001', completion: '0.000002' }, architecture: { modality: 'text->embedding' } },
      ] }),
    });

    AppState.showPaidModels = false;
    expect((await API.fetchModels('openrouter')).map(model => model.id)).toEqual(['provider/free-model:free']);

    AppState.showPaidModels = true;
    const models = await API.fetchModels('openrouter');
    expect(models.map(model => model.id)).toEqual(['provider/free-model:free', 'provider/paid-model']);
    expect(models.find(model => model.id === 'provider/paid-model').pricing).toEqual({ prompt: 0.000001, completion: 0.000002 });
  });

  it('keeps curated Hugging Face models confirmed live and adds other live models as unverified', async () => {
    AppState.hfToken = 'hf_' + 'x'.repeat(10);
    const knownFree = CURATED_FREE.huggingface.find(model => model.type !== 'embedding');
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        { id: knownFree.id },
        { id: 'someone/unknown-model' },
      ] }),
    });

    const models = await API.fetchModels('huggingface');

    expect(models).toHaveLength(2);
    const curated = models.find(model => model.id === knownFree.id);
    expect(curated).toMatchObject({ id: knownFree.id, live: true });
    expect(curated.name).not.toMatch(/unverified/);
    const extra = models.find(model => model.id === 'someone/unknown-model');
    expect(extra).toMatchObject({ live: true, curated: false, paramTier: '?' });
    expect(extra.name).toMatch(/\(unverified\)$/);
  });

  it('does not list Hugging Face models the provider does not return', async () => {
    AppState.hfToken = 'hf_' + 'x'.repeat(10);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: 'someone/only-model' }] }),
    });

    const models = await API.fetchModels('huggingface');

    expect(models.map(model => model.id)).toEqual(['someone/only-model']);
  });

  it('lists more live Hugging Face models than the curated list and filters them by inferred size', async () => {
    AppState.hfToken = 'hf_' + 'x'.repeat(10);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        { id: 'org/Alpha-8B-Instruct' },
        { id: 'org/Beta-70B-Chat' },
        { id: 'org/Gamma-chat' },
        { id: 'org/text-embed-large' },
      ] }),
    });

    const all = await API.fetchModels('huggingface');
    expect(all.map(model => model.id).sort()).toEqual(['org/Alpha-8B-Instruct', 'org/Beta-70B-Chat', 'org/Gamma-chat']);

    const small = await API.fetchModels('huggingface', 'small');
    expect(small.map(model => model.id)).toEqual(['org/Alpha-8B-Instruct']);

    const giant = await API.fetchModels('huggingface', 'giant');
    expect(giant).toEqual([]);
  });

  it('rejects provider authentication failures instead of returning fallback models', async () => {
    AppState.apiKey = 'sk-' + 'x'.repeat(20);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: { message: 'Invalid API key' } }),
    });

    await expect(API.fetchModels('openrouter')).rejects.toMatchObject({ code: 'AUTH' });
  });

  it('returns no models when the provider has no live free models', async () => {
    AppState.apiKey = 'sk-' + 'x'.repeat(20);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        { id: 'provider/paid-model', name: 'Paid Model', pricing: { prompt: '0.001', completion: '0.002' } },
      ] }),
    });

    await expect(API.fetchModels('openrouter')).resolves.toEqual([]);
  });

  it('does not classify unknown-size free models as giant', async () => {
    AppState.apiKey = 'sk-' + 'x'.repeat(20);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        { id: 'provider/free-unknown:free', name: 'Unknown Size', pricing: { prompt: '0', completion: '0' } },
      ] }),
    });

    const models = await API.fetchModels('openrouter', 'giant');

    expect(models).toEqual([]);
  });

  it('infers the size of live OpenRouter free models so size filters can find them', async () => {
    AppState.apiKey = 'sk-' + 'x'.repeat(20);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        { id: 'provider/chat-70b:free', name: 'Chat 70B', pricing: { prompt: '0', completion: '0' } },
        { id: 'provider/chat-3b:free', name: 'Chat 3B', pricing: { prompt: '0', completion: '0' } },
      ] }),
    });

    const large = await API.fetchModels('openrouter', 'large');
    expect(large.map(model => model.id)).toEqual(['provider/chat-70b:free']);

    const tiny = await API.fetchModels('openrouter', 'tiny');
    expect(tiny.map(model => model.id)).toEqual(['provider/chat-3b:free']);
  });
});

describe('OpenRouter 404 classification', () => {
  const body = JSON.stringify({ error: { message: 'No endpoints found matching your data policy (Free model publication). Configure: https://openrouter.ai/settings/privacy' } });
  it('explains a data-policy block instead of calling the model retired', () => {
    const r = API.parseProviderError(404, body);
    expect(r.code).toBe('MODEL_UNAVAILABLE');
    expect(r.userMessage).toMatch(/privacy settings/i);
    expect(r.userMessage).not.toMatch(/no longer available/i);
  });
  it('still reports a genuinely missing model as missing', () => {
    const r = API.parseProviderError(404, JSON.stringify({ error: { message: 'Model not found' } }));
    expect(r.code).toBe('MODEL_MISSING');
  });
});

describe('free-only model list', () => {
  it('keeps :free and zero-priced models and drops paid, unpriced and null-priced ones', () => {
    const data = { data: [
      { id: 'a/free-one:free', name: 'A', context_length: 8000 },
      { id: 'b/zero', name: 'B', pricing: { prompt: '0', completion: '0' } },
      { id: 'c/paid', name: 'C', pricing: { prompt: '0.000001', completion: '0.000002' } },
      { id: 'd/unpriced', name: 'D' },
      { id: 'e/null', name: 'E', pricing: { prompt: null, completion: null } },
    ] };
    const ids = API.processModels(data, 'openrouter').map(m => m.id).sort();
    expect(ids).toEqual(['a/free-one:free', 'b/zero']);
  });
});

describe('curated list hygiene', () => {
  it('contains no deprecated OpenRouter ids', () => {
    const deprecated = CURATED_FREE.openrouter
      .map(model => model.id)
      .filter(id => Object.prototype.hasOwnProperty.call(DEPRECATED_IDS, id));
    expect(deprecated).toEqual([]);
  });
});
