// Shared UI pieces: cards, tiles, chips, bottom sheets, toasts and form fields.
import { h, clear } from './util.js';

export function card(title, opts, ...kids) {
  if (opts == null || typeof opts !== 'object' || opts instanceof Node || Array.isArray(opts)) { if (opts != null) kids.unshift(opts); opts = {}; }
  return h('section.card', { id: opts.id, class: opts.class },
    title || opts.right ? h('div.card-head', title ? h('h2', title) : null, opts.right || null) : null,
    opts.sub ? h('p.card-sub', opts.sub) : null,
    ...kids);
}

export function tile(label, value, sub, opts = {}) {
  return h('div.tile', { class: opts.class, id: opts.id },
    h('div.tile-label', label),
    h('div.tile-value', { class: opts.tone || '', dataset: opts.live ? { live: opts.live } : undefined }, value),
    sub != null ? h('div.tile-sub', sub) : null);
}

export const chip = (text, tone) => h('span.chip', { class: tone || '' }, text);

export function bar(fraction, tone) {
  const f = Math.max(0, Math.min(1, fraction || 0));
  return h('div.bar', h('div.bar-fill', { class: tone || '', style: { width: (f * 100).toFixed(1) + '%' } }));
}

export function empty(text) { return h('p.empty', text); }

let toastBox = null;
export function toast(text, level = '') {
  if (!toastBox) { toastBox = h('div.toasts', { role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = h('div.toast', { class: level }, text);
  toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, level === 'bad' ? 6000 : 3200);
}

// Bottom sheet on phones, centered dialog on wide screens.
export function openSheet(title, build) {
  const prev = document.activeElement;
  const body = h('div.sheet-body');
  const closeBtn = h('button.icon-btn', { type: 'button', 'aria-label': 'Close' }, '✕');
  const sheet = h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div.sheet-head', h('h2', title), closeBtn), body);
  const wrap = h('div.sheet-wrap', sheet);
  const close = () => {
    wrap.classList.add('out');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => wrap.remove(), 200);
    if (prev && prev.focus) prev.focus();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  closeBtn.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.append(wrap);
  const content = build(close);
  body.append(content);
  requestAnimationFrame(() => {
    wrap.classList.add('in');
    const f = sheet.querySelector('input, select, button.primary');
    if (f && window.matchMedia('(min-width: 700px)').matches) f.focus();
  });
  return close;
}

export function field(label, control, hint) {
  return h('label.field', h('span.field-label', label), control, hint ? h('span.field-hint', hint) : null);
}

export function select(options, value, onChange, attrs = {}) {
  const el = h('select', attrs, options.map((o) => {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    return h('option', { value: v, selected: v === value }, t);
  }));
  if (value != null) el.value = value;
  if (onChange) el.addEventListener('change', () => onChange(el.value));
  return el;
}

export function segmented(options, value, onChange, label) {
  const box = h('div.seg', { role: 'radiogroup', 'aria-label': label || '' });
  const draw = (v) => {
    clear(box);
    options.forEach(([val, text]) => {
      box.append(h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(val === v), class: val === v ? 'on' : '',
        onclick: () => { draw(val); onChange(val); }
      }, text));
    });
  };
  draw(value);
  return box;
}

// Two-step button: first tap arms it, second tap confirms.
export function confirmButton(label, confirmLabel, onConfirm, cls = 'danger') {
  const b = h('button', { type: 'button', class: cls }, label);
  let armed = false;
  let timer;
  b.addEventListener('click', () => {
    if (!armed) {
      armed = true; b.textContent = confirmLabel; b.classList.add('armed');
      timer = setTimeout(() => { armed = false; b.textContent = label; b.classList.remove('armed'); }, 4000);
      return;
    }
    clearTimeout(timer);
    onConfirm();
  });
  return b;
}

export function moneyInput(value, attrs = {}) {
  return h('input', Object.assign({ type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', value: value == null ? '' : String(value) }, attrs));
}

export function parseMoney(s) {
  const n = Number(String(s).replace(/[$,\s]/g, '').replace('−', '-'));
  return isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}
