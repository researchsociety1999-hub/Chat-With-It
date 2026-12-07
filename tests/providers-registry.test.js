import { describe, it, expect, vi } from 'vitest';
import {
  bootstrapProviders,
  getProvider,
  listProviderIds,
  hasProvider,
} from '../js/providers/index.js';

describe('provider registry', () => {
  it('registers OpenRouter and Hugging Face on bootstrap', () => {
    bootstrapProviders();
    expect(hasProvider('openrouter')).toBe(true);
    expect(hasProvider('huggingface')).toBe(true);
    expect(listProviderIds().sort()).toEqual(['huggingface', 'openrouter']);
  });

  it('getProvider returns adapters with required methods', () => {
    const or = getProvider('openrouter');
    expect(typeof or.listModels).toBe('function');
    expect(typeof or.streamChat).toBe('function');
    expect(or.name).toBe('OpenRouter');

    const hf = getProvider('huggingface');
    expect(typeof hf.listModels).toBe('function');
    expect(typeof hf.streamChat).toBe('function');
    expect(hf.name).toBe('Hugging Face');
  });

  it('keeps the OpenRouter curated fallback free-only', async () => {
    const models = await getProvider('openrouter').listModels(null, {
      curated: [
        { id: 'vendor/free-model:free', name: 'Free Model' },
        { id: 'vendor/unverified-model', name: 'Unverified Model' },
      ],
    });

    expect(models.map((model) => model.id)).toEqual(['vendor/free-model:free']);
  });

  it('lists paid chat models only when the adapter opt-in is enabled', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [
        { id: 'vendor/free-model:free', name: 'Free Model', pricing: { prompt: '0', completion: '0' } },
        { id: 'vendor/paid-model', name: 'Paid Model', pricing: { prompt: '0.000001', completion: '0.000002' } },
        { id: 'vendor/embed-model', name: 'Embedding', type: 'embedding', pricing: { prompt: '0.000001', completion: '0.000002' } },
      ] }),
    }));

    try {
      const adapter = getProvider('openrouter');
      const freeOnly = await adapter.listModels('token', { curated: [] });
      const all = await adapter.listModels('token', { curated: [], includePaid: true });

      expect(freeOnly.map((model) => model.id)).toEqual(['vendor/free-model:free']);
      expect(all.map((model) => model.id)).toEqual(['vendor/free-model:free', 'vendor/paid-model']);
      expect(all.find((model) => model.id === 'vendor/paid-model').pricing).toEqual({ prompt: 0.000001, completion: 0.000002 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('throws for unknown provider', () => {
    expect(() => getProvider('does-not-exist')).toThrow(/Unknown provider/);
  });
});
