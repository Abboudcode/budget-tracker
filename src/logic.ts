import type { AppState, Bill, MonthSummary, PayFrequency } from './types';

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DAY_MS = 24 * 60 * 60 * 1000;

export function monthKey(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function lastDayOfMonth(year: number, month: number): number {
  // month is 1-12; day 0 of next month = last day of this month (UTC)
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidDateString(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= lastDayOfMonth(y, m);
}

function toUtcMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtcMs(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Every biweekly payday falling inside the given month.
 * Direct port of `paydays_in_month` in home_budget_tracker_improved.py:
 * step in 14-day increments from a known payday into the selected month.
 */
export function paydaysInMonth(
  year: number, month: number, knownDateStr: string, frequency: PayFrequency = 'biweekly',
): string[] {
  if (!isValidDateString(knownDateStr)) return [];
  const key = monthKey(year, month);
  if (frequency === 'monthly') {
    const knownDay = Number(knownDateStr.split('-')[2]);
    const day = Math.min(knownDay, lastDayOfMonth(year, month));
    return [`${key}-${String(day).padStart(2, '0')}`];
  }
  const period = frequency === 'weekly' ? 7 : 14;
  const monthStart = toUtcMs(`${key}-01`);
  const monthEnd = toUtcMs(`${key}-${String(lastDayOfMonth(year, month)).padStart(2, '0')}`);

  let d = toUtcMs(knownDateStr);

  if (d < monthStart) {
    const days = Math.floor((monthStart - d) / DAY_MS);
    const jumps = Math.floor(days / period);
    d += jumps * period * DAY_MS;
    while (d < monthStart) d += period * DAY_MS;
  } else {
    while (d - period * DAY_MS >= monthStart) d -= period * DAY_MS;
  }

  const dates: string[] = [];
  while (d <= monthEnd) {
    if (d >= monthStart) dates.push(fromUtcMs(d));
    d += period * DAY_MS;
  }
  return dates;
}

/** Port of Python `parse_amount`: accepts "$3,616.69". Throws on invalid. */
export function parseAmount(text: string): number {
  const cleaned = (text || '').trim().replace(/,/g, '').replace(/\$/g, '');
  if (cleaned === '') throw new Error('Empty amount');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) throw new Error(`Invalid amount: ${text}`);
  return n;
}

export function formatMoney(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value || 0);
  const [int, dec] = abs.toFixed(2).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${grouped}.${dec}`;
}

/**
 * THE user-visible date format (v9.1, user's request): MM-DD-YYYY,
 * zero-padded with dashes — e.g. ISO "2026-11-29" displays "11-29-2026".
 * Storage stays ISO YYYY-MM-DD everywhere; conversion happens only at
 * this display/input boundary.
 */
export function formatDateLong(dateStr: string): string {
  if (!isValidDateString(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}-${y}`;
}

/**
 * Compact date for the flip-card back: MM-DD without the year
 * ("11-01 · 11-15 · 11-29") so up to five weekly paydays fit inside the
 * card on one/two lines with no overflow. The full MM-DD-YYYY dates are
 * shown in the "Paydays counted:" line right below the card grid.
 */
export function formatDateShort(dateStr: string): string {
  if (!isValidDateString(dateStr)) return dateStr;
  const [, m, d] = dateStr.split('-').map(Number);
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Parse a date typed by the user. Accepts MM-DD-YYYY (the format the app
 * displays) and tolerates the old YYYY-MM-DD, returning the ISO
 * YYYY-MM-DD string used for storage — or null when invalid.
 */
export function parseDateInput(text: string): string | null {
  const t = text.trim();
  let y: number, m: number, d: number;
  const us = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(t);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (us) { m = Number(us[1]); d = Number(us[2]); y = Number(us[3]); }
  else if (iso) { y = Number(iso[1]); m = Number(iso[2]); d = Number(iso[3]); }
  else return null;
  const out = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidDateString(out) ? out : null;
}

/** Today's date as an ISO YYYY-MM-DD string (local time). */
export function todayIso(): string {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/**
 * Resolve an Add/Edit form's Date field to the ISO date to store (v18).
 * The Add Income / Add Expense date fields now start EMPTY — the user
 * doesn't want a date he didn't type sitting in the form. A blank field
 * resolves to `fallbackIso` (when adding: today, the same outcome the
 * old pre-filled field produced; when editing: the entry's existing
 * date, so clearing the field can't silently move the entry). A typed
 * date goes through the usual parseDateInput rules — null when invalid.
 */
export function resolveFormDate(text: string, fallbackIso: string): string | null {
  if (text.trim() === '') return fallbackIso;
  return parseDateInput(text);
}

/** Bills active in a month: created in or before it (same rule as Python). */
export function billsForMonth(state: AppState, key: string): Bill[] {
  return state.bills.filter((b) => !b.startMonth || b.startMonth <= key);
}

export function isBillPaid(state: AppState, billId: string, key: string): boolean {
  return !!state.billPayments[`${billId}|${key}`];
}

/**
 * The amount a bill is actually paid in a given month (v10).
 *
 * Rule: the override stored for the LATEST month <= the target month
 * wins — an override carries forward month after month until the user
 * sets a different one. Overrides dated before the bill's startMonth
 * are ignored. With no applicable override, the bill's regular amount.
 * ('YYYY-MM' keys compare correctly as plain strings.)
 */
export function effectiveBillAmount(state: AppState, bill: Bill, key: string): number {
  const perMonth = state.billPaymentOverrides?.[bill.id];
  if (!perMonth) return bill.amount;
  let bestKey: string | null = null;
  for (const k of Object.keys(perMonth)) {
    if (k > key) continue; // future override — not in effect yet
    if (bill.startMonth && k < bill.startMonth) continue; // before the bill existed
    const v = perMonth[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (bestKey === null || k > bestKey) bestKey = k;
  }
  return bestKey === null ? bill.amount : perMonth[bestKey];
}

export function expensesForMonth(state: AppState, key: string): typeof state.expenses {
  const start = `${key}-01`;
  const [y, m] = key.split('-').map(Number);
  const end = `${key}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`;
  return state.expenses.filter((e) => e.date >= start && e.date <= end);
}

export function incomeForMonth(state: AppState, key: string): typeof state.incomeEntries {
  const start = `${key}-01`;
  const [y, m] = key.split('-').map(Number);
  const end = `${key}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`;
  return (state.incomeEntries || []).filter((e) => e.date >= start && e.date <= end);
}

export function ccMonthlyForMonth(state: AppState, key: string) {
  return state.ccMonthly.filter((c) => c.monthKey === key);
}

const sum = (nums: number[]) => nums.reduce((a, b) => a + (b || 0), 0);

/**
 * Single source of truth for a month's numbers — direct port of
 * BudgetDB.get_month_summary in the Python original. Used by the
 * Dashboard and the CSV export so the two can never disagree.
 */
export function getMonthSummary(state: AppState, year: number, month: number): MonthSummary {
  const key = monthKey(year, month);
  const bills = billsForMonth(state, key);

  const payDates =
    state.settings.paycheck && state.settings.firstPaydate
      ? paydaysInMonth(year, month, state.settings.firstPaydate, state.settings.payFrequency || 'biweekly')
      : [];
  const paycheckEach = state.settings.paycheck || 0;
  const paycheckIncome = paycheckEach * payDates.length;
  const monthIncomeEntries = incomeForMonth(state, key);
  const extraIncome = sum(monthIncomeEntries.map((e) => e.amount));
  const income = paycheckIncome + extraIncome;
  const byType = new Map<string, number>();
  for (const e of monthIncomeEntries) {
    const cat = e.category || 'Other Income';
    byType.set(cat, (byType.get(cat) || 0) + e.amount);
  }
  const incomeByType = [...byType.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));

  // billsTotal stays the sum of REGULAR amounts (it fed the Dashboard
  // "Bills & loans" card until v24; the value is kept in the summary),
  // and payment overrides must never change what it means. Every
  // PAYMENT total below uses effective amounts (regular amount +
  // carried-forward overrides).
  const billsTotal = sum(bills.map((b) => b.amount));
  const eff = (b: Bill) => effectiveBillAmount(state, b, key);
  // Bills-only payments for this month (v10 meaning, kept intact).
  const billsPaymentsTotal = sum(bills.map(eff));
  const unpaidBillsTotal = sum(
    bills.filter((b) => !isBillPaid(state, b.id, key)).map(eff),
  );
  const autopayTotal = sum(bills.filter((b) => b.autopay).map(eff));

  // Card PAYMENTS for this month (v11): the sum of each card's
  // monthlyPayment. This is the ONLY credit-card number allowed into
  // the monthly payment totals — full card BALANCES are debt, not a
  // payment, and must never be counted as money due/out this month.
  const cardMonthlyPaymentsTotal = sum(
    state.ccTotals.map((c) => (typeof c.monthlyPayment === 'number' && Number.isFinite(c.monthlyPayment)
      ? c.monthlyPayment : 0)),
  );
  // The Dashboard "Monthly payments" card: every payment due this
  // month = bills (effective, incl. Credit-Card-category bills) + card
  // monthly payments. With all monthlyPayment = 0 this equals the v10
  // bills-only total exactly.
  const monthlyPaymentsTotal = billsPaymentsTotal + cardMonthlyPaymentsTotal;

  const monthExpenses = expensesForMonth(state, key);
  const extrasTotal = sum(monthExpenses.map((e) => e.amount));

  const byCategory = new Map<string, number>();
  for (const e of monthExpenses) {
    const cat = e.category || 'Other';
    byCategory.set(cat, (byCategory.get(cat) || 0) + e.amount);
  }
  const categoryTotals = [...byCategory.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));

  const ccUsedTotal = sum(ccMonthlyForMonth(state, key).map((c) => c.amount));
  const ccBillPayments = sum(
    bills.filter((b) => b.category === 'Credit Card').map(eff),
  );

  // nonCcBills is bills-based only (v10): bills minus the Credit-Card
  // category bills. Card monthly payments are NOT bills and must not
  // leak in here — they are not new spending either (paying a card
  // pays down old spending; this month's card usage already counts
  // via ccUsedTotal, so counting payments too would double-count).
  const nonCcBills = Math.max(0, billsPaymentsTotal - ccBillPayments);
  const newSpending = nonCcBills + extrasTotal + ccUsedTotal;
  // Cash out DOES include card monthly payments (v11): they are real
  // money leaving the account, so Money left drops by the payments —
  // never by the balances.
  const cashPaidOut = nonCcBills + extrasTotal + ccBillPayments + cardMonthlyPaymentsTotal;
  const moneyLeft = income - cashPaidOut;
  const ccOwedTotal = sum(state.ccTotals.map((c) => c.amount));
  // Loan balances (v12): what is still owed on mortgage/loan BILLS.
  // Summed over ALL bills in the state, regardless of the selected
  // month — a balance is a balance, not a monthly number. Like card
  // balances, it is display-only debt: it must never enter
  // monthlyPaymentsTotal, billsTotal, unpaid/autopay, newSpending or
  // cashPaidOut (all computed above from amounts/payments only).
  const loanBalancesTotal = sum(
    state.bills.map((b) => (typeof b.balanceOwed === 'number' && Number.isFinite(b.balanceOwed)
      ? b.balanceOwed : 0)),
  );
  // Total debt (v11, extended in v12) = all card balances + all loan
  // balances added together. Display-only (bottom of the Dashboard);
  // no monthly total uses it.
  const totalDebt = ccOwedTotal + loanBalancesTotal;

  // Total spending (v24): everything spent this month — all bills at
  // this month's effective amounts (ALL categories, Credit Card bills
  // included; this is billsPaymentsTotal, NOT monthlyPaymentsTotal, so
  // card monthly payments are not double-counted: the card side enters
  // through this month's card USAGE instead) + expenses + card usage.
  const totalSpending = billsPaymentsTotal + extrasTotal + ccUsedTotal;

  return {
    year, month, key,
    payDates, paycheckCount: payDates.length, paycheckEach, paycheckIncome, extraIncome, incomeByType, income,
    billsTotal, billsPaymentsTotal, cardMonthlyPaymentsTotal, monthlyPaymentsTotal,
    unpaidBillsTotal, autopayTotal, extrasTotal,
    categoryTotals, ccUsedTotal, ccBillPayments, nonCcBills,
    newSpending, cashPaidOut, moneyLeft, totalSpending, ccOwedTotal, loanBalancesTotal, totalDebt,
  };
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csvRow = (cells: (string | number)[]) => cells.map(csvCell).join(',');

/** Port of the Python `export_csv` report for the selected month. */
export function buildCsv(state: AppState, year: number, month: number): string {
  const s = getMonthSummary(state, year, month);
  const key = s.key;
  const lines: string[] = [];
  lines.push(csvRow(['HOME BUDGET REPORT', `${MONTH_NAMES[month - 1]} ${year}`]));
  lines.push('');
  lines.push('SUMMARY');
  const summaryRows: [string, number][] = [
    ['Paycheck (each)', s.paycheckEach],
    ['Paycheck income', s.paycheckIncome],
    ['Other income (entries)', s.extraIncome],
    ['Income', s.income],
    ['Monthly payments (all bills + card payments, after per-month changes)', s.monthlyPaymentsTotal],
    ['Bills payments (after per-month changes)', s.billsPaymentsTotal],
    ['Card monthly payments', s.cardMonthlyPaymentsTotal],
    ['Bills excluding credit card payments', s.nonCcBills],
    ['Extra household spending', s.extrasTotal],
    ['Credit card used this month', s.ccUsedTotal],
    ['Credit card payments budgeted', s.ccBillPayments],
    ['New spending this month', s.newSpending],
    ['Total spending (bills + extra spending + card used)', s.totalSpending],
    ['Cash outflow budget', s.cashPaidOut],
    ['Estimated money left', s.moneyLeft],
    ['Credit card balances', s.ccOwedTotal],
    ['Loan balances', s.loanBalancesTotal],
    ['Total debt (cards + loans)', s.totalDebt],
  ];
  for (const [label, value] of summaryRows) lines.push(csvRow([label, value.toFixed(2)]));
  lines.push('');
  lines.push('INCOME BY TYPE');
  lines.push(csvRow(['Type', 'Amount']));
  for (const g of s.incomeByType) lines.push(csvRow([g.category, g.total.toFixed(2)]));
  lines.push('');
  lines.push('INCOME');
  lines.push(csvRow(['Description', 'Category', 'Amount', 'Date']));
  const incomes = [...incomeForMonth(state, key)].sort((a, b) => a.date.localeCompare(b.date));
  for (const e of incomes) lines.push(csvRow([e.name, e.category, e.amount.toFixed(2), formatDateLong(e.date)]));
  lines.push('');
  lines.push('BILLS');
  lines.push(csvRow(['Bill', 'Category', 'Payment This Month', 'Usual Monthly Payment', 'Balance Owed', 'Due Day', 'Paid', 'Auto Pay']));
  const bills = [...billsForMonth(state, key)].sort(
    (a, b) => a.dueDay - b.dueDay || a.name.localeCompare(b.name),
  );
  for (const b of bills) {
    // Payment This Month = the effective payment for this month (override-aware);
    // Usual Monthly Payment keeps the bill's standing amount visible;
    // Balance Owed is the loan balance (debt only, never a payment).
    lines.push(csvRow([b.name, b.category, effectiveBillAmount(state, b, key).toFixed(2), b.amount.toFixed(2),
      (typeof b.balanceOwed === 'number' && Number.isFinite(b.balanceOwed) ? b.balanceOwed : 0).toFixed(2), b.dueDay,
      isBillPaid(state, b.id, key) ? 'Yes' : 'No', b.autopay ? 'Yes' : 'No']));
  }
  lines.push('');
  lines.push('EXPENSES');
  lines.push(csvRow(['Description', 'Category', 'Amount', 'Date']));
  const expenses = [...expensesForMonth(state, key)].sort((a, b) => a.date.localeCompare(b.date));
  for (const e of expenses) lines.push(csvRow([e.name, e.category, e.amount.toFixed(2), formatDateLong(e.date)]));
  lines.push('');
  lines.push('CREDIT CARD PURCHASES THIS MONTH');
  lines.push(csvRow(['Card / Description', 'Amount']));
  for (const c of ccMonthlyForMonth(state, key)) lines.push(csvRow([c.description, c.amount.toFixed(2)]));
  lines.push('');
  lines.push('CURRENT CREDIT CARD BALANCES');
  lines.push(csvRow(['Card', 'Amount owed (negative means credit)', 'Monthly Payment']));
  const totals = [...state.ccTotals].sort((a, b) => a.name.localeCompare(b.name));
  for (const c of totals) lines.push(csvRow([c.name, c.amount.toFixed(2),
    (typeof c.monthlyPayment === 'number' && Number.isFinite(c.monthlyPayment) ? c.monthlyPayment : 0).toFixed(2)]));
  return lines.join('\n');
}
