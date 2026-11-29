// Month-by-month debt payoff simulator. Assumptions: you pay a fixed monthly budget toward
// debt, make no new card purchases, interest is APR/12 on the month's opening balance, and
// 0% promos switch to the rate you enter when they end. A deferred-interest promo that is
// not paid off by its deadline is charged the interest it built up (from the start of the
// simulation, so the real charge can be higher).
import { addMonths, monthKey, todayStr, sum } from './util.js';

const EPS = 0.005;
const total = (d) => sum(d.buckets, (b) => Math.max(0, b.bal));

export function simulate(model, opts) {
  const startKey = opts.startKey || addMonths(monthKey(todayStr()), 1);
  const maxMonths = opts.maxMonths || 360;
  const postApr = opts.postApr || {};
  const D = [];
  for (const d of model.debts) {
    if (!(d.balance > EPS)) continue;
    const buckets = [];
    if (d.promoType === 'Deferred interest' && d.parts.length) {
      const parts = sum(d.parts, (p) => p.balance);
      const purchase = d.purchase != null ? d.purchase : Math.max(0, d.balance - parts);
      if (purchase > EPS) buckets.push({ kind: 'regular', bal: purchase, rate: d.apr, label: 'Regular balance' });
      d.parts.forEach((p, i) => buckets.push({ kind: 'deferred', bal: p.balance, rate: 0, deferredRate: d.apr, deadline: p.deadline, shadow: 0, label: 'Promo ' + (i + 1) }));
    } else if (d.promoActive && d.promoEnd && /0%/.test(d.promoType)) {
      const after = postApr[d.name] != null ? postApr[d.name] : (opts.defaultPostApr != null ? opts.defaultPostApr : 0.25);
      buckets.push({ kind: 'zero', bal: d.balance, rate: 0, until: d.promoEnd, postRate: after, label: '0% promo' });
    } else {
      buckets.push({ kind: 'regular', bal: d.balance, rate: d.apr, label: 'Balance' });
    }
    D.push({ name: d.name, min: Math.max(0, d.payment || 0), buckets, interest: 0, paid: 0, payoff: null });
  }

  const months = [];
  const events = [];
  let under = false;
  const first0 = startKey + '-01';

  if (opts.lump > EPS) {
    const left = allocate(D, opts.lump, opts, first0, { lump: true });
    const used = opts.lump - left;
    events.push({ key: startKey, type: 'lump', amount: used });
  }

  for (let m = 0; m < maxMonths; m++) {
    const key = addMonths(startKey, m);
    const first = key + '-01';
    let interest = 0;
    const ev = [];
    for (const d of D) {
      for (const b of d.buckets) {
        b.paidThis = 0;
        if (b.kind === 'zero' && first > b.until) {
          if (b.bal > EPS) ev.push({ key, type: 'promo_end', debt: d.name, amount: b.bal, rate: b.postRate });
          b.kind = 'regular'; b.rate = b.postRate;
        }
        if (b.kind === 'deferred') {
          if (first > b.deadline) {
            if (b.bal > EPS) {
              ev.push({ key, type: 'deferred_hit', debt: d.name, label: b.label, amount: b.shadow, left: b.bal });
              b.bal += b.shadow; interest += b.shadow; d.interest += b.shadow;
            }
            b.kind = 'regular'; b.rate = b.deferredRate; b.shadow = 0;
          } else if (b.bal > EPS) {
            b.shadow += b.bal * b.deferredRate / 12;
          }
        }
        if (b.kind === 'regular' && b.rate > 0 && b.bal > EPS) {
          const i = b.bal * b.rate / 12;
          b.bal += i; interest += i; d.interest += i;
        }
      }
    }

    let paid = 0;
    for (const d of D) {
      const t = total(d);
      if (t <= EPS) continue;
      const p = payDebt(d, Math.min(d.min, t), first, 'min');
      paid += p;
    }
    const budget = Math.max(0, opts.budget || 0);
    if (budget < paid - 0.01) under = true;
    let extra = Math.max(0, budget - paid);
    const before = extra;
    extra = allocate(D, extra, opts, first, {});
    paid += before - extra;

    const perDebt = {};
    for (const d of D) {
      perDebt[d.name] = total(d);
      if (d.payoff == null && perDebt[d.name] <= EPS) { d.payoff = key; ev.push({ key, type: 'paid_off', debt: d.name }); }
    }
    events.push(...ev);
    const tot = sum(Object.values(perDebt));
    months.push({ key, total: tot, perDebt, interest, paid, events: ev });
    if (tot <= EPS) break;
  }

  const debtFree = months.length && months[months.length - 1].total <= EPS ? months[months.length - 1].key : null;
  return {
    months, events, under, debtFree, startKey,
    totalInterest: sum(months, (m) => m.interest),
    totalPaid: sum(months, (m) => m.paid) + (opts.lump || 0),
    debts: D.map((d) => ({ name: d.name, payoff: d.payoff, interest: d.interest, paid: d.paid }))
  };
}

// Pays `amount` into one debt and returns how much was used.
function payDebt(d, amount, first, mode, target) {
  let left = amount;
  const order = bucketOrder(d, first, mode, target);
  for (const b of order) {
    if (left <= EPS) break;
    const p = Math.min(left, Math.max(0, b.bal));
    b.bal -= p; b.paidThis = (b.paidThis || 0) + p; left -= p;
  }
  const used = amount - left;
  d.paid += used;
  return used;
}

// Minimums go to the lowest-rate balance first (common issuer practice); extra goes to the
// highest rate first, except in the two months before a deferred-interest deadline, when it
// goes to that promo balance (US card rules).
function bucketOrder(d, first, mode, target) {
  const live = d.buckets.filter((b) => b.bal > EPS);
  if (target) return [target].concat(live.filter((b) => b !== target));
  const soon = live.filter((b) => b.kind === 'deferred' && monthsUntil(first, b.deadline) <= 2).sort((a, b) => a.deadline.localeCompare(b.deadline));
  const rate = (b) => (b.kind === 'regular' ? b.rate : 0);
  if (mode === 'min') {
    return live.slice().sort((a, b) => rate(a) - rate(b) || String(a.deadline || '9').localeCompare(String(b.deadline || '9')));
  }
  return soon.concat(live.filter((b) => !soon.includes(b)).sort((a, b) => rate(b) - rate(a)));
}

function monthsUntil(first, deadline) {
  let n = 0;
  for (let k = first; k <= deadline && n < 600; k = addMonths(monthKey(k), 1) + '-01') n++;
  return n;
}

const rateNow = (d) => Math.max(0, ...d.buckets.filter((b) => b.bal > EPS).map((b) => (b.kind === 'regular' ? b.rate : 0)));

function strategyOrder(D, opts) {
  const live = D.filter((d) => total(d) > EPS);
  const aval = (a, b) => rateNow(b) - rateNow(a) || total(a) - total(b);
  if (opts.strategy === 'snowball') return live.sort((a, b) => total(a) - total(b));
  if (opts.strategy === 'custom' && Array.isArray(opts.order)) {
    const pos = (d) => { const i = opts.order.indexOf(d.name); return i < 0 ? 999 : i; };
    return live.sort((a, b) => pos(a) - pos(b) || aval(a, b));
  }
  return live.sort(aval);
}

// Spreads extra money across debts by strategy; returns what's left if everything is paid.
function allocate(D, amount, opts, first, { lump }) {
  let left = amount;
  if (left <= EPS) return left;
  if ((opts.strategy || 'smart') === 'smart') {
    // 1. Keep promo balances on pace to be gone by their deadline, earliest first.
    const maxOther = Math.max(0, ...D.flatMap((d) => d.buckets.filter((b) => b.kind === 'regular' && b.bal > EPS).map((b) => b.rate)));
    const needs = [];
    for (const d of D) {
      for (const b of d.buckets) {
        if (b.bal <= EPS) continue;
        if (b.kind === 'deferred' && first <= b.deadline) needs.push({ d, b, deadline: b.deadline });
        if (b.kind === 'zero' && first <= b.until && b.postRate >= maxOther) needs.push({ d, b, deadline: b.until });
      }
    }
    needs.sort((x, y) => x.deadline.localeCompare(y.deadline));
    for (const n of needs) {
      if (left <= EPS) break;
      const before = n.b.bal + (n.b.paidThis || 0);
      const want = lump ? n.b.bal : Math.max(0, before / monthsUntil(first, n.deadline) - (n.b.paidThis || 0));
      const give = Math.min(left, want, n.b.bal);
      if (give > EPS) left -= payDebt(n.d, give, first, 'extra', n.b);
    }
  }
  // 2. The rest by strategy order, rolling over as debts reach zero.
  for (const d of strategyOrder(D, opts)) {
    if (left <= EPS) break;
    left -= payDebt(d, Math.min(left, total(d)), first, 'extra');
  }
  return left;
}

// Net worth and cash month by month for a simulation result.
export function project(model, sim, p) {
  const out = [];
  let cash = model.summary.cash - (p.lump || 0);
  let nw = model.summary.netWorth;
  const n = p.months || 36;
  for (let m = 0; m < n; m++) {
    const sm = sim.months[m];
    const key = addMonths(sim.startKey, m);
    const sInt = cash > 0 ? cash * (p.apy || 0) / 12 : 0;
    cash += p.income - p.living - (sm ? sm.paid : 0) + sInt;
    nw += p.income - p.living - (sm ? sm.interest : 0) + sInt;
    out.push({ key, cash, nw });
  }
  return out;
}

export function minimumBudget(model) {
  return sum(model.debts.filter((d) => d.balance > EPS), (d) => d.payment || 0);
}
