// App state, the encrypted cache, and the offline queue that syncs entries to the sheet.
import * as vault from './vault.js';
import { call } from './api.js';
import { buildModel } from './model.js';

export const DEFAULT_PREFS = {
  autoLock: 5,
  syncEvery: 60,
  postApr: {},
  floor: 1000,
  dismissed: [],
  lastPayFrom: '',
  plan: null
};

export const S = {
  key: null, cfg: null, raw: null, model: null, modelError: null,
  queue: [], prefs: { ...DEFAULT_PREFS }, lastSync: 0, lastAttempt: 0, syncing: false, error: null,
  notices: [], version: 0
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit() { listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }

function setRaw(raw) {
  S.raw = raw;
  S.version++;
  try { S.model = buildModel(raw); S.modelError = null; } catch (e) { console.error(e); S.modelError = e; }
}

export async function start(key, cfg) {
  S.key = key; S.cfg = cfg;
  const cache = await vault.loadSealed(key, 'cache');
  if (cache && cache.raw) { setRaw(cache.raw); S.lastSync = cache.at || 0; }
  S.queue = (await vault.loadSealed(key, 'queue')) || [];
  S.prefs = { ...DEFAULT_PREFS, ...((await vault.loadSealed(key, 'prefs')) || {}) };
  S.version++;
  emit();
  sync();
}

export function stop() {
  Object.assign(S, { key: null, cfg: null, raw: null, model: null, queue: [], prefs: { ...DEFAULT_PREFS }, lastSync: 0, error: null, notices: [] });
}

export async function savePrefs(patch) {
  S.prefs = { ...S.prefs, ...patch };
  if (S.key) await vault.saveSealed(S.key, 'prefs', S.prefs);
  emit();
}

async function saveQueue() { S.version++; if (S.key) await vault.saveSealed(S.key, 'queue', S.queue); }

export async function enqueue(op) {
  S.queue.push({ ...op, createdAt: Date.now() });
  await saveQueue();
  emit();
  return sync();
}

export async function discard(id) {
  S.queue = S.queue.filter((o) => o.id !== id);
  await saveQueue();
  emit();
}

export async function retry(id) {
  const o = S.queue.find((x) => x.id === id);
  if (o) { delete o.error; delete o.errorCode; await saveQueue(); }
  return sync();
}

const wire = (o) => {
  const w = { id: o.id, kind: o.kind };
  if (o.kind === 'add') w.rows = o.rows;
  else { w.row = o.row; w.expect = o.expect; if (o.kind === 'edit') w.values = o.values; }
  return w;
};

let running = null;
export function sync() {
  if (!S.cfg) return Promise.resolve();
  if (running) return running;
  const key = S.key;
  running = (async () => {
    S.syncing = true; S.error = null; S.lastAttempt = Date.now(); emit();
    try {
      for (let pass = 0; pass < 5; pass++) {
        const pending = S.queue.filter((o) => !o.error);
        let res;
        if (pending.length) {
          res = await call(S.cfg, { action: 'ops', ops: pending.slice(0, 25).map(wire) }, 90000);
          if (S.key !== key) return;
          applyResults(res.results || []);
          await saveQueue();
        } else {
          res = await call(S.cfg, { action: 'data' });
          if (S.key !== key) return;
        }
        if (res.data) {
          setRaw(res.data);
          S.lastSync = Date.now();
          await vault.saveSealed(S.key, 'cache', { raw: S.raw, at: S.lastSync });
        }
        if (!S.queue.some((o) => !o.error)) break;
      }
    } catch (e) {
      if (S.key === key) S.error = e;
    } finally {
      S.syncing = false;
      running = null;
      emit();
    }
  })();
  return running;
}

function applyResults(results) {
  for (const r of results) {
    const o = S.queue.find((x) => x.id === r.id);
    if (!o) continue;
    if (r.ok) {
      S.queue = S.queue.filter((x) => x.id !== r.id);
      (r.checks || []).forEach((c, i) => {
        if (c && c !== 'OK') S.notices.push({ level: 'bad', text: `The sheet flagged row ${r.rows[i]}: ${c}` });
      });
      if (!r.duplicate) S.notices.push({ level: 'good', text: (o.label || 'Change') + ' saved to your sheet' });
    } else {
      o.error = r.message || 'The sheet refused this change.';
      o.errorCode = r.error;
    }
  }
}

export function takeNotices() { const n = S.notices; S.notices = []; return n; }
