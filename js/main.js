import { h, clear, ago, money2, moneyN } from './util.js';
import * as vault from './vault.js';
import { S, subscribe, start, stop, sync, savePrefs, takeNotices } from './store.js';
import { liveNow } from './model.js';
import { destroyCharts } from './charts.js';
import { toast } from './ui.js';
import { icon } from './icons.js';
import { setupScreen, lockScreen } from './views/gate.js';
import { homeView } from './views/home.js';
import { logView, openAdd, openEntry } from './views/log.js';
import { debtsView } from './views/debts.js';
import { planView } from './views/plan.js';
import { insightsView } from './views/insights.js';
import { settingsView } from './views/settings.js';

const root = document.getElementById('app');
const ROUTES = {
  home: { title: 'Home', view: homeView },
  log: { title: 'Log', view: logView },
  debts: { title: 'Debts', view: debtsView },
  plan: { title: 'Plan', view: planView },
  insights: { title: 'Insights', view: insightsView },
  settings: { title: 'Settings', view: settingsView, hidden: true }
};

document.documentElement.dataset.theme = (vault.local.get('ui') || {}).theme || 'auto';

const app = {
  get model() { return S.model; },
  get prefs() { return S.prefs; },
  go(route, focus) { location.hash = '#' + route + (focus ? '/' + focus : ''); },
  openAdd: (id) => openAdd(app, id),
  openEntry: (row) => openEntry(app, row),
  dismiss: (id) => { savePrefs({ dismissed: (S.prefs.dismissed || []).concat(id) }).then(render); },
  undismissAll: () => { savePrefs({ dismissed: [] }).then(render); },
  rerender: () => render(),
  lock: () => lock()
};

let els = null;
let renderedVersion = -1;

function routeNow() {
  const [r, f] = location.hash.replace(/^#\/?/, '').split('/');
  return { route: ROUTES[r] ? r : 'home', focus: f || null };
}

function buildShell() {
  clear(root);
  const nav = (cls) => h('nav', { class: cls, 'aria-label': 'Main' },
    Object.entries(ROUTES).filter(([, r]) => !r.hidden || cls === 'side-nav').map(([id, r]) =>
      h('a.nav-item', { href: '#' + id, dataset: { route: id } }, h('span.nav-icon', icon(id)), h('span', r.title))));
  const status = h('button.sync-chip', { type: 'button', onclick: () => sync(), title: 'Sync now' });
  const title = h('h1.page-title');
  const content = h('main.content', { id: 'main', tabindex: '-1' });
  const shell = h('div.shell',
    h('aside.side', h('div.brand', h('img', { src: 'icons/icon.svg', alt: '', width: 28, height: 28 }), h('span', 'NetWorth', h('b', '+'))), nav('side-nav')),
    h('div.main',
      h('header.top',
        h('div.top-left', h('img.top-logo', { src: 'icons/icon.svg', alt: '', width: 24, height: 24 }), title),
        h('div.top-right', status,
          h('button.icon-btn', { type: 'button', 'aria-label': 'Settings', onclick: () => app.go('settings') }, icon('settings', 20)),
          h('button.icon-btn', { type: 'button', 'aria-label': 'Lock', onclick: () => lock() }, icon('lock', 20)))),
      content),
    nav('tab-nav'),
    h('button.fab', { type: 'button', 'aria-label': 'Add an entry', onclick: () => app.openAdd() }, icon('plus', 28)));
  root.append(shell);
  els = { content, title, status };
}

function updateHeader() {
  if (!els) return;
  const { route } = routeNow();
  els.title.textContent = ROUTES[route].title;
  document.title = ROUTES[route].title + ' · NetWorth+';
  document.querySelectorAll('.nav-item').forEach((a) => a.classList.toggle('on', a.dataset.route === route));
  const pending = S.queue.filter((o) => !o.error).length;
  const failed = S.queue.filter((o) => o.error).length;
  let text, cls;
  if (S.syncing) { text = 'Syncing…'; cls = 'busy'; }
  else if (failed) { text = `${failed} needs a fix`; cls = 'bad'; }
  else if (S.error) { text = pending ? `Offline · ${pending} waiting` : 'Offline'; cls = 'warn'; }
  else if (pending) { text = `${pending} waiting`; cls = 'warn'; }
  else { text = S.lastSync ? 'Synced ' + ago(S.lastSync) : 'Not synced'; cls = 'ok'; }
  els.status.textContent = text;
  els.status.className = 'sync-chip ' + cls;
}

function render() {
  if (!S.key || !els) return;
  renderedVersion = S.version;
  const { route, focus } = routeNow();
  destroyCharts();
  clear(els.content);
  updateHeader();
  if (!S.model) {
    if (S.modelError) {
      els.content.append(h('section.card', h('h2', 'Couldn’t read the sheet'), h('p', 'The sheet’s layout doesn’t match what NetWorth+ expects. ' + S.modelError.message)));
    } else if (S.error && route !== 'settings') {
      els.content.append(h('section.card', h('h2', 'Can’t reach your sheet'), h('p.muted', S.error.message), h('button.primary', { type: 'button', onclick: () => sync() }, 'Try again')));
    } else if (route !== 'settings') {
      els.content.append(h('section.card.loading', h('div.spinner'), h('p.muted', 'Loading your sheet… The first load can take a few seconds.')));
    }
    if (route !== 'settings') return;
  }
  try {
    els.content.append(ROUTES[route].view(app, focus));
  } catch (e) {
    console.error(e);
    els.content.append(h('section.card', h('h2', 'Something went wrong on this page'), h('p.muted', String(e.message || e))));
  }
}

// Live numbers tick four times a second.
setInterval(() => {
  if (!S.model || document.visibilityState !== 'visible') return;
  const nodes = document.querySelectorAll('[data-live]');
  if (!nodes.length) return;
  const v = liveNow(S.model);
  nodes.forEach((n) => {
    const k = n.dataset.live;
    let t;
    if (k === 'nw') t = money2(v.netWorth);
    else if (k === 'assets') t = money2(v.assets);
    else if (k === 'debt') t = money2(v.debt);
    else if (k === 'interestToday') t = moneyN(v.interestToday, 5);
    else if (k === 'savingsToday') t = moneyN(v.savingsToday, 5);
    else if (k === 'accumulated') t = money2(v.accumulated);
    else if (k === 'savingsAccumulated') t = money2(v.savingsAccumulated);
    else if (k.startsWith('debtToday:')) t = moneyN(v.perDebtToday[k.slice(10)] || 0, 6);
    if (t != null && n.textContent !== t) n.textContent = t;
  });
}, 250);

subscribe(() => {
  if (!S.key) return;
  updateHeader();
  takeNotices().forEach((n) => toast(n.text, n.level));
  if (S.version !== renderedVersion) render();
});

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
window.addEventListener('online', () => { if (S.key) sync(); });

let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (!S.key) return;
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  const mins = Number(S.prefs.autoLock) || 0;
  if (mins > 0 && hiddenAt && Date.now() - hiddenAt > mins * 60000) { lock(); return; }
  if (Date.now() - S.lastSync > 15000) sync();
  updateHeader();
});
window.addEventListener('focus', () => { if (S.key && Date.now() - S.lastSync > 15000) sync(); });
// While the app is open, pull the sheet's latest numbers on the schedule picked in Settings.
setInterval(() => {
  if (S.key && document.visibilityState === 'visible') {
    const every = Number(S.prefs.syncEvery);
    if (every > 0 && Date.now() - Math.max(S.lastSync, S.lastAttempt || 0) > every * 1000) sync();
  }
  updateHeader();
}, 5000);

function unlocked(key, cfg) {
  buildShell();
  renderedVersion = -1;
  start(key, cfg);
  render();
}

function lock() {
  destroyCharts();
  document.querySelectorAll('.sheet-wrap').forEach((n) => n.remove());
  stop();
  els = null;
  lockScreen(root, unlocked, () => setupScreen(root, unlocked));
}

function boot() {
  if (window.top !== window.self) {
    root.append(h('div.gate', h('div.gate-card', h('h1', 'NetWorth+'), h('p', 'For your safety, NetWorth+ only runs in its own tab.'))));
    return;
  }
  if (vault.hasVault()) lockScreen(root, unlocked, () => setupScreen(root, unlocked));
  else setupScreen(root, unlocked);
}

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) toast('NetWorth+ was updated. Close and reopen it to use the new version.');
      });
    });
  }).catch(() => {});
}

boot();
