// Turns the sheet's raw tabs into one model the app can use, and works out the extra
// analytics. Every number starts from what the sheet itself calculated.
import { parseDay, dayStr, monthKey, addDays, daysBetween, sum, todayStr, addMonths } from './util.js';
import { rowObj, effects } from './rules.js';

const clean = (v) => String(v == null ? '' : v).replace(/​/g, '').trim();
const num = (v) => {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = clean(v).replace(/[$,]/g, '').replace('−', '-');
  if (!s) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
};
const isDay = (v) => /^\d{4}-\d{2}-\d{2}/.test(String(v));
const day = (v) => (isDay(v) ? String(v).slice(0, 10) : null);

function pairs(grid, lc, vc) {
  const m = new Map();
  for (const row of grid || []) {
    const k = clean(row[lc]);
    if (k && !m.has(k)) m.set(k, row[vc]);
  }
  return m;
}

// Finds a header row (two known titles side by side) and reads rows until a blank first cell.
function table(grid, col, h0, h1) {
  grid = grid || [];
  for (let r = 0; r < grid.length; r++) {
    if (clean(grid[r][col]) === h0 && clean(grid[r][col + 1]) === h1) {
      const heads = [];
      for (let c = col; c < grid[r].length && clean(grid[r][c]); c++) heads.push(clean(grid[r][c]));
      const rows = [];
      for (let i = r + 1; i < grid.length; i++) {
        if (!clean(grid[i][col])) break;
        const o = {};
        heads.forEach((hd, j) => { o[hd] = grid[i][col + j]; });
        rows.push(o);
      }
      return rows;
    }
  }
  return [];
}

function parsePromos(grid) {
  const out = new Map();
  let cur = null;
  for (const row of grid || []) {
    const k = clean(row[0]);
    const m = /^(.+?) promotions$/i.exec(k);
    if (m) { cur = { parts: [], purchase: null }; out.set(m[1], cur); continue; }
    if (!cur) continue;
    let p;
    if ((p = /^Promo (\d+) balance$/i.exec(k))) { (cur.parts[p[1] - 1] = cur.parts[p[1] - 1] || {}).balance = num(row[1]) || 0; continue; }
    if ((p = /^Promo (\d+) deadline$/i.exec(k))) { (cur.parts[p[1] - 1] = cur.parts[p[1] - 1] || {}).deadline = day(row[1]); continue; }
    if (/^Purchase balance$/i.test(k)) { cur.purchase = num(row[1]); continue; }
    if (/^Promo total$/i.test(k)) continue;
    cur = null;
  }
  for (const v of out.values()) v.parts = v.parts.filter((p) => p && p.balance > 0 && p.deadline);
  return out;
}

export function buildModel(raw) {
  const meta = raw.meta || {};
  const A = pairs(raw.calc, 0, 1);
  const R = pairs(raw.calc, 17, 18);
  const X = pairs(raw.calcExtra, 0, 1);
  const off = String(meta.offset || '').replace(/^([+-]\d\d)(\d\d)$/, '$1:$2');
  const startDate = day(A.get('Start date')) || '2000-01-01';
  const asOf = day(A.get('Balance date')) || day(meta.now) || todayStr();

  const summary = {
    cash: num(A.get('Cash')) || 0,
    otherAssets: num(A.get('Other assets')) || 0,
    assets: num(A.get('Total assets')) || 0,
    debt: num(A.get('Total debt')) || 0,
    netWorth: num(A.get('Net worth')) || 0
  };

  const promos = parsePromos(raw.debtDetails);
  const est = new Map(table(raw.calc, 17, 'Account', 'Estimate balance').map((r) => [clean(r.Account), r]));
  const acc = new Map(table(raw.calc, 17, 'Account', 'Accumulated estimate').map((r) => [clean(r.Account), r]));
  const debts = table(raw.calc, 0, 'Account', 'Type').filter((r) => clean(r.Account)).map((r) => {
    const name = clean(r.Account);
    const type = clean(r.Type);
    const i = est.get(name) || {};
    const a = acc.get(name) || {};
    const promoType = clean(r['Promo type']);
    const pr = promos.get(name);
    const start = num(r.Start) || 0;
    const adjustment = num(r.Adjustment) || 0;
    const movement = num(r.Movement) || 0;
    return {
      name, type, kind: /card/i.test(type) ? 'card' : 'loan',
      start, adjustment, movement, startBalance: start + adjustment,
      apr: num(r.APR) || 0,
      balance: num(r.Balance) != null ? num(r.Balance) : start + adjustment + movement,
      payment: num(r.Payment) || 0,
      dueDay: num(r['Due day']), dueDate: day(r['Due date']),
      promoEnd: day(r['Promo end']), promoType,
      promoActive: !!promoType && promoType !== 'Expired',
      term: num(r.Term), promoCheck: clean(r['Promo check']),
      est: {
        balance: num(i['Estimate balance']),
        perDay: num(i['Estimate / day']) || 0,
        perSecond: num(i['Estimate / second']) || 0,
        paidSinceStart: num(i['Paid since start']) || 0,
        paidThisCycle: num(i['Paid this cycle']) || 0,
        paidThisMonth: num(i['Paid this month']) || 0,
        accumulated: num(a['Accumulated estimate']) || 0,
        cycle: num(a['Estimate this cycle']) || 0,
        unposted: num(a['Unposted estimate (current)']) != null ? num(a['Unposted estimate (current)']) : (num(a['Unposted estimate (view)']) || 0),
        today: num(a['Estimated today']) || 0
      },
      parts: pr ? pr.parts : [],
      purchase: pr ? pr.purchase : null
    };
  });

  const bills = table(raw.calc, 0, 'Bill', 'Amount')
    .filter((b) => clean(b.Bill) && clean(b.Bill) !== 'Add a bill' && Number(b.Active) === 1)
    .map((b) => ({
      name: clean(b.Bill), amount: num(b.Amount) || 0, day: num(b.Day), date: day(b.Date),
      remaining: num(b.Remaining) || 0, status: clean(b.Status), cls: clean(b.Class),
      autopay: Number(b.AutoPay) === 1, paid: num(b.Paid) || 0
    }));

  // Bank and cash accounts: starting amounts from Accounts, recorded balances from Net Worth.
  const banks = [];
  let inCash = false;
  for (const row of raw.accounts || []) {
    const k = clean(row[0]);
    if (k === 'Cash accounts') { inCash = true; continue; }
    if (!inCash) continue;
    if (!k || /^(Cash adjustment|Other asset|Starting debts)/i.test(k)) break;
    banks.push({ name: k, start: num(row[1]) || 0, recorded: null });
  }
  const recorded = new Map();
  let unassigned = 0;
  let carMissing = false;
  let inBank = false;
  for (const row of raw.networth || []) {
    const k = clean(row[0]);
    if (/car value missing/i.test(k)) carMissing = true;
    if (/^BANK & CASH/i.test(k)) { inBank = true; continue; }
    if (!inBank) continue;
    if (!k || /^(Savings goals|UPCOMING)/i.test(k)) { inBank = false; continue; }
    const name = k.replace(/\s*→\s*$/, '');
    if (/^Bank source to assign/i.test(name)) unassigned = num(row[1]) || 0;
    else if (!/^Other assets/i.test(name)) recorded.set(name.toLowerCase(), num(row[1]));
  }
  banks.forEach((b) => { const v = recorded.get(b.name.toLowerCase()); b.recorded = v == null ? null : v; });

  const lists = raw.lists || { types: [], accounts: [] };
  const cards = new Set(debts.filter((d) => d.kind === 'card').map((d) => d.name));
  const loans = new Set(debts.filter((d) => d.kind === 'loan').map((d) => d.name));
  const debtSet = new Set(debts.map((d) => d.name));
  const bankSet = new Set(banks.map((b) => b.name));
  const savings = lists.accounts.find((a) => /forbright/i.test(a)) || banks.map((b) => b.name).find((b) => /saving/i.test(b)) || 'ForBright Savings';
  const groups = {
    cards, loans, debts: debtSet, banks: bankSet, savings,
    bills: lists.accounts.filter((a) => !debtSet.has(a) && !bankSet.has(a)),
    accounts: lists.accounts.slice(), types: lists.types.slice()
  };

  const refreshed = R.get('Interest estimate · refreshed at');
  let refreshedAt = refreshed ? Date.parse(String(refreshed).slice(0, 19) + off) : NaN;
  if (!isFinite(refreshedAt)) refreshedAt = meta.now ? Date.parse(meta.now + off) : Date.now();
  const sv = {
    name: savings,
    apy: num(R.get('Forbright active APY')),
    nominal: num(R.get('Forbright nominal annual rate')),
    dailyRate: num(R.get('Forbright daily rate')),
    perSecond: num(R.get('Forbright per-second estimate')) || 0,
    perDay: num(R.get('Forbright full-day estimate')) || 0,
    balance: num(R.get('Forbright recorded balance (current)')),
    accumulated: num(R.get('Forbright accumulated earnings estimate')) || 0,
    uncredited: num(R.get('Forbright uncredited earnings (current)')) || 0,
    nextYear: num(R.get('Forbright next-year earnings estimate')),
    boostedDaysLeft: num(R.get('Remaining boosted days in next year')),
    paidYtd: num(R.get('Forbright interest actually paid YTD'))
  };
  const live = {
    refreshedAt,
    debtPerSecond: sum(debts, (d) => d.est.perSecond),
    debtPerDay: sum(debts, (d) => d.est.perDay),
    accumulated: num(R.get('Accumulated estimated interest')) != null ? num(R.get('Accumulated estimated interest')) : sum(debts, (d) => d.est.accumulated),
    unposted: sum(debts, (d) => d.est.unposted),
    savings: sv
  };

  const log = (raw.log || []).map((r) => ({
    row: r[0], date: day(r[1]) || '', type: clean(r[2]), amount: num(r[3]), account: clean(r[4]),
    cash: num(r[5]) || 0, debt: num(r[6]) || 0, nw: num(r[7]) || 0, check: clean(r[8]), spend: num(r[9]) || 0
  }));

  const dh = (raw.daily && raw.daily[0]) || [];
  const di = (n) => dh.findIndex((x) => clean(x) === n);
  const cols = {
    part: di('Part of day'), est: di('Daily estimated interest'), acc: di('Accumulated estimate'),
    sBal: di('Forbright recorded daily balance'), sEarned: di('Forbright earned today'), sOverall: di('Forbright earned overall')
  };
  const debtCols = debts.map((d) => [d.name, di(d.name)]).filter(([, i]) => i >= 0);
  const pick = (r, i) => (i >= 0 ? num(r[i]) : null);
  const daily = (raw.daily || []).slice(1).filter((r) => isDay(r[0]) && day(r[0]) <= asOf).map((r) => ({
    day: day(r[0]), part: pick(r, cols.part),
    perDebt: Object.fromEntries(debtCols.map(([n, i]) => [n, num(r[i]) || 0])),
    est: pick(r, cols.est) || 0, accumulated: pick(r, cols.acc),
    sBalance: pick(r, cols.sBal), sEarned: pick(r, cols.sEarned) || 0, sOverall: pick(r, cols.sOverall)
  }));

  const history = table(raw.history, 0, 'Month', 'Assets').map((r) => ({
    label: clean(r.Month), date: day(r.Month), assets: num(r.Assets), debt: num(r.Debt),
    netWorth: num(r['Net worth']), change: num(r.Change), note: clean(r.Note)
  }));

  const AC = pairs(raw.accounts, 0, 1);
  const startCash = (num(AC.get('Starting cash')) || 0) + (num(AC.get('Cash adjustment')) || 0);
  const startOther = (num(AC.get('Other assets (start)')) || 0) + (num(AC.get('Other asset correction')) || 0);
  const startNetWorth = startCash + startOther - sum(debts, (d) => d.startBalance);

  const plan = {};
  for (const [k, v] of X) plan[k] = v;
  const month = {};
  for (const k of ['Month income', 'Month spending', 'Debt payments', 'Bills paid', 'Bills required', 'Bills remaining', 'Entry checks', 'Bill checks', 'Month cash movement', 'Starting net worth']) month[k] = num(A.get(k));

  return { meta, startDate, asOf, summary, startNetWorth, debts, bills, banks, unassigned, carMissing, live, log, daily, history, groups, lists, plan, month };
}

/* ------------------------------- analytics -------------------------------- */

export const INCOME_TYPES = ['Income', 'Savings interest', 'Cash back'];
const PAYMENT_TYPES = ['Card payment', 'Principal', 'Interest'];
const INTEREST_TYPES = ['Interest', 'Card interest'];
const ok = (r) => r.check === 'OK';

export function ruleCtx(model) {
  return { ...model.groups, today: todayStr() };
}

export function monthly(model) {
  const m = new Map();
  for (const r of model.log) {
    if (!r.date || !ok(r)) continue;
    const k = monthKey(r.date);
    if (!m.has(k)) m.set(k, { key: k, income: 0, spending: 0, debtPayments: 0, interest: 0, cash: 0, nw: 0, n: 0 });
    const o = m.get(k);
    o.n++;
    if (INCOME_TYPES.includes(r.type)) o.income += r.amount;
    if (PAYMENT_TYPES.includes(r.type)) o.debtPayments += r.amount;
    if (INTEREST_TYPES.includes(r.type)) o.interest += r.amount;
    o.spending += r.spend;
    o.cash += r.cash;
    o.nw += r.nw;
  }
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
}

// Daily net worth, debt and assets, walked back from today's recorded totals using each
// day's logged changes, so the last point always matches the sheet.
export function dailySeries(model) {
  const rows = model.log.filter((r) => ok(r) && r.date >= model.startDate && r.date <= model.asOf);
  const byDay = new Map();
  for (const r of rows) {
    const o = byDay.get(r.date) || { nw: 0, debt: 0 };
    o.nw += r.nw; o.debt += r.debt;
    byDay.set(r.date, o);
  }
  const out = [];
  let nw = model.summary.netWorth;
  let debt = model.summary.debt;
  for (let d = model.asOf; d >= model.startDate; d = addDays(d, -1)) {
    out.push({ day: d, nw, debt, assets: nw + debt });
    const o = byDay.get(d);
    if (o) { nw -= o.nw; debt -= o.debt; }
    if (out.length > 4000) break;
  }
  return out.reverse();
}

export function debtSeries(model) {
  const res = {};
  for (const d of model.debts) {
    const rows = model.log.filter((r) => ok(r) && r.account === d.name && r.date >= model.startDate && r.date <= model.asOf);
    const byDay = new Map();
    rows.forEach((r) => byDay.set(r.date, (byDay.get(r.date) || 0) + r.debt));
    const pts = [];
    let bal = d.balance;
    for (let x = model.asOf; x >= model.startDate; x = addDays(x, -1)) {
      pts.push({ day: x, balance: bal });
      bal -= byDay.get(x) || 0;
      if (pts.length > 4000) break;
    }
    res[d.name] = pts.reverse();
  }
  return res;
}

export function monthDetail(model, key) {
  const rows = model.log.filter((r) => r.date && monthKey(r.date) === key && ok(r));
  const byType = new Map();
  const byAccount = new Map();
  const n = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0).getDate();
  const daily = Array(n).fill(0);
  for (const r of rows) {
    if (!r.spend) continue;
    byType.set(r.type, (byType.get(r.type) || 0) + r.spend);
    byAccount.set(r.account, (byAccount.get(r.account) || 0) + r.spend);
    daily[Number(r.date.slice(8, 10)) - 1] += r.spend;
  }
  const top = rows.filter((r) => r.spend).sort((a, b) => b.spend - a.spend).slice(0, 8);
  const weekday = Array(7).fill(0);
  rows.forEach((r) => { if (r.spend) weekday[parseDay(r.date).getDay()] += r.spend; });
  return { rows, byType, byAccount, daily, top, weekday };
}

// Average month over the tracked period (from the start date to the balance date).
export function averages(model, cap = Infinity) {
  const days = Math.max(1, daysBetween(model.startDate, model.asOf) + 1);
  const rows = model.log.filter((r) => ok(r) && r.date >= model.startDate && r.date <= model.asOf);
  const income = sum(rows.filter((r) => INCOME_TYPES.includes(r.type)), (r) => r.amount);
  const livingRows = rows.filter((r) => !INTEREST_TYPES.includes(r.type) && r.spend);
  const living = sum(livingRows, (r) => r.spend);
  const big = livingRows.filter((r) => r.spend >= cap);
  const payments = sum(rows.filter((r) => PAYMENT_TYPES.includes(r.type)), (r) => r.amount);
  const f = 30.44 / days;
  return {
    days, income: income * f, living: living * f,
    livingCapped: (living - sum(big, (r) => r.spend)) * f, bigCount: big.length, bigTotal: sum(big, (r) => r.spend),
    debtPayments: payments * f
  };
}

export function promoPlan(model, prefs) {
  const out = [];
  const next = addMonths(monthKey(todayStr()), 1) + '-01';
  const payments = (deadline) => {
    let n = 0;
    for (let k = next; k <= deadline && n < 600; k = addMonths(monthKey(k), 1) + '-01') n++;
    return Math.max(1, n);
  };
  for (const d of model.debts) {
    if (!(d.balance > 0.005) || !d.promoActive) continue;
    if (d.promoType === 'Deferred interest' && d.parts.length) {
      d.parts.forEach((p, i) => {
        const n = payments(p.deadline);
        out.push({ debt: d.name, label: d.name + ' promo ' + (i + 1), kind: 'Deferred interest', balance: p.balance, deadline: p.deadline, daysLeft: daysBetween(todayStr(), p.deadline), payments: n, perMonth: p.balance / n, afterRate: d.apr });
      });
    } else if (d.promoEnd && d.promoType) {
      const n = payments(d.promoEnd);
      const after = prefs && prefs.postApr && prefs.postApr[d.name] != null ? prefs.postApr[d.name] : null;
      out.push({ debt: d.name, label: d.name, kind: d.promoType + ' APR', balance: d.balance, deadline: d.promoEnd, daysLeft: daysBetween(todayStr(), d.promoEnd), payments: n, perMonth: d.balance / n, afterRate: after });
    }
  }
  return out.sort((a, b) => a.deadline.localeCompare(b.deadline));
}

// Things that need a look: sheet row checks, likely duplicates, unlogged bills, deadlines.
export function alerts(model, prefs) {
  const out = [];
  const dismissed = new Set((prefs && prefs.dismissed) || []);
  const today = todayStr();
  for (const r of model.log) {
    if (r.check && r.check !== 'OK') {
      out.push({ id: 'chk' + r.row + r.check, level: 'bad', title: `Row ${r.row}: ${r.check}`, detail: `${r.date || 'No date'} · ${r.type || 'No type'} · ${r.account || 'No account'}. The sheet ignores this row until it’s fixed.`, row: r.row });
    }
  }
  const watch = ['Card charge', 'Spend', 'Groceries', 'Gas', 'Fun Activities', 'Rent', 'Garage', 'Card payment', 'Cash back', 'Card interest'];
  const cand = model.log.filter((r) => ok(r) && watch.includes(r.type) && r.date);
  for (let i = 0; i < cand.length; i++) {
    for (let j = i + 1; j < cand.length; j++) {
      const a = cand[i], b = cand[j];
      if (a.type === b.type && a.account === b.account && Math.abs(a.amount - b.amount) < 0.005 && Math.abs(daysBetween(a.date, b.date)) <= 4) {
        out.push({ id: `dup${a.row}-${b.row}`, level: 'warn', title: `Possible duplicate: ${a.type} ${fmtMoney(a.amount)} on ${a.account}`, detail: `Rows ${a.row} (${a.date}) and ${b.row} (${b.date}) match. If it’s the same purchase, delete one.`, row: b.row });
      }
    }
  }
  for (const b of model.bills) {
    if (b.remaining > 0.005 && b.date && b.date <= today) {
      out.push({ id: `bill${b.name}${b.date}`, level: 'warn', title: `${b.name}: ${fmtMoney(b.remaining)} not logged`, detail: `Due ${b.date}. The sheet says “${b.status}”. Log the payment if you made it.` });
    }
  }
  for (const p of promoPlan(model, prefs)) {
    if (p.daysLeft <= 150) {
      out.push({ id: `promo${p.label}${p.deadline}`, level: p.daysLeft <= 60 ? 'bad' : 'warn', title: `${p.label}: ${p.kind} ends in ${p.daysLeft} days`, detail: `${fmtMoney(p.balance)} left. About ${fmtMoney(p.perMonth)} a month clears it by ${p.deadline}.` });
    }
  }
  if (Math.abs(model.unassigned) > 0.005) {
    out.push({ id: 'unassigned' + Math.round(model.unassigned * 100), level: 'info', title: `${fmtMoney(model.unassigned)} not assigned to a bank`, detail: 'Some payments have no paying bank. Add a Transfer row for the bank that paid, so each account’s balance is right.' });
  }
  if (model.asOf && monthKey(model.asOf) < monthKey(today)) {
    out.push({ id: 'viewmonth' + model.asOf, level: 'warn', title: `Your sheet is showing ${model.asOf.slice(0, 7)}`, detail: 'Balances come from the month picked in the sheet’s Net Worth tab (cell B2). Pick the current month there to see today’s balances.' });
  }
  if (model.carMissing) {
    out.push({ id: 'car', level: 'info', title: 'Car value missing', detail: 'Net worth counts your car loan but not the car. Add its value in the sheet’s other assets.' });
  }
  if (model.meta.logFree != null && model.meta.logFree < 60) {
    out.push({ id: 'logfree', level: 'warn', title: `Only ${model.meta.logFree} empty log rows left`, detail: 'Open the sheet so it can add rows to Monthly Spending.' });
  }
  return out.filter((a) => !dismissed.has(a.id));
}
function fmtMoney(n) { return '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

// Live values: the sheet's estimates moved forward to this second.
export function liveNow(model, now = Date.now()) {
  const L = model.live;
  const el = Math.max(0, (now - L.refreshedAt) / 1000);
  const mid = new Date(now);
  mid.setHours(0, 0, 0, 0);
  const since = (now - mid.getTime()) / 1000;
  const debt = model.summary.debt + L.unposted + L.debtPerSecond * el;
  const assets = model.summary.assets + L.savings.uncredited + L.savings.perSecond * el;
  return {
    debt, assets, netWorth: assets - debt,
    interestToday: L.debtPerSecond * since,
    savingsToday: L.savings.perSecond * since,
    accumulated: L.accumulated + L.debtPerSecond * el,
    savingsAccumulated: L.savings.accumulated + L.savings.perSecond * el,
    perDebtToday: Object.fromEntries(model.debts.map((d) => [d.name, d.est.perSecond * since])),
    netPerDay: L.savings.perDay - L.debtPerDay
  };
}

// Effects of rows not yet in the sheet (offline queue), using the sheet's own rules.
export function previewRows(model, rows) {
  const ctx = ruleCtx(model);
  return rows.map((r) => {
    const o = rowObj(r);
    return Object.assign(o, effects(o, ctx));
  });
}

export function dueInfo(d) {
  if (!d.dueDay) return null;
  const t = parseDay(todayStr());
  let due = new Date(t.getFullYear(), t.getMonth(), Math.min(d.dueDay, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
  const paidThisMonth = d.est.paidThisMonth || 0;
  if (due < t) due = new Date(t.getFullYear(), t.getMonth() + 1, Math.min(d.dueDay, new Date(t.getFullYear(), t.getMonth() + 2, 0).getDate()));
  return { next: dayStr(due), days: daysBetween(todayStr(), dayStr(due)), paidThisMonth };
}
