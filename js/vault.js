// Everything this app keeps on the device is encrypted with a key derived from your PIN
// (PBKDF2-SHA256 -> AES-GCM). Without the PIN the stored data is unreadable, even to other
// pages on the same github.io address.

const PREFIX = 'nwplus.';
const ITER = 310000;
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) {
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export const local = {
  get(k) { try { return JSON.parse(localStorage.getItem(PREFIX + k)); } catch { return null; } },
  set(k, v) { localStorage.setItem(PREFIX + k, JSON.stringify(v)); },
  del(k) { localStorage.removeItem(PREFIX + k); }
};

async function derive(pin, salt, iter = ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}
async function open(key, box) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct));
  return JSON.parse(dec.decode(pt));
}

export const hasVault = () => !!local.get('vault');

export async function createVault(pin, cfg) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await derive(pin, salt);
  local.set('vault', { v: 1, salt: b64(salt), iter: ITER, cfg: await seal(key, cfg) });
  local.del('fails');
  return key;
}

// Returns { key, cfg } or throws on a wrong PIN.
export async function unlock(pin) {
  const v = local.get('vault');
  if (!v) throw new Error('no_vault');
  const key = await derive(pin, unb64(v.salt), v.iter || ITER);
  const cfg = await open(key, v.cfg);
  local.del('fails');
  return { key, cfg };
}

export async function saveSealed(key, name, obj) { local.set(name, await seal(key, obj)); }
export async function loadSealed(key, name) {
  const box = local.get(name);
  if (!box) return null;
  try { return await open(key, box); } catch { return null; }
}

const SEALED = ['cache', 'queue', 'prefs'];
export async function changePin(oldKey, cfg, newPin) {
  const items = {};
  for (const n of SEALED) items[n] = await loadSealed(oldKey, n);
  const key = await createVault(newPin, cfg);
  for (const n of SEALED) if (items[n] != null) await saveSealed(key, n, items[n]);
  return key;
}
export async function saveConfig(key, cfg) {
  const v = local.get('vault');
  v.cfg = await seal(key, cfg);
  local.set('vault', v);
}

export function wipe() {
  Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
}

// Slow down guessing: after 5 wrong PINs, wait 30s, doubling up to an hour.
export function failState() {
  const f = local.get('fails') || { n: 0, until: 0 };
  return { n: f.n, wait: Math.max(0, f.until - Date.now()) };
}
export function recordFail() {
  const f = local.get('fails') || { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= 5) f.until = Date.now() + Math.min(3600000, 30000 * 2 ** (f.n - 5));
  local.set('fails', f);
  return failState();
}

// A setup code carries the web app URL and key, so another device can connect in one paste.
export function makeSetupCode(cfg) {
  const raw = enc.encode(JSON.stringify({ u: cfg.apiUrl, k: cfg.apiKey }));
  return 'NWP1.' + b64(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function readSetupCode(code) {
  const m = /^NWP1\.([A-Za-z0-9_-]+)$/.exec(String(code).trim());
  if (!m) return null;
  try {
    let s = m[1].replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const o = JSON.parse(dec.decode(unb64(s)));
    return o.u && o.k ? { apiUrl: o.u, apiKey: o.k } : null;
  } catch { return null; }
}
