// Small helpers: formatting, dates and a DOM builder that never injects HTML.

const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (n) => (n == null || !isFinite(n) ? '—' : fixMinus(usd0.format(Math.round(n))));
export const money2 = (n) => (n == null || !isFinite(n) ? '—' : fixMinus(usd2.format(n)));
export const moneyN = (n, dp) => (n == null || !isFinite(n) ? '—' : fixMinus(new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: dp, maximumFractionDigits: dp }).format(n)));
export const signed = (n, dp = 0) => {
  if (n == null || !isFinite(n)) return '—';
  const s = dp ? money2(Math.abs(n)) : money(Math.abs(n));
  if (Math.abs(n) < (dp ? 0.005 : 0.5)) return s;
  return (n > 0 ? '+' : '−') + s;
};
export const pct = (n, dp = 2) => (n == null || !isFinite(n) ? '—' : (n * 100).toFixed(dp).replace(/\.?0+$/, '') + '%');
export const compact = (n) => {
  if (n == null || !isFinite(n)) return '—';
  const a = Math.abs(n);
  const s = a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1e4 ? (a / 1e3).toFixed(1) + 'K' : a >= 1e3 ? (a / 1e3).toFixed(2) + 'K' : a.toFixed(0);
  return (n < 0 ? '−$' : '$') + s.replace(/\.0+([KM])$/, '$1');
};
function fixMinus(s) { return s.replace('-', '−'); }

// Dates are 'yyyy-mm-dd' strings in the sheet's time zone; treat them as local calendar days.
export function parseDay(s) {
  if (!s) return null;
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  if (!y) return null;
  return new Date(y, m - 1, d);
}
export function dayStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const todayStr = () => dayStr(new Date());
export const monthKey = (s) => String(s).slice(0, 7);
export function addDays(s, n) { const d = parseDay(s); d.setDate(d.getDate() + n); return dayStr(d); }
export function daysBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }
export function monthLabel(key, long) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  if (long) return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return d.toLocaleDateString('en-US', { month: 'short' }) + ' ’' + String(y).slice(2);
}
export function fmtDay(s, opts) {
  const d = parseDay(s);
  if (!d) return '—';
  return d.toLocaleDateString('en-US', opts || { month: 'short', day: 'numeric', year: 'numeric' });
}
export function fmtShortDay(s) { return fmtDay(s, { month: 'short', day: 'numeric' }); }
export function daysInMonth(key) { const [y, m] = key.split('-').map(Number); return new Date(y, m, 0).getDate(); }
export function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
export function ago(ms) {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}

export function uid() {
  const a = crypto.getRandomValues(new Uint8Array(10));
  return 'o' + Array.from(a, (b) => (b % 36).toString(36)).join('');
}

// h('div.card#id', {onclick, class, ...}, children...)
export function h(sel, attrs, ...kids) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs != null) kids.unshift(attrs);
    attrs = {};
  }
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') String(v).split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function toneOf(n, goodWhenPositive = true) {
  if (n == null || Math.abs(n) < 0.005) return '';
  return (n > 0) === goodWhenPositive ? 'good' : 'bad';
}

export function sum(arr, f = (x) => x) { let s = 0; for (const x of arr) s += f(x) || 0; return s; }
export function groupBy(arr, f) { const m = new Map(); for (const x of arr) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; }
export const round2 = (n) => Math.round(n * 100) / 100;
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
