// The NetWorth sheet's own rules for a Monthly Spending row, mirrored so the app can
// check an entry and show its effect before it is written. Source: the formulas in
// Monthly Spending columns E (cash), F (debt), G (net worth), H (row check), I (spending).
// This module has no imports so the test backend can load it too.

export const ZWSP = '​';
export const PURCHASE = ['Fun Activities', 'Groceries', 'Gas', 'Rent', 'Garage'];
const KNOWN = ['Groceries', 'Gas', 'Savings interest', 'Income', 'Spend', 'Card charge', 'Card payment',
  'Card interest', 'Interest paid', 'Principal', 'Interest', 'Transfer', 'Cash back',
  'Fun Activities', 'Rent', 'Garage'];

const blankish = (v) => v == null || v === '' || v === 'Empty' || v === ZWSP;

// ctx: { cards:Set, loans:Set, debts:Set, banks:Set, savings:'ForBright Savings', today:'yyyy-mm-dd' }
export function rowCheck(r, ctx) {
  const { date, type, amount, account } = r;
  const hasAmount = typeof amount === 'number' && isFinite(amount);
  if (!date && !hasAmount && blankish(type) && blankish(account)) return '';
  const isCard = ctx.cards.has(account);
  const isLoan = ctx.loans.has(account);
  const isBank = ctx.banks.has(account);
  if (['Groceries', 'Gas', 'Rent', 'Garage'].includes(type) && account &&
      !(isBank || (type === 'Rent' && account === 'Rent') || (type === 'Garage' && account === 'Car Garage') || isCard)) {
    return 'Choose a bank or card';
  }
  if (type === 'Savings interest' && account !== ctx.savings) return 'Choose ' + ctx.savings;
  if (type === 'Empty' || account === 'Empty' || type === ZWSP || account === ZWSP) return 'Complete row';
  if (type === 'Cash back' && account && !(isBank || isCard)) return 'Choose a bank or card';
  if (!date || !hasAmount || !type || !account) return 'Complete row';
  if (date > ctx.today) return 'Future date';
  if (['Card charge', 'Card payment', 'Card interest', 'Interest paid'].includes(type) && !isCard) return 'Choose a card';
  if (['Principal', 'Interest'].includes(type) && !isLoan) return 'Choose a loan';
  if (PURCHASE.includes(type) && isLoan) return 'Choose a bank or card';
  if (['Income', 'Spend', 'Transfer'].includes(type) && ctx.debts.has(account)) return 'Choose cash or a bill';
  return KNOWN.includes(type) ? 'OK' : 'Choose an action';
}

export function effects(r, ctx, check) {
  if (check === undefined) check = rowCheck(r, ctx);
  const out = { cash: 0, debt: 0, nw: 0, spend: 0, check };
  if (check !== 'OK') return out;
  const c = r.amount;
  const t = r.type;
  const isCard = ctx.cards.has(r.account);
  if (t === 'Income' || t === 'Savings interest' || (t === 'Cash back' && !isCard)) out.cash = c;
  else if (['Spend', 'Card payment', 'Principal', 'Interest'].includes(t) || (PURCHASE.includes(t) && !isCard)) out.cash = -c;
  if (t === 'Card charge' || t === 'Card interest' || (PURCHASE.includes(t) && isCard)) out.debt = c;
  else if (t === 'Card payment' || t === 'Principal' || (t === 'Cash back' && isCard)) out.debt = -c;
  out.nw = out.cash - out.debt;
  out.spend = (['Spend', 'Card charge', 'Card interest', 'Interest'].includes(t) || PURCHASE.includes(t)) ? c : 0;
  return out;
}

// Quick-entry actions. Each turns a small form into the exact rows the sheet expects,
// following the sheet's "How to log" guide.
export const ACTIONS = [
  { id: 'card', label: 'Card purchase', hint: 'Bought something on a credit card' },
  { id: 'bank', label: 'Bank or cash purchase', hint: 'Debit card, cash or bank payment' },
  { id: 'groceries', label: 'Groceries', hint: 'Paid by bank or card' },
  { id: 'gas', label: 'Gas', hint: 'Paid by bank or card' },
  { id: 'fun', label: 'Fun', hint: 'Fun activities, by bank or card' },
  { id: 'income', label: 'Income', hint: 'Paycheck or other money in' },
  { id: 'paycard', label: 'Pay a card', hint: 'Card payment from a bank' },
  { id: 'payloan', label: 'Pay a loan', hint: 'Principal and interest from your statement' },
  { id: 'bill', label: 'Pay a bill', hint: 'Garage, rent, phone and other bills' },
  { id: 'transfer', label: 'Transfer', hint: 'Between your own accounts' },
  { id: 'cashback', label: 'Cash back', hint: 'Rewards to a bank or card' },
  { id: 'savint', label: 'Savings interest', hint: 'Interest credited to savings' },
  { id: 'cardint', label: 'Card interest', hint: 'Interest or fee charged on a card' },
  { id: 'refund', label: 'Refund', hint: 'Money back on an earlier purchase' },
  { id: 'raw', label: 'Any row', hint: 'Pick the type and account yourself' }
];

export const REFUND_TYPES = ['Card charge', 'Spend', 'Groceries', 'Gas', 'Fun Activities', 'Rent', 'Garage'];

// Which accounts each action may use. g = groups from the model.
export function accountChoices(actionId, g, extra) {
  const banks = [...g.banks];
  const cards = [...g.cards];
  const loans = [...g.loans];
  switch (actionId) {
    case 'card': case 'cardint': return cards;
    case 'bank': case 'income': return banks;
    case 'groceries': case 'gas': case 'fun': case 'cashback': return banks.concat(cards);
    case 'paycard': return cards;
    case 'payloan': return loans;
    case 'bill': return g.bills.slice();
    case 'transfer': return banks;
    case 'savint': return [g.savings];
    case 'refund': {
      const t = extra && extra.refundType;
      if (t === 'Card charge') return cards;
      if (t === 'Spend') return banks.concat(g.bills);
      return banks.concat(cards);
    }
    default: return g.accounts.slice();
  }
}

const r2 = (n) => Math.round(n * 100) / 100;

// f: { date, amount, account, from, to, principal, interest, payFrom, refundType, type }
export function buildRows(actionId, f) {
  const d = f.date;
  const amt = r2(Number(f.amount));
  switch (actionId) {
    case 'card': return [[d, 'Card charge', amt, f.account]];
    case 'bank': return [[d, 'Spend', amt, f.account]];
    case 'groceries': return [[d, 'Groceries', amt, f.account]];
    case 'gas': return [[d, 'Gas', amt, f.account]];
    case 'fun': return [[d, 'Fun Activities', amt, f.account]];
    case 'income': return [[d, 'Income', amt, f.account]];
    case 'cashback': return [[d, 'Cash back', amt, f.account]];
    case 'savint': return [[d, 'Savings interest', amt, f.account]];
    case 'cardint': return [[d, 'Card interest', amt, f.account]];
    case 'paycard': {
      const rows = [[d, 'Card payment', amt, f.account]];
      if (f.payFrom) rows.push([d, 'Transfer', -amt, f.payFrom]);
      return rows;
    }
    case 'payloan': {
      const p = r2(Number(f.principal) || 0);
      const i = r2(Number(f.interest) || 0);
      const rows = [];
      if (p) rows.push([d, 'Principal', p, f.account]);
      if (i) rows.push([d, 'Interest', i, f.account]);
      if (f.payFrom && (p + i)) rows.push([d, 'Transfer', -r2(p + i), f.payFrom]);
      return rows;
    }
    case 'bill': {
      const type = f.account === 'Rent' ? 'Rent' : (f.account === 'Car Garage' ? 'Garage' : 'Spend');
      const rows = [[d, type, amt, f.account]];
      if (f.payFrom) rows.push([d, 'Transfer', -amt, f.payFrom]);
      return rows;
    }
    case 'transfer': return [[d, 'Transfer', -amt, f.from], [d, 'Transfer', amt, f.to]];
    case 'refund': return [[d, f.refundType, -Math.abs(amt), f.account]];
    default: return [[d, f.type, amt, f.account]];
  }
}

export function rowObj(r) {
  return { date: r[0], type: r[1], amount: r[2], account: r[3] };
}
