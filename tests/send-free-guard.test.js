import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../js/app.js';
import { UI } from '../js/ui.js';
import { API } from '../js/api.js';
import { AppState } from '../js/state.js';
import { ModelGate, syncGateFromModels } from '../js/model-gate.js';

describe('send-time free-model guard', () => {
  beforeEach(() => {
    document.body.innerHTML = '<textarea id="userInput">hi</textarea>'; window.DOMPurify = {};
    App._sending = false;
    vi.spyOn(UI, 'toast').mockImplementation(() => {});
    vi.spyOn(AppState, 'isAuthenticatedFor').mockReturnValue(true);
  });
  it('refuses a model that is not in the free list and sends nothing', async () => {
    AppState.selectedModel = 'paid/model';
    AppState.allModels = [{ id: 'x/free:free' }];
    const send = vi.spyOn(API, 'sendMessageStream');
    await App.sendMessage();
    expect(send).not.toHaveBeenCalled();
    expect(UI.toast).toHaveBeenCalledWith(expect.stringMatching(/free list/i), 'warning');
  });

  it('keeps unpriced paid models out of the gateway free index', () => {
    const result = syncGateFromModels([
      { id: 'vendor/free-model:free', name: 'Free Model', isFree: true },
      { id: 'vendor/unpriced-model', name: 'Unpriced Model', isFree: false },
    ]);

    expect(result.ok).toBe(true);
    expect(ModelGate.listFree().map((model) => model.id)).toEqual(['vendor/free-model:free']);
  });
});
