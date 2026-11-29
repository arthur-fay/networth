import { h, clear, money, ago, fmtDay } from '../util.js';
import { card, field, select, segmented, moneyInput, parseMoney, confirmButton, openSheet, toast, chip } from '../ui.js';
import * as vault from '../vault.js';
import { call, validUrl } from '../api.js';
import { S, sync, savePrefs } from '../store.js';

export const VERSION = '1.0.1';

export function settingsView(app) {
  const m = app.model;
  const theme = (vault.local.get('ui') || {}).theme || 'auto';
  const floorIn = moneyInput(app.prefs.floor, { 'aria-label': 'Cash floor' });
  floorIn.addEventListener('change', () => { const v = parseMoney(floorIn.value); if (isFinite(v) && v >= 0) { savePrefs({ floor: v }); toast('Saved'); } });

  return h('div.view-col',
    card('Your sheet', { id: 'set-sheet' },
      h('div.kv',
        h('div', h('span', 'Sheet'), h('b', m ? m.meta.sheet : '—')),
        h('div', h('span', 'Last synced'), h('b', S.lastSync ? ago(S.lastSync) : 'never')),
        h('div', h('span', 'Balances as of'), h('b', m ? fmtDay(m.asOf) : '—')),
        h('div', h('span', 'Log rows'), h('b', m ? `${m.log.length} used · ${m.meta.logFree} empty` : '—')),
        h('div', h('span', 'Waiting to sync'), h('b', String(S.queue.length)))),
      S.error ? h('p.bad.small', S.error.message) : null,
      field('Sync automatically', select([
        ['30', 'Every 30 seconds'], ['60', 'Every minute'], ['120', 'Every 2 minutes'],
        ['300', 'Every 5 minutes'], ['900', 'Every 15 minutes'], ['0', 'Only when I open the app or tap Sync']
      ], String(app.prefs.syncEvery == null ? 60 : app.prefs.syncEvery), (v) => { savePrefs({ syncEvery: Number(v) }); toast('Saved'); }, { 'aria-label': 'Sync automatically' }),
      'While the app is open. It also syncs whenever you open it, and new entries go to your sheet right away. Syncing more often uses a little more battery and data.'),
      h('div.btn-row', h('button.primary', { type: 'button', onclick: () => sync() }, 'Sync now'))),
    card('Security', { id: 'set-security', sub: 'Your link, key and cached data are encrypted on this device with your PIN.' },
      field('Lock automatically', select([[1, 'After 1 minute away'], [5, 'After 5 minutes away'], [15, 'After 15 minutes away'], [60, 'After 1 hour away'], [0, 'Only when I lock it']].map(([v, t]) => [String(v), t]), String(app.prefs.autoLock), (v) => savePrefs({ autoLock: Number(v) }))),
      h('div.btn-row',
        h('button', { type: 'button', onclick: () => app.lock() }, 'Lock now'),
        h('button', { type: 'button', onclick: () => changePin(app) }, 'Change PIN'),
        h('button', { type: 'button', onclick: () => showCode(app) }, 'Set up another device'))),
    card('Planning', { id: 'set-planning' },
      field('Cash floor', floorIn, 'The least cash you want to keep. Plan warns you before a scenario drops below it.')),
    card('Appearance', { id: 'set-theme' },
      segmented([['auto', 'Auto'], ['dark', 'Dark'], ['light', 'Light']], theme, (v) => { vault.local.set('ui', { theme: v }); document.documentElement.dataset.theme = v; app.rerender(); }, 'Theme')),
    card('Your data', { id: 'set-data' },
      h('div.btn-row',
        h('button', { type: 'button', disabled: !m, onclick: () => exportCsv(m) }, 'Download log (CSV)'),
        h('button', { type: 'button', onclick: () => editConnection(app) }, 'Change web app URL or key')),
      h('p.muted.small', 'Downloads aren’t encrypted. Keep them somewhere private.')),
    card('Danger zone', { id: 'set-danger' },
      h('p.small.muted', 'Erase this device’s encrypted copy and settings. Your sheet isn’t touched.'),
      confirmButton('Reset this device', 'Tap again to erase', () => { vault.wipe(); location.reload(); })),
    card('About', { id: 'set-about' },
      h('p.small', `NetWorth+ ${VERSION}. A private front end for your NetWorth Google Sheet.`),
      h('ul.small.muted.plain',
        h('li', 'The website on GitHub holds only code: no balances, no sheet ID, no keys.'),
        h('li', 'Your Apps Script link only answers requests carrying your key, and can only add, edit or clear rows in Monthly Spending columns A to D.'),
        h('li', 'Live figures are estimates from your sheet’s interest model; statements are the final word.'))));
}

function changePin(app) {
  openSheet('Change PIN', (close) => {
    const cur = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password' });
    const p1 = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password' });
    const p2 = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password' });
    const msg = h('p.small.bad');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        if (p1.value.length < 6) { msg.textContent = 'Use at least 6 characters.'; return; }
        if (p1.value !== p2.value) { msg.textContent = 'The new PINs don’t match.'; return; }
        try { await vault.unlock(cur.value); } catch { msg.textContent = 'Current PIN is wrong.'; return; }
        S.key = await vault.changePin(S.key, S.cfg, p1.value);
        close();
        toast('PIN changed', 'good');
      }
    }, field('Current PIN', cur), field('New PIN', p1), field('Repeat new PIN', p2), msg, h('button.primary.wide', { type: 'submit' }, 'Change PIN'));
  });
}

function showCode(app) {
  openSheet('Set up another device', () => {
    const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'current-password', 'aria-label': 'PIN' });
    const out = h('div');
    const msg = h('p.small.bad');
    return h('div.form',
      h('p.small', 'A setup code holds your web app link and key, so another phone or computer can connect with one paste. Anyone with the code can reach your sheet: keep it in a password manager, and never post it.'),
      h('form.form', {
        onsubmit: async (e) => {
          e.preventDefault();
          try { await vault.unlock(pin.value); } catch { msg.textContent = 'Wrong PIN.'; return; }
          msg.textContent = '';
          const code = vault.makeSetupCode(S.cfg);
          clear(out);
          const ta = h('textarea.code', { readonly: true, rows: 3 }, code);
          out.append(ta, h('div.btn-row',
            h('button.primary', { type: 'button', onclick: async () => {
              try { await navigator.clipboard.writeText(code); toast('Copied', 'good'); return; } catch { /* fall back below */ }
              ta.focus(); ta.select();
              let ok = false;
              try { ok = document.execCommand('copy'); } catch { ok = false; }
              toast(ok ? 'Copied' : 'The code is selected. Press Ctrl+C (Cmd+C on a Mac) to copy it.', ok ? 'good' : '');
            } }, 'Copy code')),
          h('p.small.muted', 'On the new device, open this site and paste the code. If you ever share it by mistake, run rotateKey() in Apps Script.'));
        }
      }, field('Confirm your PIN', pin), msg, h('button', { type: 'submit' }, 'Show code')),
      out);
  });
}

function editConnection(app) {
  openSheet('Web app URL and key', (close) => {
    const url = h('input', { type: 'url', value: S.cfg.apiUrl, spellcheck: 'false' });
    const key = h('input', { type: 'password', value: S.cfg.apiKey, spellcheck: 'false' });
    const msg = h('p.small');
    const btn = h('button.primary.wide', { type: 'submit' }, 'Test and save');
    return h('form.form', {
      onsubmit: async (e) => {
        e.preventDefault();
        const cfg = { apiUrl: url.value.trim(), apiKey: key.value.trim() };
        if (!validUrl(cfg.apiUrl)) { msg.className = 'small bad'; msg.textContent = 'That doesn’t look like an Apps Script web app URL.'; return; }
        btn.disabled = true; btn.textContent = 'Testing…';
        try {
          await call(cfg, { action: 'ping' }, 30000);
          await vault.saveConfig(S.key, cfg);
          S.cfg = cfg;
          close();
          toast('Connection saved', 'good');
          sync();
        } catch (err) {
          msg.className = 'small bad'; msg.textContent = err.message;
        } finally { btn.disabled = false; btn.textContent = 'Test and save'; }
      }
    }, field('Web app URL', url), field('API key', key), msg, btn);
  });
}

function exportCsv(m) {
  const esc = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [['Row', 'Date', 'Type', 'Amount', 'Account', 'Cash change', 'Debt change', 'Net worth change', 'Row check', 'Spending'].join(',')]
    .concat(m.log.map((r) => [r.row, r.date, r.type, r.amount, r.account, r.cash, r.debt, r.nw, r.check, r.spend].map(esc).join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `networth-log-${m.asOf}.csv` });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
