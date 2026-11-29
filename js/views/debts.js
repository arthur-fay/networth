import { h, money, money2, moneyN, signed, pct, fmtDay, fmtShortDay, monthLabel, sum, toneOf, daysBetween, todayStr } from '../util.js';
import { card, tile, chip, bar } from '../ui.js';
import { liveNow, promoPlan, debtSeries, dueInfo } from '../model.js';
import { simulate, minimumBudget } from '../sim.js';
import { makeChart, palette, lineOpts } from '../charts.js';

export function debtsView(app) {
  const m = app.model;
  const now = liveNow(m);
  const open = m.debts.filter((d) => d.balance > 0.005);
  const total = sum(open, (d) => d.balance);
  const wapr = total ? sum(open, (d) => d.balance * d.apr) / total : 0;
  const plans = promoPlan(m, app.prefs);
  const atPlan = simulate(m, { budget: minimumBudget(m), strategy: 'avalanche', postApr: app.prefs.postApr, defaultPostApr: 0.25 });
  const startTotal = sum(m.debts, (d) => d.startBalance);

  const chartBox = h('div.chart.tall', h('canvas', { 'aria-label': 'Debt balance by account since tracking began', role: 'img' }));
  const top = h('div.tiles',
    tile('Total debt', money2(now.debt), `${signed(total - startTotal)} since ${fmtShortDay(m.startDate)}`, { live: 'debt', tone: '' }),
    tile('Cards', money2(sum(open.filter((d) => d.kind === 'card'), (d) => d.balance)), `${open.filter((d) => d.kind === 'card').length} cards`),
    tile('Loans', money2(sum(open.filter((d) => d.kind === 'loan'), (d) => d.balance)), `${open.filter((d) => d.kind === 'loan').length} loans`),
    tile('Average APR now', pct(wapr), 'Weighted by balance, promos at 0%'));

  const view = h('div.view-col',
    top,
    card('Debt over time', { id: 'nw-debt-chart', sub: 'Balances by account, from your logged changes' }, chartBox),
    card('Paying only the plan amounts', { id: 'nw-debt-plan', sub: `${money2(minimumBudget(m))} a month, no extra` },
      h('p', atPlan.debtFree ? `Debt-free in ${monthLabel(atPlan.debtFree, true)}, paying about ${money(atPlan.totalInterest)} in interest.` : 'At the plan amounts, these debts are never paid off.'),
      h('p.muted.small', 'Assumes no new card purchases, and 25% APR after each 0% promo unless you set a rate in Plan.'),
      h('button.link', { type: 'button', onclick: () => app.go('plan') }, 'Try a faster plan')),
    h('div.debt-grid', open.map((d) => debtCard(d, m, now, plans, atPlan))),
    m.debts.filter((d) => d.balance <= 0.005).length ? card('Paid off', { id: 'nw-paid-off' },
      h('div.list', m.debts.filter((d) => d.balance <= 0.005).map((d) => h('div.list-row', h('div', h('div.strong', d.name), h('div.muted.small', `${pct(d.apr)} APR · was ${money2(d.startBalance)} on ${fmtShortDay(m.startDate)}`)), chip('Paid off', 'good'))))) : null);

  requestAnimationFrame(() => drawChart(chartBox.firstChild, m));
  return view;
}

function debtCard(d, m, now, plans, atPlan) {
  const due = dueInfo(d);
  const bill = m.bills.find((b) => b.name === d.name);
  const change = d.balance - d.startBalance;
  const paidDown = d.startBalance > 0 ? Math.max(0, -change) / d.startBalance : 0;
  const myPromos = plans.filter((p) => p.debt === d.name);
  const payoff = (atPlan.debts.find((x) => x.name === d.name) || {}).payoff;
  return h('section.card.debt', { id: 'debt-' + d.name.replace(/\W+/g, '-').toLowerCase() },
    h('div.card-head', h('h2', d.name), h('div.chips', chip(d.type, 'muted'), d.promoActive ? chip(d.promoType, d.promoType === 'Deferred interest' ? 'warn' : 'accent') : null)),
    h('div.debt-bal', money2(d.balance)),
    h('div.bar-label', h('span', change <= 0 ? `Down ${money2(-change)} since ${fmtShortDay(m.startDate)}` : `Up ${money2(change)} since ${fmtShortDay(m.startDate)}`), h('span.muted', `from ${money2(d.startBalance)}`)),
    bar(change <= 0 ? paidDown : 1, change <= 0 ? 'good' : 'bad'),
    h('div.kv',
      h('div', h('span', 'APR'), h('b', pct(d.apr))),
      h('div', h('span', 'Plan payment'), h('b', money2(d.payment))),
      due ? h('div', h('span', 'Next due'), h('b', `${fmtShortDay(due.next)} · ${due.days} days`)) : null,
      bill ? h('div', h('span', 'Logged this month'), h('b', { class: bill.remaining > 0.005 ? 'warn' : 'good' }, bill.remaining > 0.005 ? `${money2(bill.remaining)} still to log` : money2(bill.paid))) : null,
      h('div', h('span', 'Interest per day'), h('b', money2(d.est.perDay))),
      h('div', h('span', 'Interest today'), h('b.mono', { dataset: { live: 'debtToday:' + d.name } }, moneyN(now.perDebtToday[d.name], 6))),
      h('div', h('span', `Interest charged since ${fmtShortDay(m.startDate)}`), h('b', money2(sum(m.log.filter((r) => r.check === 'OK' && r.account === d.name && r.date >= m.startDate && (r.type === 'Interest' || r.type === 'Card interest')), (r) => r.amount)))),
      h('div', h('span', 'Paid off at plan amount'), h('b', payoff ? monthLabel(payoff, true) : 'Not at this rate'))),
    myPromos.length ? h('div.promos', myPromos.map((p) => h('div.promo', { class: p.daysLeft <= 60 ? 'bad' : p.daysLeft <= 150 ? 'warn' : '' },
      h('div.strong', `${p.label}: ${money2(p.balance)}`),
      h('div.small', `${p.kind} until ${fmtDay(p.deadline)} · ${p.daysLeft} days left`),
      h('div.small', `${money2(p.perMonth)} a month for ${p.payments} payment${p.payments > 1 ? 's' : ''} clears it in time.`),
      p.kind === 'Deferred interest' ? h('div.small.muted', 'If any of it is left after the deadline, interest is charged back to the purchase date.') : null))) : null,
    d.promoCheck && !/upcoming|expired/i.test(d.promoCheck) ? h('p.muted.small', d.promoCheck) : null);
}

function drawChart(canvas, m) {
  const series = debtSeries(m);
  const names = Object.keys(series).filter((n) => series[n].some((p) => p.balance > 0.005));
  if (!names.length) return;
  const labels = series[names[0]].map((p) => fmtShortDay(p.day));
  const pal = palette();
  makeChart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: names.map((n, i) => ({
        label: n, data: series[n].map((p) => Math.max(0, p.balance)),
        borderColor: pal[i % pal.length], backgroundColor: pal[i % pal.length] + '55', fill: true, stepped: true
      }))
    },
    options: lineOpts({ stacked: true, beginAtZero: true })
  });
}
