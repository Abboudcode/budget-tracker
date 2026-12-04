export const BILL_CATEGORIES = [
  'Mortgage/Rent', 'Electric', 'Gas', 'Water', 'Internet', 'Phone',
  'Car', 'Insurance', 'Credit Card', 'Subscription', 'Other',
] as const;

export const EXPENSE_CATEGORIES = [
  'Grocery', 'Clothing', 'Entertainment', 'Restaurant', 'Birthday Gift',
  'Kids Allowance', 'Donation', 'Gas / Fuel', 'Medical / Pharmacy',
  'Household', 'School / Kids', 'Personal Care', 'Travel', 'Pet',
  'Car Maintenance', 'Other',
] as const;

export type PayFrequency = 'weekly' | 'biweekly' | 'monthly';

export interface Settings {
  paycheck: number;
  /** A known payday, YYYY-MM-DD, or '' when not set. */
  firstPaydate: string;
  /** How often the regular paycheck arrives. Defaults to 'biweekly'. */
  payFrequency: PayFrequency;
}

export interface Bill {
  id: string;
  name: string;
  /** The regular MONTHLY payment for this bill. */
  amount: number;
  /**
   * What is still OWED on this bill (v12) — for a mortgage or loan, the
   * remaining balance. A completely separate number from `amount`,
   * exactly like the credit-card balance vs monthly payment split in
   * v11: the balance is debt (counted only in "Total debt" at the
   * bottom of the Dashboard) and must NEVER enter any monthly payment
   * total. Defaults to 0 for bills saved before v12 (added by
   * normalizeState in src/store.ts). Most bills (rent, electric, …)
   * simply leave it at 0.
   */
  balanceOwed: number;
  dueDay: number; // 1-31
  category: string;
  autopay: boolean;
  /** YYYY-MM of the month the bill was created in. */
  startMonth: string;
}

export const INCOME_CATEGORIES = [
  'Paycheck / Salary', 'Tips', 'Commission', 'Bonus / Reward', 'Cash Job',
  'Handyman / Side Job', 'Freelance / Gig Work', 'Business / Self-Employed',
  'Rental Income', 'Pension / Benefits', 'Other Income',
] as const;

export interface IncomeEntry {
  id: string;
  name: string;
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  category: string;
}

export interface Expense {
  id: string;
  name: string;
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  category: string;
}

export interface CreditCardTotal {
  id: string;
  name: string;
  amount: number; // BALANCE owed; negative = credit, as in the original
  /**
   * The MONTHLY PAYMENT made toward this card (v11) — a completely
   * separate number from the balance above. Balances are debt (shown
   * only as "Total debt" at the bottom of the Dashboard); payments are
   * what actually leaves the account each month and are the only card
   * number allowed into the monthly payment totals. Defaults to 0 for
   * cards saved before v11 (added by normalizeState in src/store.ts).
   */
  monthlyPayment: number;
}

export interface CreditCardMonthly {
  id: string;
  description: string;
  amount: number;
  /** YYYY-MM */
  monthKey: string;
}

export interface AppState {
  /**
   * The user's own chosen display name (v14), set once via "Edit name"
   * on the Pay & Income tab. '' means no override — the app falls back
   * to the name derived from the account (see displayNameForUser in
   * App.tsx). It is part of the state JSON, so it syncs to the user's
   * other devices like everything else; no SQL/schema change.
   */
  profileName: string;
  settings: Settings;
  bills: Bill[];
  expenses: Expense[];
  ccTotals: CreditCardTotal[];
  ccMonthly: CreditCardMonthly[];
  incomeEntries: IncomeEntry[];
  /** Paid status per month: key is `${billId}|${monthKey}`, value true = paid. */
  billPayments: Record<string, boolean>;
  /**
   * Per-bill payment overrides (v10): billId -> { 'YYYY-MM': amount }.
   * An override is the amount actually paid for that month and CARRIES
   * FORWARD: the effective amount for a month is the override stored for
   * the latest month <= that month, else the bill's regular `amount`.
   * Optional/additive so older saves (local or cloud) load unchanged.
   */
  billPaymentOverrides: Record<string, Record<string, number>>;
}

export interface MonthSummary {
  year: number;
  month: number; // 1-12
  key: string; // YYYY-MM
  payDates: string[]; // YYYY-MM-DD
  paycheckCount: number;
  /** Amount of one regular paycheck (0 if not set). */
  paycheckEach: number;
  /** Regular paycheck income for this month (per payFrequency). */
  paycheckIncome: number;
  /** All income entries in this month (tips, commission, cash jobs, ...). */
  extraIncome: number;
  /** extraIncome grouped by the entry's stored category string, sorted desc. */
  incomeByType: { category: string; total: number }[];
  /** paycheckIncome + extraIncome */
  income: number;
  /**
   * Sum of the bills' REGULAR amounts (bill.amount) for this month.
   * Deliberately NOT affected by payment overrides, so its meaning
   * stays stable. (It fed the Dashboard "Bills & loans" card until
   * v24 replaced that card with "Total spending"; the value is kept
   * in the summary for compatibility.)
   */
  billsTotal: number;
  /**
   * Sum of EFFECTIVE BILLS payment amounts for this month (v10): bills
   * only, after per-month payment overrides carry forward. Feeds the
   * Bills tab "Bills total for this month" row and the bills-based
   * payment totals (unpaid, autopay, non-CC bills).
   */
  billsPaymentsTotal: number;
  /**
   * Sum of every card's `monthlyPayment` (v11) — the payments toward
   * credit cards this month. NEVER includes card balances.
   */
  cardMonthlyPaymentsTotal: number;
  /**
   * ALL payments due this month (v10 + v11): billsPaymentsTotal +
   * cardMonthlyPaymentsTotal. Feeds the Dashboard "Monthly payments"
   * card. Card BALANCES never enter this number — only payments do.
   */
  monthlyPaymentsTotal: number;
  unpaidBillsTotal: number;
  autopayTotal: number;
  extrasTotal: number;
  categoryTotals: { category: string; total: number }[];
  ccUsedTotal: number;
  ccBillPayments: number;
  nonCcBills: number;
  newSpending: number;
  cashPaidOut: number;
  moneyLeft: number;
  /**
   * Total spending (v24): everything spent this month = all bills at
   * this month's EFFECTIVE amounts (billsPaymentsTotal, all categories,
   * overrides applied) + expenses (extrasTotal) + credit card usage
   * (ccUsedTotal). Shown on the Dashboard "Total spending" card at the
   * bottom, which replaced the "Bills & loans" card. Counts card USAGE,
   * never card payments or balances.
   */
  totalSpending: number;
  ccOwedTotal: number;
  /**
   * Sum of every bill's `balanceOwed` (v12) — what is still owed on
   * mortgages/loans, across ALL bills regardless of month (a balance
   * is a balance; it is not a monthly number). Display-only: it feeds
   * totalDebt and never any monthly payment/spending/outflow total.
   */
  loanBalancesTotal: number;
  /**
   * Total debt (v11, extended in v12): ALL balances owed added
   * together = ccOwedTotal (credit cards) + loanBalancesTotal
   * (mortgage/loan bills). Shown only on the "Total debt" flip card at
   * the very bottom of the Dashboard; it is never part of any monthly
   * payment/spending/outflow total.
   */
  totalDebt: number;
}
