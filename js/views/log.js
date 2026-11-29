import { h, clear, money2, signed, fmtDay, todayStr, monthKey, monthLabel, uid, toneOf, round2 } from '../util.js';
import { card, chip, empty, openSheet, field, select, moneyInput, parseMoney, confirmButton, toast } from '../ui.js';
import { ACTIONS, REFUND_TYPES, accountChoices, buildRows, rowCheck, effects, rowObj } from '../rules.js';
import { ruleCtx } from '../model.js';
import { S, enqueue, discard, retry, savePrefs } from '../store.js';

const ui = { q: '', month: '', type: '', account: '', limit: 150 };

export function logView(app) {
  const m = app.model;
  const months = [...new Set(m.log.filter((r) => r.date).map((r) => monthKey(r.date)))].sort().reverse();
  const list = h('div.entries');
  const draw = () => {
    clear(list);
    const q = ui.q.trim().toLowerCase();
    const rows = m.log.filter((r) =>
      (!ui.month || monthKey(r.date || '') === ui.month) &&
      (!ui.type || r.type === ui.type) &&
      (!ui.account || r.account === ui.account) &&
      (!q || `${r.type} ${r.account} ${r.amount} ${r.date} ${r.check}`.toLowerCase().includes(q)))
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.row - a.row);
    if (!rows.length) { list.append(empty('No entries match.')); return; }
    let lastDay = null;
    let group = null;
    rows.slice(0, ui.limit).forEach((r) => {
      if (r.date !== lastDay) {
        lastDay = r.date;
        group = h('div.day-group', h('div.day-head', r.date ? fmtDay(r.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'No date'));
        list.append(group);
      }
      group.append(entryRow(r, app));
    });
    if (rows.length > ui.limit) list.append(h('button.link.center', { type: 'button', onclick: () => { ui.limit += 300; draw(); } }, `Show more (${rows.length - ui.limit} left)`));
  };
  const search = h('input', { type: 'search', placeholder: 'Search entries', value: ui.q, 'aria-label': 'Search entries' });
  search.addEventListener('input', () => { ui.q = search.value; draw(); });
  const filters = h('div.filters',
    search,
    select([['', 'All months']].concat(months.map((k) => [k, monthLabel(k, true)])), ui.month, (v) => { ui.month = v; draw(); }, { 'aria-label': 'Month' }),
    select([['', 'All types']].concat(m.groups.types.map((t) => [t, t])), ui.type, (v) => { ui.type = v; draw(); }, { 'aria-label': 'Type' }),
    select([['', 'All accounts']].concat(m.groups.accounts.map((t) => [t, t])), ui.account, (v) => { ui.account = v; draw(); }, { 'aria-label': 'Account' }));
  draw();
  return h('div.view-col',
    pendingCard(app),
    card('Monthly Spending', { id: 'nw-log', sub: `${m.log.length} entries · ${m.meta.logFree != null ? m.meta.logFree + ' empty rows left' : ''}`, right: h('button.primary.small', { type: 'button', onclick: () => app.openAdd() }, '+ Add') },
      filters, list));
}

function entryRow(r, app) {
  const bad = r.check && r.check !== 'OK';
  return h('button.entry', { type: 'button', onclick: () => openEntry(app, r.row), 'aria-label': `${r.type} ${r.account} ${r.amount}` },
    h('div.entry-main', h('div.strong', r.type || '—'), h('div.muted.small', r.account || '—', bad ? null : effectText(r))),
    h('div.entry-side',
      h('div.mono', { class: bad ? '' : toneOf(r.nw) }, money2(r.amount)),
      bad ? chip(r.check, 'bad') : h('div.muted.small', 'Row ' + r.row)));
}

function effectText(r) {
  const parts = [];
  if (Math.abs(r.cash) > 0.004) parts.push(`cash ${signed(r.cash, 2)}`);
  if (Math.abs(r.debt) > 0.004) parts.push(`debt ${signed(r.debt, 2)}`);
  return parts.length ? ' · ' + parts.join(' · ') : '';
}

function pendingCard(app) {
  if (!S.queue.length) return null;
  return card('Waiting to sync', { id: 'nw-pending', sub: 'Saved on this device. They go to your sheet as soon as it’s reachable.' },
    h('div.list', S.queue.map((o) => h('div.list-row.pending', { class: o.error ? 'err' : '' },
      h('div',
        h('div.strong', o.label || o.kind),
        h('div.muted.small', describeOp(o)),
        o.error ? h('div.bad.small', o.error) : h('div.muted.small', 'Waiting…')),
      h('div.right.stack',
        o.error ? h('button.link', { type: 'button', onclick: () => retry(o.id) }, 'Retry') : null,
        confirmButton('Discard', 'Tap to discard', () => discard(o.id), 'link danger'))))));
}

function describeOp(o) {
  if (o.kind === 'add') return o.rows.map((r) => `${r[1]} ${money2(r[2])} · ${r[3]}`).join(' + ');
  if (o.kind === 'edit') return `Row ${o.row}: ${o.values[1]} ${money2(o.values[2])} · ${o.values[3]}`;
  return `Delete row ${o.row}`;
}

/* ------------------------------ add an entry ------------------------------ */

export function openAdd(app, actionId) {
  openSheet(actionId ? labelOf(actionId) : 'Add to your sheet', (close) => {
    const box = h('div');
    const pick = () => {
      clear(box);
      box.append(h('div.action-grid', ACTIONS.map((a) => h('button.action', { type: 'button', onclick: () => form(a.id) },
        h('div.strong', a.label), h('div.muted.small', a.hint)))));
    };
    const form = (id) => { clear(box); box.append(addForm(app, id, close, pick)); };
    if (actionId) form(actionId); else pick();
    return box;
  });
}

const labelOf = (id) => (ACTIONS.find((a) => a.id === id) || { label: 'Add' }).label;

function addForm(app, id, close, back) {
  const m = app.model;
  const g = m.groups;
  const ctx = ruleCtx(m);
  const f = { date: todayStr(), amount: '', account: '', from: '', to: '', principal: '', interest: '', payFrom: '', refundType: 'Card charge', type: g.types[0] };
  const banks = [...g.banks];
  f.payFrom = banks.includes(app.prefs.lastPayFrom) ? app.prefs.lastPayFrom : (banks.find((b) => /capital vault/i.test(b)) || banks[0] || '');
  const fields = h('div.form');
  const preview = h('div.preview');
  const saveBtn = h('button.primary.wide', { type: 'button' }, 'Save to sheet');

  const choices = () => accountChoices(id, g, f);
  const dateIn = h('input', { type: 'date', value: f.date, max: todayStr(), required: true });
  dateIn.addEventListener('input', () => { f.date = dateIn.value; update(); });
  const amountIn = moneyInput('', { 'aria-label': 'Amount' });
  amountIn.addEventListener('input', () => { f.amount = amountIn.value; update(); });

  const acctSel = h('select', { 'aria-label': 'Account' });
  const fillAccounts = () => {
    clear(acctSel);
    const opts = choices();
    opts.forEach((a) => acctSel.append(h('option', { value: a }, a)));
    if (!opts.includes(f.account)) f.account = opts[0] || '';
    acctSel.value = f.account;
  };
  acctSel.addEventListener('change', () => { f.account = acctSel.value; update(); });

  const kids = [field('Date', dateIn)];
  if (id === 'refund') {
    kids.push(field('Original type', select(REFUND_TYPES, f.refundType, (v) => { f.refundType = v; fillAccounts(); update(); })));
  }
  if (id === 'raw') {
    kids.push(field('Type', select(g.types, f.type, (v) => { f.type = v; update(); })));
  }
  if (id === 'transfer') {
    f.from = banks.find((b) => /forbright|saving/i.test(b)) || banks[0];
    f.to = banks.find((b) => b !== f.from) || banks[0];
    kids.push(field('From', select(banks, f.from, (v) => { f.from = v; update(); })));
    kids.push(field('To', select(banks, f.to, (v) => { f.to = v; update(); })));
    kids.push(field('Amount', amountIn));
  } else if (id === 'payloan') {
    fillAccounts();
    const pIn = moneyInput('', { 'aria-label': 'Principal' });
    const iIn = moneyInput('', { 'aria-label': 'Interest' });
    pIn.addEventListener('input', () => { f.principal = pIn.value; update(); });
    iIn.addEventListener('input', () => { f.interest = iIn.value; update(); });
    const hint = h('span');
    const setHint = () => {
      const d = m.debts.find((x) => x.name === f.account);
      clear(hint);
      if (d) hint.append(`Plan ${money2(d.payment)}. The sheet estimates ${money2(d.est.cycle)} of interest this cycle; use the split on your statement.`);
    };
    acctSel.addEventListener('change', setHint);
    setHint();
    kids.push(field('Loan', acctSel, hint));
    kids.push(h('div.two', field('Principal', pIn), field('Interest', iIn)));
  } else {
    fillAccounts();
    const label = { paycard: 'Card', card: 'Card', cardint: 'Card', income: 'Into', bank: 'Paid from', bill: 'Bill', savint: 'Account', groceries: 'Paid with', gas: 'Paid with', fun: 'Paid with', cashback: 'Credited to' }[id] || 'Account';
    kids.push(field(label, acctSel));
    kids.push(field(id === 'refund' ? 'Refund amount' : 'Amount', amountIn, id === 'raw' ? 'Use a minus sign for refunds or money out of an account in a Transfer.' : null));
  }
  if (['paycard', 'payloan', 'bill'].includes(id)) {
    kids.push(field('Paid from', select([['', 'Don’t record the bank']].concat(banks.map((b) => [b, b])), f.payFrom, (v) => { f.payFrom = v; update(); }),
      'Adds a Transfer row for the paying bank, as your sheet’s guide asks.'));
  }
  fields.append(...kids);

  function rows() {
    const amt = parseMoney(f.amount);
    const ff = Object.assign({}, f, { amount: amt });
    if (id === 'payloan') return buildRows(id, ff);
    if (!isFinite(amt) || amt === 0) return [];
    if (id !== 'raw' && id !== 'refund' && amt < 0) return null;
    return buildRows(id, ff);
  }

  function update() {
    clear(preview);
    const rs = rows();
    let problem = null;
    if (rs === null) problem = 'Enter a positive amount. Use Refund for money back.';
    else if (!rs.length) problem = id === 'payloan' ? 'Enter the principal and interest from your statement.' : 'Enter an amount.';
    else if (id === 'transfer' && f.from === f.to) problem = 'Pick two different accounts.';
    else if (!f.date) problem = 'Pick a date.';
    else if (f.date > todayStr()) problem = 'Your sheet ignores future dates.';
    if (rs && rs.length) {
      let cash = 0, debt = 0, nw = 0;
      const lines = rs.map((r) => {
        const o = rowObj(r);
        const fx = effects(o, ctx);
        cash += fx.cash; debt += fx.debt; nw += fx.nw;
        if (fx.check !== 'OK' && !problem) problem = `The sheet would flag this row: ${fx.check}`;
        return h('div.prow', h('span', o.type), h('span.muted', o.account), h('span.mono', money2(o.amount)), fx.check === 'OK' ? chip('OK', 'good') : chip(fx.check, 'bad'));
      });
      preview.append(h('div.ptitle', `${rs.length} row${rs.length > 1 ? 's' : ''} for Monthly Spending`), ...lines,
        h('div.peffect',
          h('span', 'Cash ', h('b', { class: toneOf(cash) }, signed(cash, 2))),
          h('span', 'Debt ', h('b', { class: toneOf(debt, false) }, signed(debt, 2))),
          h('span', 'Net worth ', h('b', { class: toneOf(nw) }, signed(nw, 2)))));
    }
    if (problem) preview.append(h('p.bad.small', problem));
    saveBtn.disabled = !!problem;
  }

  saveBtn.addEventListener('click', async () => {
    const rs = rows();
    if (!rs || !rs.length) return;
    saveBtn.disabled = true;
    if (f.payFrom && f.payFrom !== app.prefs.lastPayFrom) savePrefs({ lastPayFrom: f.payFrom });
    const label = `${labelOf(id)} ${money2(id === 'payloan' ? round2((parseMoney(f.principal) || 0) + (parseMoney(f.interest) || 0)) : Math.abs(parseMoney(f.amount)))}`;
    close();
    toast(navigator.onLine === false ? 'Saved on this device. It will sync when you’re online.' : 'Saving to your sheet…');
    enqueue({ id: uid(), kind: 'add', rows: rs, label });
  });

  update();
  return h('div',
    h('button.link.back', { type: 'button', onclick: back }, '‹ All actions'),
    fields, preview, saveBtn);
}

/* --------------------------- edit or delete a row -------------------------- */

export function openEntry(app, rowNum) {
  const m = app.model;
  const r = m.log.find((x) => x.row === rowNum);
  if (!r) { toast('That row isn’t in the latest data.', 'bad'); return; }
  const ctx = ruleCtx(m);
  openSheet(`Row ${r.row}`, (close) => {
    const f = { date: r.date, type: r.type, amount: r.amount, account: r.account };
    const preview = h('div.preview');
    const dateIn = h('input', { type: 'date', value: f.date, max: todayStr() });
    dateIn.addEventListener('input', () => { f.date = dateIn.value; upd(); });
    const amountIn = moneyInput(f.amount);
    amountIn.addEventListener('input', () => { f.amount = parseMoney(amountIn.value); upd(); });
    const types = m.groups.types.includes(f.type) ? m.groups.types : [f.type].concat(m.groups.types);
    const accts = m.groups.accounts.includes(f.account) ? m.groups.accounts : [f.account].concat(m.groups.accounts);
    const save = h('button.primary', { type: 'button' }, 'Save changes');
    function upd() {
      clear(preview);
      const fx = effects(f, ctx);
      preview.append(
        h('div.peffect',
          h('span', 'Cash ', h('b', { class: toneOf(fx.cash) }, signed(fx.cash, 2))),
          h('span', 'Debt ', h('b', { class: toneOf(fx.debt, false) }, signed(fx.debt, 2))),
          h('span', 'Net worth ', h('b', { class: toneOf(fx.nw) }, signed(fx.nw, 2)))),
        fx.check === 'OK' ? null : h('p.bad.small', `The sheet would flag this row: ${fx.check || 'incomplete'}`));
      const same = f.date === r.date && f.type === r.type && Math.abs(f.amount - r.amount) < 0.005 && f.account === r.account;
      save.disabled = fx.check !== 'OK' || same || !isFinite(f.amount) || f.amount === 0;
    }
    const expect = [r.date, r.type, r.amount, r.account];
    save.addEventListener('click', () => {
      close();
      enqueue({ id: uid(), kind: 'edit', row: r.row, expect, values: [f.date, f.type, round2(f.amount), f.account], label: `Edit row ${r.row}` });
    });
    const del = confirmButton('Delete row', 'Tap again to delete', () => {
      close();
      enqueue({ id: uid(), kind: 'delete', row: r.row, expect, label: `Delete row ${r.row}` });
    });
    upd();
    return h('div.form',
      h('p.muted.small', `Sheet check: ${r.check || 'empty'}. Changes only touch Date, Type, Amount and Account in this row.`),
      field('Date', dateIn),
      field('Type', select(types, f.type, (v) => { f.type = v; upd(); })),
      field('Amount', amountIn),
      field('Account / bill', select(accts, f.account, (v) => { f.account = v; upd(); })),
      preview,
      h('div.btn-row', save, del));
  });
}
