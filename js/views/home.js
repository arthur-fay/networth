import { h, money, money2, moneyN, signed, pct, fmtDay, fmtShortDay, monthKey, todayStr, daysInMonth, toneOf, sum } from '../util.js';
import { card, tile, chip, bar, empty } from '../ui.js';
import { monthly, alerts, liveNow } from '../model.js';

export function homeView(app) {
  const m = app.model;
  const now = liveNow(m);
  const months = monthly(m);
  const curKey = monthKey(m.asOf);
  const cur = months.find((x) => x.key === curKey) || { income: 0, spending: 0, debtPayments: 0, cash: 0, nw: 0 };
  const sinceStart = m.summary.netWorth - m.startNetWorth;

  const hero = h('section.card.hero#nw-hero',
    h('div.hero-top', h('span.eyebrow', 'Net worth · live'), chip('Ticking with interest', 'muted')),
    h('div.hero-value', { dataset: { live: 'nw' } }, money2(now.netWorth)),
    h('p.hero-sub', `Recorded ${money2(m.summary.netWorth)} on ${fmtDay(m.asOf)}. The live figure adds your sheet’s running interest and savings estimates.`),
    h('div.chips',
      chip(`${signed(cur.nw)} this month`, toneOf(cur.nw)),
      chip(`${signed(sinceStart)} since ${fmtShortDay(m.startDate)}`, toneOf(sinceStart))));

  const tiles = h('div.tiles#nw-tiles',
    tile('Assets', money2(now.assets), `Cash ${money(m.summary.cash)}`, { live: 'assets' }),
    tile('Debt', money2(now.debt), `${m.debts.filter((d) => d.balance > 0.005).length} open balances`, { live: 'debt' }),
    tile('Cash flow · ' + monthName(curKey), signed(cur.cash), `${money(cur.income)} in · ${money(cur.spending)} spent`, { tone: toneOf(cur.cash) }),
    tile('Net cost per day', signed(now.netPerDay, 2), 'Interest minus savings earnings', { tone: toneOf(now.netPerDay) }));

  const quick = h('div.quick#nw-quick',
    [['card', 'Card purchase'], ['bank', 'Bank purchase'], ['income', 'Income'], ['paycard', 'Pay a card'], ['transfer', 'Transfer']]
      .map(([id, label]) => h('button.quick-btn', { type: 'button', onclick: () => app.openAdd(id) }, h('span.plus', '+'), label)));

  return h('div.view-grid',
    hero, quick, tiles,
    liveCard(m, now),
    monthCard(m, cur, curKey),
    billsCard(m, app),
    alertsCard(m, app),
    accountsCard(m, app));
}

function monthName(key) {
  const [y, mo] = key.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-US', { month: 'short' });
}

function liveCard(m, now) {
  const L = m.live;
  const rows = m.debts.filter((d) => d.est.perDay > 0).sort((a, b) => b.est.perDay - a.est.perDay).map((d) =>
    h('div.live-row',
      h('div', h('div.strong', d.name), h('div.muted.small', `${pct(d.apr)} APR · ${money2(d.est.perDay)}/day`)),
      h('div.mono', { dataset: { live: 'debtToday:' + d.name } }, moneyN(now.perDebtToday[d.name], 6))));
  const zero = m.debts.filter((d) => d.balance > 0.005 && d.est.perDay === 0);
  return card('Live interest', { id: 'nw-live', sub: 'Counting up every second from your sheet’s interest model.' },
    h('div.live-big',
      h('div', h('div.tile-label', 'Debt interest today'), h('div.live-num.bad', { dataset: { live: 'interestToday' } }, moneyN(now.interestToday, 5))),
      h('div', h('div.tile-label', 'Savings earned today'), h('div.live-num.good', { dataset: { live: 'savingsToday' } }, moneyN(now.savingsToday, 5)))),
    h('div.kv',
      h('div', h('span', `Interest since ${fmtShortDay(m.startDate)} (est.)`), h('b', { dataset: { live: 'accumulated' } }, money2(now.accumulated))),
      h('div', h('span', `Savings earned since ${fmtShortDay(m.startDate)} (est.)`), h('b', { dataset: { live: 'savingsAccumulated' } }, money2(now.savingsAccumulated))),
      h('div', h('span', 'Interest per day / month'), h('b', `${money2(L.debtPerDay)} / ${money(L.debtPerDay * 30.44)}`)),
      L.savings.apy ? h('div', h('span', `${L.savings.name} APY`), h('b', pct(L.savings.apy))) : null),
    rows.length ? h('div.live-list', rows) : null,
    zero.length ? h('p.muted.small', `No interest right now on ${zero.map((d) => d.name).join(', ')}.`) : null,
    h('p.muted.small', 'Estimates: balance × APR ÷ 365. Exact charges come from your statements.'));
}

function monthCard(m, cur, key) {
  const isCurrent = key === monthKey(todayStr());
  const dim = daysInMonth(key);
  const dayN = isCurrent ? Number(todayStr().slice(8, 10)) : dim;
  const perDay = cur.spending / Math.max(1, dayN);
  const projected = perDay * dim;
  const ratio = cur.income ? cur.spending / cur.income : 0;
  return card('This month', { id: 'nw-month', sub: new Date(Number(key.slice(0, 4)), Number(key.slice(5)) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) },
    h('div.kv',
      h('div', h('span', 'Income'), h('b.good', money2(cur.income))),
      h('div', h('span', 'Spending'), h('b', money2(cur.spending))),
      h('div', h('span', 'Debt payments'), h('b', money2(cur.debtPayments))),
      h('div', h('span', 'Cash in minus out'), h('b', { class: toneOf(cur.cash) }, signed(cur.cash, 2)))),
    h('div.bar-label', h('span', `Spent ${Math.round(ratio * 100)}% of income`), h('span.muted', `${money(perDay)}/day`)),
    bar(ratio, ratio > 1 ? 'bad' : ratio > 0.85 ? 'warn' : 'good'),
    isCurrent ? h('p.muted.small', `At this pace, ${monthName(key)} spending ends near ${money(projected)}.`) : null);
}

function billsCard(m, app) {
  if (!m.bills.length) return card('Bills', { id: 'nw-bills' }, empty('No bills set in Monthly Recurring.'));
  const items = m.bills.map((b) => {
    const debt = m.debts.find((d) => d.name === b.name);
    const nextDue = nextDate(b.day);
    return { b, open: b.remaining > 0.005, nextDue, debt };
  }).sort((x, y) => (y.open - x.open) || x.nextDue.localeCompare(y.nextDue));
  return card('Bills', { id: 'nw-bills', sub: `Planned ${money2(sum(m.bills, (b) => b.amount))} a month` },
    h('div.list', items.map(({ b, open, nextDue }) => h('div.list-row',
      h('div', h('div.strong', b.name), h('div.muted.small', open ? `Was due ${fmtShortDay(b.date)}` : `Next due ${fmtShortDay(nextDue)}`)),
      h('div.right', h('div.mono', money2(open ? b.remaining : b.amount)),
        open ? chip('Not logged', 'warn') : chip(b.paid >= b.amount ? 'Paid' : 'Logged', 'good'))))),
    h('button.link', { type: 'button', onclick: () => app.openAdd('bill') }, 'Log a bill payment'));
}

function nextDate(dayOfMonth) {
  const t = new Date();
  const want = Math.max(1, Math.min(31, Number(dayOfMonth) || 1));
  const at = (y, mo) => new Date(y, mo, Math.min(want, new Date(y, mo + 1, 0).getDate()));
  let x = at(t.getFullYear(), t.getMonth());
  if (x < new Date(t.getFullYear(), t.getMonth(), t.getDate())) x = at(t.getFullYear(), t.getMonth() + 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

function alertsCard(m, app) {
  const list = alerts(m, app.prefs);
  return card('Worth a look', { id: 'nw-alerts', right: list.length ? chip(String(list.length), 'warn') : chip('All clear', 'good') },
    list.length ? h('div.alerts', list.slice(0, 6).map((a) => alertRow(a, app))) : empty('Nothing needs attention.'),
    list.length > 6 ? h('button.link', { type: 'button', onclick: () => app.go('insights', 'checks') }, `See all ${list.length}`) : null);
}

export function alertRow(a, app) {
  return h('div.alert', { class: a.level },
    h('div.alert-text', h('div.strong', a.title), h('div.muted.small', a.detail)),
    h('div.alert-actions',
      a.row ? h('button.link', { type: 'button', onclick: () => app.openEntry(a.row) }, 'Open') : null,
      h('button.link', { type: 'button', onclick: () => app.dismiss(a.id), 'aria-label': 'Dismiss ' + a.title }, 'Dismiss')));
}

function accountsCard(m, app) {
  const banks = m.banks.filter((b) => b.recorded != null);
  return card('Accounts', { id: 'nw-accounts', sub: 'Recorded balances from your sheet' },
    h('div.list', banks.map((b) => h('div.list-row',
      h('div', h('div.strong', b.name), h('div.muted.small', `${signed(b.recorded - b.start)} since ${fmtShortDay(m.startDate)}`)),
      h('div.mono', money2(b.recorded))))),
    Math.abs(m.unassigned) > 0.005 ? h('p.muted.small', `${money2(m.unassigned)} of payments isn’t assigned to a bank yet.`) : null,
    h('div.list', m.debts.filter((d) => d.balance > 0.005).map((d) => h('div.list-row.click', { onclick: () => app.go('debts'), role: 'button', tabindex: 0 },
      h('div', h('div.strong', d.name), h('div.muted.small', `${d.type} · ${pct(d.apr)} APR`)),
      h('div.mono.bad', money2(-d.balance))))));
}
