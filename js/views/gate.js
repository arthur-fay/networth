// First-run connection and the PIN lock screen.
import { h, clear } from '../util.js';
import { field, confirmButton } from '../ui.js';
import * as vault from '../vault.js';
import { call, validUrl } from '../api.js';

const brand = () => h('div.gate-brand', h('img', { src: 'icons/icon.svg', alt: '', width: 56, height: 56 }), h('div.gate-name', 'NetWorth', h('span', '+')));

export function setupScreen(root, onReady) {
  clear(root);
  const box = h('div.gate-card');
  root.append(h('div.gate', box));
  stepConnect(box, onReady);
}

function stepConnect(box, onReady) {
  clear(box);
  const code = h('input', { type: 'text', placeholder: 'NWP1.…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Setup code' });
  const url = h('input', { type: 'url', placeholder: 'https://script.google.com/macros/s/…/exec', autocomplete: 'off', spellcheck: 'false' });
  const key = h('input', { type: 'password', placeholder: 'API key from setup()', autocomplete: 'off', spellcheck: 'false' });
  const msg = h('p.small', { role: 'alert' });
  const btn = h('button.primary.wide', { type: 'submit' }, 'Connect');
  const fromHash = /[#&]setup=(NWP1\.[A-Za-z0-9_-]+)/.exec(location.hash);
  if (fromHash) { code.value = fromHash[1]; history.replaceState(null, '', location.pathname + location.search); }

  const form = h('form.form', {
    onsubmit: async (e) => {
      e.preventDefault();
      msg.className = 'small'; msg.textContent = '';
      const codeVal = code.value.trim();
      const keyVal = key.value.trim().split(/\s+/).pop() || '';
      let cfg;
      if (codeVal && !/^NWP1\./.test(codeVal) && /^[A-Za-z0-9_-]{30,60}$/.test(codeVal) && url.value.trim()) {
        cfg = { apiUrl: url.value.trim(), apiKey: codeVal }; // an API key pasted into the setup code box
      } else if (codeVal) {
        cfg = vault.readSetupCode(codeVal);
        if (!cfg) { fail('That setup code isn’t valid. Setup codes start with NWP1. To connect for the first time, leave this box empty and use the web app URL and API key below.'); return; }
      } else {
        cfg = { apiUrl: url.value.trim(), apiKey: keyVal };
      }
      if (!validUrl(cfg.apiUrl)) { fail('The web app URL should start with https://script.google.com/ and end with /exec.'); return; }
      if (cfg.apiKey.length < 20) { fail('The API key looks too short.'); return; }
      btn.disabled = true; btn.textContent = 'Checking…';
      try {
        const res = await call(cfg, { action: 'ping' }, 30000);
        stepPin(box, cfg, res.sheet, onReady);
      } catch (err) {
        fail(err.message);
      } finally { btn.disabled = false; btn.textContent = 'Connect'; }
    }
  },
    field('Setup code', code, 'Have one from another device? Paste it here and skip the two boxes below.'),
    h('div.or', 'or'),
    field('Web app URL', url),
    field('API key', key),
    msg, btn);
  function fail(t) { msg.className = 'small bad'; msg.textContent = t; }

  box.append(brand(),
    h('h1', 'Connect your sheet'),
    h('p.muted', 'This site stores none of your data. It reads and writes your NetWorth sheet through a private Apps Script link that only you have, and keeps an encrypted copy on this device.'),
    form,
    h('details.help',
      h('summary', 'Where do I get these?'),
      h('ol',
        h('li', 'Go to script.google.com, start a new project and paste in Code.gs from the apps-script folder.'),
        h('li', 'Put your NetWorth sheet’s ID in SHEET_ID, then run setup() and allow access. The log shows your API key.'),
        h('li', 'Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone. Copy the web app URL.'),
        h('li', 'Paste the URL and key here. Only someone with both can reach your sheet.'))));
}

function stepPin(box, cfg, sheetName, onReady) {
  clear(box);
  const p1 = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', minlength: 6, placeholder: 'At least 6 digits', 'aria-label': 'New PIN' });
  const p2 = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', placeholder: 'Same PIN again', 'aria-label': 'Repeat PIN' });
  const msg = h('p.small.bad', { role: 'alert' });
  const btn = h('button.primary.wide', { type: 'submit' }, 'Save and open');
  box.append(brand(),
    h('h1', 'Choose a PIN'),
    h('p.muted', `Connected to “${sheetName}”. Your PIN encrypts the link, key and cached data on this device. It never leaves the device and can’t be recovered.`),
    h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        if (p1.value.length < 6) { msg.textContent = 'Use at least 6 characters.'; return; }
        if (p1.value !== p2.value) { msg.textContent = 'The two PINs don’t match.'; return; }
        btn.disabled = true; btn.textContent = 'Encrypting…';
        const k = await vault.createVault(p1.value, cfg);
        onReady(k, cfg);
      }
    }, field('PIN', p1), field('Repeat PIN', p2), msg, btn));
  p1.focus();
}

export function lockScreen(root, onUnlock, onReset) {
  clear(root);
  const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password', placeholder: 'PIN', 'aria-label': 'PIN', class: 'pin' });
  const msg = h('p.small', { role: 'alert' });
  const btn = h('button.primary.wide', { type: 'submit' }, 'Unlock');
  const showWait = () => {
    const f = vault.failState();
    if (f.wait > 0) {
      btn.disabled = true;
      msg.className = 'small bad';
      msg.textContent = `Too many tries. Wait ${Math.ceil(f.wait / 1000)} seconds.`;
      setTimeout(showWait, 1000);
    } else if (btn.disabled && btn.textContent === 'Unlock') { btn.disabled = false; msg.textContent = ''; }
  };
  const form = h('form.form', {
    onsubmit: async (e) => {
      e.preventDefault();
      if (vault.failState().wait > 0 || !pin.value) return;
      btn.disabled = true; btn.textContent = 'Unlocking…';
      try {
        const { key, cfg } = await vault.unlock(pin.value);
        onUnlock(key, cfg);
      } catch {
        const f = vault.recordFail();
        msg.className = 'small bad';
        msg.textContent = f.wait > 0 ? 'Too many tries.' : `Wrong PIN${f.n >= 3 ? ` (${f.n} tries)` : ''}.`;
        pin.value = '';
        btn.textContent = 'Unlock'; btn.disabled = false;
        showWait();
        pin.focus();
      }
    }
  }, pin, msg, btn);
  root.append(h('div.gate', h('div.gate-card.lock',
    brand(),
    h('h1', 'Locked'),
    form,
    h('details.help',
      h('summary', 'Forgot your PIN?'),
      h('p.small.muted', 'The PIN can’t be recovered. Resetting erases this device’s copy (your sheet isn’t touched). You’ll need the web app URL and key, or a setup code, to connect again.'),
      confirmButton('Reset this device', 'Tap again to erase', () => { vault.wipe(); onReset(); })))));
  showWait();
  setTimeout(() => pin.focus(), 50);
}
