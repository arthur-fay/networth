import { h, clear, money, money2, signed, pct, monthLabel, fmtDay, sum, toneOf, round2, clamp } from '../util.js';
import { card, chip, segmented, field, moneyInput, parseMoney, empty } from '../ui.js';
import { averages, promoPlan } from '../model.js';
import { simulate, project, minimumBudget } from '../sim.js';
import { makeChart, palette, lineOpts, color } from '../charts.js';
import { savePrefs } from '../store.js';

const STRATEGIES = [
  ['smart', 'Promo-smart'],
  ['avalanche', 'Highest rate'],
  ['snowball', 'Smallest balance'],
  ['custom', 'My order']
];
const CAP = 1000;

export function planView(app) {
  const m = app.model;
  const avg = averages(m, CAP);
  const minB = minimumBudget(m);
  const promos = promoPlan(m, app.prefs);
  const zeroCards = m.debts.filter((d) => d.balance > 0.005 && d.promoActive && /0%/.test(d.promoType));
  const saved = app.prefs.plan || {};
  const open = m.debts.filter((d) => d.balance > 0.005);
  const P = {
    budget: saved.budget != null ? saved.budget : Math.max(minB, Math.round(avg.debtPayments / 25) * 25),
    strategy: saved.strategy || 'smart',
    lump: saved.lump || 0,
    order: (saved.order || []).filter((n) => open.some((d) => d.name === n)),
    income: saved.income != null ? saved.income : Math.round(avg.income),
    living: saved.living != null ? saved.living : Math.round(avg.livingCapped),
    postApr: Object.assign({}, app.prefs.postApr)
  };
  open.forEach((d) => { if (!P.order.includes(d.name)) P.order.push(d.name); });
  zeroCards.forEach((d) => { if (P.postApr[d.name] == null) P.postApr[d.name] = 0.25; });
  const floor = app.prefs.floor || 0;
  const cashRoom = Math.max(0, m.summary.cash - floor);
  P.lump = Math.min(P.lump, cashRoom);

  const results = h('div.view-col#plan-results');
  let saveTimer;
  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => savePrefs({ plan: { budget: P.budget, strategy: P.strategy, lump: P.lump, order: P.order, income: P.income, living: P.living }, postApr: P.postApr }), 600);
  };
  let coverRef = null;
  const recalc = () => {
    if (coverRef) coverRef.textContent = `What income covers (${money(Math.max(0, P.income - P.living))})`;
    drawResults(results, m, P, { minB, floor, avg });
    persist();
  };

  // Budget slider + box
  const maxB = Math.max(minB + 4000, Math.ceil((P.budget + 1000) / 100) * 100);
  const bRange = h('input', { type: 'range', min: Math.floor(minB), max: maxB, step: 25, value: P.budget, 'aria-label': 'Monthly debt budget' });
  const bBox = moneyInput(P.budget, { 'aria-label': 'Monthly debt budget amount', class: 'num-box' });
  bRange.addEventListener('input', () => { P.budget = Number(bRange.value); bBox.value = P.budget; recalc(); });
  bBox.addEventListener('change', () => { const v = parseMoney(bBox.value); if (isFinite(v)) { P.budget = Math.max(0, v); bRange.value = clamp(P.budget, minB, maxB); recalc(); } });

  const lRange = h('input', { type: 'range', min: 0, max: Math.floor(cashRoom), step: 50, value: P.lump, 'aria-label': 'Lump sum from savings' });
  const lOut = h('b', money(P.lump));
  const lLeft = h('span.muted.small');
  const setLumpText = () => { lOut.textContent = money(P.lump); lLeft.textContent = `Leaves ${money(m.summary.cash - P.lump)} in cash (your floor is ${money(floor)}).`; };
  lRange.addEventListener('input', () => { P.lump = Number(lRange.value); setLumpText(); recalc(); });
  setLumpText();

  const orderBox = h('div.order');
  const drawOrder = () => {
    clear(orderBox);
    if (P.strategy !== 'custom') return;
    P.order.forEach((n, i) => orderBox.append(h('div.order-row',
      h('span', `${i + 1}. ${n}`),
      h('span',
        h('button.icon-btn', { type: 'button', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { [P.order[i - 1], P.order[i]] = [P.order[i], P.order[i - 1]]; drawOrder(); recalc(); } }, '↑'),
        h('button.icon-btn', { type: 'button', 'aria-label': 'Move down', disabled: i === P.order.length - 1, onclick: () => { [P.order[i + 1], P.order[i]] = [P.order[i], P.order[i + 1]]; drawOrder(); recalc(); } }, '↓')))));
  };
  drawOrder();

  const aprFields = zeroCards.map((d) => {
    const inp = h('input', { type: 'text', inputmode: 'decimal', value: (P.postApr[d.name] * 100).toFixed(2), 'aria-label': `${d.name} APR after promo` });
    inp.addEventListener('change', () => { const v = Number(inp.value.replace('%', '')); if (isFinite(v) && v >= 0 && v < 100) { P.postApr[d.name] = v / 100; recalc(); } });
    return field(`${d.name} APR after ${fmtDay(d.promoEnd, { month: 'short', day: 'numeric', year: 'numeric' })}`, h('div.suffix', inp, h('span', '%')));
  });

  const inBox = moneyInput(P.income, { 'aria-label': 'Monthly income' });
  inBox.addEventListener('change', () => { const v = parseMoney(inBox.value); if (isFinite(v)) { P.income = v; recalc(); } });
  const livBox = moneyInput(P.living, { 'aria-label': 'Monthly living costs' });
  livBox.addEventListener('change', () => { const v = parseMoney(livBox.value); if (isFinite(v)) { P.living = v; recalc(); } });

  const promoNeed = sum(promos, (p) => p.perMonth) + sum(open.filter((d) => !promos.some((p) => p.debt === d.name)), (d) => d.payment);
  const coverBtn = h('button.chip-btn', { type: 'button', onclick: () => setBudget(Math.max(0, P.income - P.living)) });
  const setBudget = (v) => { P.budget = Math.max(0, Math.round(v / 25) * 25); bBox.value = P.budget; bRange.value = clamp(P.budget, minB, maxB); recalc(); };
  const quick = h('div.chips.wrap',
    h('button.chip-btn', { type: 'button', onclick: () => setBudget(minB) }, 'Minimums only'),
    promos.length ? h('button.chip-btn', { type: 'button', onclick: () => setBudget(Math.ceil(promoNeed)) }, `Clear promos on time (${money(promoNeed)})`) : null,
    coverBtn,
    h('button.chip-btn', { type: 'button', onclick: () => setBudget(P.budget + 250) }, '+$250 a month'));

  const controls = card('Your scenario', { id: 'plan-controls' },
    field('Monthly debt budget', h('div.range-row', bRange, bBox), `Plan minimums ${money2(minB)}. Your average since ${fmtDay(m.startDate, { month: 'short', day: 'numeric' })}: ${money(avg.debtPayments)} a month.`),
    quick,
    field('Strategy', segmented(STRATEGIES, P.strategy, (v) => { P.strategy = v; drawOrder(); recalc(); }, 'Strategy'),
      'Promo-smart keeps 0% and deferred-interest balances on pace to be gone by their deadlines, then pays the highest rate.'),
    orderBox,
    cashRoom > 0 ? field('Use savings now', h('div.range-row', lRange, lOut), null) : null,
    cashRoom > 0 ? lLeft : null,
    aprFields.length ? h('div.subhead', 'After the 0% promos end') : null,
    ...aprFields,
    aprFields.length ? h('p.muted.small', 'Your sheet doesn’t have these rates. Check each card’s statement; 25% is only a placeholder.') : null,
    h('div.subhead', 'For the net worth projection'),
    h('div.two', field('Income a month', inBox), field('Living costs a month', livBox)),
    h('p.muted.small', `Averages since ${fmtDay(m.startDate, { month: 'short', day: 'numeric' })}: income ${money(avg.income)}, living costs ${money(avg.livingCapped)}` +
      (avg.bigCount ? ` (leaving out ${avg.bigCount} purchase${avg.bigCount > 1 ? 's' : ''} of ${money(CAP)} or more, ${money(avg.bigTotal)} total).` : '.')));

  coverRef = coverBtn;
  recalc();
  return h('div.plan-layout', h('div.plan-left', controls, goalCard(m, avg)), results);
}

let charts = [];
function drawResults(box, m, P, ctx) {
  charts.forEach((c) => c && c.destroy());
  charts = [];
  clear(box);
  const opts = { budget: P.budget, strategy: P.strategy, order: P.order, lump: P.lump, postApr: P.postApr, defaultPostApr: 0.25 };
  const sim = simulate(m, opts);
  const base = simulate(m, { budget: ctx.minB, strategy: 'avalanche', lump: 0, postApr: P.postApr, defaultPostApr: 0.25 });
  const horizon = clamp(Math.max(sim.months.length, 12) + 12, 24, 72);
  const pj = project(m, sim, { income: P.income, living: P.living, months: horizon, apy: m.live.savings.apy || 0, lump: P.lump });
  const pjBase = project(m, base, { income: P.income, living: P.living, months: horizon, apy: m.live.savings.apy || 0, lump: 0 });

  const monthsTo = sim.debtFree ? sim.months.length : null;
  const sooner = sim.debtFree && base.debtFree ? base.months.length - sim.months.length : null;
  const saved = base.totalInterest - sim.totalInterest;
  const lowCash = pj.find((p) => p.cash < ctx.floor);
  const hits = sim.events.filter((e) => e.type === 'deferred_hit');
  const ends = sim.events.filter((e) => e.type === 'promo_end');

  const headline = card(null, { id: 'plan-headline', class: 'hero' },
    h('span.eyebrow', 'Result'),
    h('div.hero-value', sim.debtFree ? `Debt-free ${monthLabel(sim.debtFree, true)}` : 'Not paid off'),
    h('p.hero-sub', sim.debtFree
      ? `${monthsTo} month${monthsTo > 1 ? 's' : ''}${sooner != null ? `, ${sooner > 0 ? sooner + ' sooner than' : sooner < 0 ? -sooner + ' later than' : 'same as'} paying only the plan amounts` : ''}.`
      : 'At this budget the balances don’t reach zero within 30 years. Raise the budget.'),
    h('div.chips',
      chip(`Interest ${money(sim.totalInterest)}`, 'muted'),
      saved > 1 ? chip(`Saves ${money(saved)} in interest`, 'good') : null,
      P.lump ? chip(`${money(P.lump)} from savings now`, 'accent') : null));

  const warnings = [];
  if (sim.under) warnings.push(['bad', `The plan minimums (${money2(ctx.minB)}) are more than your budget, so the simulation pays the minimums.`]);
  hits.forEach((e) => warnings.push(['bad', `${e.debt} ${e.label}: ${money2(e.left)} still owed after its deadline, so at least ${money2(e.amount)} of deferred interest is charged in ${monthLabel(e.key, true)}.`]));
  ends.forEach((e) => warnings.push(['warn', `${e.debt}: ${money2(e.amount)} still owed when the 0% promo ends; it then costs ${pct(e.rate)} APR.`]));
  if (lowCash) warnings.push(['warn', `Cash falls below your ${money(ctx.floor)} floor in ${monthLabel(lowCash.key, true)} with ${money(P.income)} income and ${money(P.living)} living costs a month.`]);
  if (P.budget > P.income - P.living + 0.5) warnings.push(['warn', `This budget is ${money(P.budget - (P.income - P.living))} a month more than income leaves after living costs, so it draws down savings.`]);
  const warnCard = warnings.length
    ? card('Watch out', { id: 'plan-warnings' }, h('div.alerts', warnings.map(([lvl, t]) => h('div.alert', { class: lvl }, h('div.alert-text', t)))))
    : card('Watch out', { id: 'plan-warnings' }, h('p.good', 'Every promo is cleared before its deadline and cash stays above your floor.'));

  const balCanvas = h('canvas', { role: 'img', 'aria-label': 'Projected debt by account, compared with paying only the plan amounts' });
  const nwCanvas = h('canvas', { role: 'img', 'aria-label': 'Projected net worth and cash' });

  const payoffRows = sim.debts.slice().sort((a, b) => String(a.payoff || '9999').localeCompare(String(b.payoff || '9999'))).map((d) => {
    const b = base.debts.find((x) => x.name === d.name) || {};
    return h('tr', h('td', d.name), h('td', d.payoff ? monthLabel(d.payoff) : '—'), h('td.num', money(d.interest)), h('td.num.muted', b.payoff ? monthLabel(b.payoff) : '—'));
  });
  const timeline = sim.events.filter((e) => e.type !== 'promo_end' || e.amount > 0).slice(0, 40).map((e) => h('div.tl-row', { class: e.type === 'deferred_hit' ? 'bad' : e.type === 'paid_off' ? 'good' : '' },
    h('span.muted', monthLabel(e.key)),
    h('span', e.type === 'paid_off' ? `${e.debt} paid off` : e.type === 'lump' ? `${money(e.amount)} from savings goes to debt` : e.type === 'promo_end' ? `${e.debt} 0% ends with ${money(e.amount)} left` : `${e.debt} ${e.label}: deferred interest ${money(e.amount)}`)));

  const last = pj[pj.length - 1];
  box.append(
    headline,
    warnCard,
    card('Debt balance, month by month', { id: 'plan-balance', sub: 'Stacked by account. Dashed: plan amounts only.' }, h('div.chart.tall', balCanvas)),
    card('Payoff order', { id: 'plan-order' },
      h('div.table-wrap', h('table.tbl', h('thead', h('tr', h('th', 'Debt'), h('th', 'Paid off'), h('th.num', 'Interest'), h('th.num', 'Plan only'))), h('tbody', payoffRows))),
      timeline.length ? h('div.timeline', timeline) : null),
    card('Net worth and cash', { id: 'plan-networth', sub: `Next ${horizon} months with ${money(P.income)} income and ${money(P.living)} living costs a month` },
      h('div.chart.tall', nwCanvas),
      h('div.kv',
        h('div', h('span', `Net worth in ${monthLabel(last.key, true)}`), h('b', { class: toneOf(last.nw) }, money(last.nw))),
        h('div', h('span', 'With plan amounts only'), h('b', money(pjBase[pjBase.length - 1].nw))),
        h('div', h('span', `Cash in ${monthLabel(last.key, true)}`), h('b', { class: last.cash < ctx.floor ? 'bad' : '' }, money(last.cash))))),
    h('p.muted.small', 'Assumes a fixed monthly debt budget, no new card purchases, interest at APR ÷ 12 each month, and savings growing at your sheet’s APY. Deferred interest is counted only from today, so the real charge can be higher. This is an estimate, not financial advice.'));

  requestAnimationFrame(() => {
    const pal = palette();
    const names = sim.debts.map((d) => d.name);
    const n = Math.max(sim.months.length, Math.min(base.months.length, sim.months.length + 12));
    const labels = Array.from({ length: n }, (_, i) => monthLabel(addKey(sim.startKey, i)));
    charts.push(makeChart(balCanvas, {
      type: 'line',
      data: {
        labels,
        datasets: names.map((nm, i) => ({
          label: nm, data: labels.map((_, k) => (sim.months[k] ? sim.months[k].perDebt[nm] : 0)),
          borderColor: pal[i % pal.length], backgroundColor: pal[i % pal.length] + '55', fill: true, stack: 's'
        })).concat([{
          label: 'Plan amounts only', data: labels.map((_, k) => (base.months[k] ? base.months[k].total : null)),
          borderColor: color('--muted'), borderDash: [6, 4], fill: false, stack: 'base', pointRadius: 0
        }])
      },
      options: Object.assign(lineOpts({ stacked: true, beginAtZero: true }), {})
    }));
    charts.push(makeChart(nwCanvas, {
      type: 'line',
      data: {
        labels: pj.map((p) => monthLabel(p.key)),
        datasets: [
          { label: 'Net worth', data: pj.map((p) => p.nw), borderColor: pal[0], backgroundColor: pal[0] + '22', fill: false },
          { label: 'Net worth, plan only', data: pjBase.map((p) => p.nw), borderColor: color('--muted'), borderDash: [6, 4] },
          { label: 'Cash', data: pj.map((p) => p.cash), borderColor: pal[2] }
        ]
      },
      options: lineOpts({})
    }));
  });
}

function addKey(key, n) {
  const [y, mo] = key.split('-').map(Number);
  const d = new Date(y, mo - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function goalCard(m, avg) {
  const apy = m.live.savings.apy || 0;
  const r = apy / 12;
  const target = moneyInput(Math.max(1000, Math.round((avg.livingCapped * 3) / 100) * 100), { 'aria-label': 'Savings goal' });
  const months = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 240, value: 12, 'aria-label': 'Months to reach the goal' });
  const start = moneyInput(Math.round(m.summary.cash), { 'aria-label': 'Starting amount' });
  const out = h('div.kv');
  const calc = () => {
    const T = parseMoney(target.value);
    const n = Math.max(1, Math.min(240, Math.round(Number(months.value) || 1)));
    const S0 = parseMoney(start.value) || 0;
    clear(out);
    if (!isFinite(T) || T <= 0) { out.append(h('p.muted.small', 'Enter a goal amount.')); return; }
    const grow = Math.pow(1 + r, n);
    const need = r > 0 ? (T - S0 * grow) * r / (grow - 1) : (T - S0) / n;
    const earned = need > 0 ? T - S0 - need * n : S0 * grow - S0;
    out.append(
      h('div', h('span', 'Save each month'), h('b', need <= 0 ? 'Already there' : money2(need))),
      h('div', h('span', `Interest along the way (${pct(apy)} APY)`), h('b.good', money(Math.max(0, earned)))));
  };
  [target, months, start].forEach((el) => el.addEventListener('input', calc));
  calc();
  return card('Savings goal', { id: 'plan-goal', sub: `Grows at your ${m.live.savings.name} rate. The default goal is three months of living costs.` },
    h('div.two', field('Goal', target), field('Months', months)),
    field('Starting from', start, 'Defaults to your cash today.'),
    out);
}
