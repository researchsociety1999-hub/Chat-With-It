/**
 * API Key Profiles
 * Lets the user save, switch, and delete named credential profiles.
 * Profiles are stored in localStorage. This is an explicit opt-in: nothing is
 * saved until the user taps "Save current key", and the panel says so.
 * Outside this feature, keys are held only in AppState memory.
 *
 * A profile is stored either:
 *   - plain (legacy/default): the raw token, UNENCRYPTED, or
 *   - encrypted: the token encrypted with a user passphrase
 *     (PBKDF2-SHA256 → AES-GCM-256, all client-side via WebCrypto).
 *     The passphrase itself is never stored. There is no recovery:
 *     a forgotten passphrase means re-pasting the key.
 *
 * Shape of localStorage entry "cwiProfiles":
 *   [
 *     { id: "p1", name: "Work OR",   provider: "openrouter",   token: "sk-or-..." },
 *     { id: "p2", name: "HF personal", provider: "huggingface",
 *       encrypted: true, salt: "<b64>", iv: "<b64>", data: "<b64>" },
 *   ]
 *
 * Note: storing tokens in localStorage is a deliberate user opt-in trade-off
 * (same trust boundary as the browser's password manager). Profiles can be
 * deleted at any time and the page is the only origin that can read them.
 */

import { AppState } from './state.js';
import { UI } from './ui.js';

// ── Passphrase encryption (WebCrypto, client-side only) ─────────────────────
// PBKDF2-SHA256 (210k iterations, OWASP guidance) derives an AES-GCM-256 key
// from the passphrase; a fresh random salt + IV per profile. The passphrase
// is never stored anywhere — unlock happens in memory, on use.

const PBKDF2_ITERATIONS = 210000;

function bytesToB64(bytes) {
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function deriveKey(passphrase, salt) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto is not available in this browser context.');
  const material = await subtle.importKey(
    'raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'],
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Encrypt a token under a passphrase. Returns { salt, iv, data } (base64). */
export async function encryptToken(token, passphrase) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const cipher = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, new TextEncoder().encode(token),
  );
  return { salt: bytesToB64(salt), iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(cipher)) };
}

/**
 * Decrypt an encrypted profile's token. Throws on a wrong passphrase
 * (AES-GCM authentication failure) — callers must not fall back to anything.
 */
export async function decryptToken(profile, passphrase) {
  const key = await deriveKey(passphrase, b64ToBytes(profile.salt));
  const plain = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(profile.iv) }, key, b64ToBytes(profile.data),
  );
  return new TextDecoder().decode(plain);
}

export function isEncryptedProfile(profile) {
  return Boolean(profile?.encrypted && profile.salt && profile.iv && profile.data);
}

export const Profiles = (() => {
  const LS_KEY = 'cwiProfiles';

  // ── Storage helpers ───────────────────────────────────────────────────────

  function load() {
    try {
      return JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    } catch (_) {
      return [];
    }
  }

  function save(profiles) {
    localStorage.setItem(LS_KEY, JSON.stringify(profiles));
  }

  function uid() {
    return 'p' + Math.random().toString(36).slice(2, 9);
  }

  // ── Public API ────────────────────────────────────────────────────────────

  function getAll() {
    return load();
  }

  function add(name, provider, token) {
    if (!name || !provider || !token) return null;
    const profiles = load();
    const profile = { id: uid(), name: name.trim(), provider, token };
    profiles.push(profile);
    save(profiles);
    return profile;
  }

  /**
   * Save a profile encrypted under a passphrase. The raw token never touches
   * localStorage. Existing plain profiles are left untouched.
   */
  async function addEncrypted(name, provider, token, passphrase) {
    if (!name || !provider || !token || !passphrase) return null;
    const { salt, iv, data } = await encryptToken(token, passphrase);
    const profiles = load();
    const profile = { id: uid(), name: name.trim(), provider, encrypted: true, salt, iv, data };
    profiles.push(profile);
    save(profiles);
    return profile;
  }

  function remove(id) {
    const profiles = load().filter(p => p.id !== id);
    save(profiles);
    if (activeProfileId === id) activeProfileId = null;
  }

  function rename(id, newName) {
    const profiles = load().map(p => p.id === id ? { ...p, name: newName.trim() } : p);
    save(profiles);
  }

  // Which profile supplied the in-memory token, for the "✓ Active" marker.
  // Needed because an encrypted profile's token can't be compared directly.
  let activeProfileId = null;

  /**
   * Activate a profile — copies its token into AppState memory and switches
   * the provider. Encrypted profiles need the passphrase to unlock.
   * Returns true on success, false when the profile is missing, and
   * 'passphrase-required' / 'passphrase-wrong' for encrypted profiles.
   */
  async function activate(id, passphrase = '') {
    const profile = load().find(p => p.id === id);
    if (!profile) return false;

    let token = profile.token;
    if (isEncryptedProfile(profile)) {
      if (!passphrase) return 'passphrase-required';
      try {
        token = await decryptToken(profile, passphrase);
      } catch (_) {
        return 'passphrase-wrong';
      }
    }
    if (!token) return false;

    AppState.currentProvider = profile.provider;
    if (profile.provider === 'openrouter') {
      AppState.apiKey  = token;
      AppState.hfToken = '';
    } else {
      AppState.hfToken = token;
      AppState.apiKey  = '';
    }
    activeProfileId = profile.id;
    AppState.persistState();
    return true;
  }

  /**
   * Save the currently active in-memory token as a new named profile.
   * With a passphrase, the profile is stored encrypted; without one it is
   * stored plain (the panel discloses this before saving).
   */
  async function saveCurrentAsProfile(name, passphrase = '') {
    const provider = AppState.currentProvider;
    const token    = AppState.getAuthToken();
    if (!token) return null;
    return passphrase
      ? addEncrypted(name, provider, token, passphrase)
      : add(name, provider, token);
  }

  // ── UI rendering ──────────────────────────────────────────────────────────

  function renderProfilesPanel() {
    const panel = document.getElementById('profilesPanel');
    if (!panel) return;

    const profiles = getAll();
    const activeToken = AppState.getAuthToken();

    const providerLabel = p => p.provider === 'openrouter' ? 'OR' : 'HF';
    const providerClass = p => p.provider === 'openrouter' ? 'badge-or' : 'badge-hf';
    const isActive      = p => p.id === activeProfileId
      || (!isEncryptedProfile(p) && p.token === activeToken && p.provider === AppState.currentProvider);

    const rows = profiles.map(p => `
      <div class="profile-row${isActive(p) ? ' profile-active' : ''}" data-id="${p.id}">
        <span class="profile-badge ${providerClass(p)}">${providerLabel(p)}</span>
        <span class="profile-name" title="${escHtml(p.name)}">${escHtml(p.name)}${isEncryptedProfile(p) ? ' <span class="profile-lock" title="Encrypted with a passphrase" aria-label="Encrypted with a passphrase">🔒</span>' : ''}</span>
        <div class="profile-actions">
          <button type="button" class="profile-btn profile-use" data-id="${p.id}" title="Activate" aria-label="${isActive(p) ? 'Active profile' : 'Use profile'} ${escHtml(p.name)}">${isActive(p) ? '✓ Active' : 'Use'}</button>
          <button type="button" class="profile-btn profile-del" data-id="${p.id}" title="Delete" aria-label="Delete profile ${escHtml(p.name)}">✕</button>
        </div>
      </div>
    `).join('');

    panel.innerHTML = `
      <div class="profiles-list">
        ${profiles.length ? rows : '<p class="profiles-empty">No saved profiles yet.</p>'}
      </div>
      <p class="profiles-note">Saving stores this key unencrypted in this browser until you delete the profile — unless you set a passphrase below, which encrypts it (AES-GCM). A forgotten passphrase cannot be recovered; you would re-paste the key.</p>
      <div class="profiles-add">
        <input id="profileNameInput" type="text" placeholder="Profile name…" maxlength="40" aria-label="Profile name" />
        <input id="profilePassphraseInput" type="password" placeholder="Passphrase (optional)…" autocomplete="off" aria-label="Profile passphrase (optional; also used to unlock an encrypted profile)" />
        <button type="button" id="profileSaveBtn" class="btn-secondary">Save current key</button>
      </div>
    `;

    // Events
    panel.querySelectorAll('.profile-use').forEach(btn => {
      btn.addEventListener('click', async () => {
        const passphrase = document.getElementById('profilePassphraseInput')?.value || '';
        const result = await activate(btn.dataset.id, passphrase);
        if (result === 'passphrase-required') {
          if (typeof UI !== 'undefined') UI.toast('This profile is encrypted — enter its passphrase below, then tap Use', 'warning', 4000);
          document.getElementById('profilePassphraseInput')?.focus();
          return;
        }
        if (result === 'passphrase-wrong') {
          if (typeof UI !== 'undefined') UI.toast('Wrong passphrase for this profile', 'error', 3000);
          return;
        }
        if (result !== true) return;
        renderProfilesPanel();
        if (typeof UI !== 'undefined') {
          // FIX: pass a label string so authStatus element is not set to "undefined"
          const providerName = AppState.currentProvider === 'openrouter' ? 'OpenRouter' : 'Hugging Face';
          UI.setAuthState(true, `${providerName} authenticated`);
          UI.toast('Profile activated — reloading models…', 'success', 3000);
        }
        // FIX: was App.loadModels() which does not exist — correct method is App.refreshModels()
        // App is a module export, not a global: ask it to reload models via an event.
        document.dispatchEvent(new CustomEvent('cwi:profile-activated'));
      });
    });

    panel.querySelectorAll('.profile-del').forEach(btn => {
      btn.addEventListener('click', () => {
        // FIX: use UI.confirmModal() instead of native confirm() for consistency + accessibility
        const doDelete = () => {
          remove(btn.dataset.id);
          renderProfilesPanel();
          if (typeof UI !== 'undefined') UI.toast('Profile deleted', 'info', 2000);
        };
        if (typeof UI !== 'undefined' && typeof UI.confirmModal === 'function') {
          UI.confirmModal('Delete this profile?', doDelete);
        } else {
          // Fallback if UI is not yet available (should not happen in normal flow)
          if (confirm('Delete this profile?')) doDelete();
        }
      });
    });

    const saveBtn = document.getElementById('profileSaveBtn');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        const nameInput = document.getElementById('profileNameInput');
        const passphraseInput = document.getElementById('profilePassphraseInput');
        const name = nameInput?.value?.trim();
        const passphrase = passphraseInput?.value || '';
        if (!name) {
          if (typeof UI !== 'undefined') UI.toast('Enter a profile name first', 'warning', 2500);
          return;
        }
        let profile = null;
        try {
          profile = await saveCurrentAsProfile(name, passphrase);
        } catch (_) {
          if (typeof UI !== 'undefined') UI.toast('Could not encrypt the profile in this browser', 'error', 3000);
          return;
        }
        if (!profile) {
          if (typeof UI !== 'undefined') UI.toast('No active API key to save', 'warning', 2500);
          return;
        }
        nameInput.value = '';
        if (passphraseInput) passphraseInput.value = '';
        renderProfilesPanel();
        if (typeof UI !== 'undefined') UI.toast(`Profile "${escHtml(name)}" saved${passphrase ? ' (encrypted)' : ''}`, 'success', 2500);
      });
    }
  }

  function escHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Call once on DOMContentLoaded to wire up the profiles toggle button
   * and initial render.
   */
  function init() {
    const toggleBtn = document.getElementById('profilesToggleBtn');
    const panel     = document.getElementById('profilesPanel');
    if (!toggleBtn || !panel) return;

    toggleBtn.addEventListener('click', () => {
      const open = panel.classList.toggle('open');
      toggleBtn.setAttribute('aria-expanded', String(open));
      if (open) renderProfilesPanel();
    });

    // Escape closes the panel and returns focus to its button
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape' && panel.classList.contains('open')) {
        panel.classList.remove('open');
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.focus();
      }
    });

    // Close panel when clicking outside
    document.addEventListener('click', e => {
      if (!panel.contains(e.target) && e.target !== toggleBtn) {
        panel.classList.remove('open');
        toggleBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  return { getAll, add, addEncrypted, remove, rename, activate, saveCurrentAsProfile, renderProfilesPanel, init };
})();

export default Profiles;
