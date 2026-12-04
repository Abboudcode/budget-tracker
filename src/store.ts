import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AppState } from './types';

export const STORAGE_KEY = 'budget-tracker-state-v1';
/** Local copy of the on-device state, saved just before a cloud state
 * replaces it on first sign-in, so nothing local is ever lost silently. */
export const BACKUP_KEY = 'budget-tracker-state-backup-before-cloud-v1';

export const defaultState: AppState = {
  profileName: '',
  settings: { paycheck: 0, firstPaydate: '', payFrequency: 'biweekly' },
  bills: [],
  expenses: [],
  ccTotals: [],
  ccMonthly: [],
  incomeEntries: [],
  billPayments: {},
  billPaymentOverrides: {},
};

/** Keep only well-formed override entries: billId -> { 'YYYY-MM': finite number }. */
function sanitizeOverrides(raw: unknown): Record<string, Record<string, number>> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, Record<string, number>> = {};
  for (const [billId, perMonth] of Object.entries(raw as Record<string, unknown>)) {
    if (!perMonth || typeof perMonth !== 'object') continue;
    const months: Record<string, number> = {};
    for (const [mk, v] of Object.entries(perMonth as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}$/.test(mk) && typeof v === 'number' && Number.isFinite(v)) months[mk] = v;
    }
    if (Object.keys(months).length) out[billId] = months;
  }
  return out;
}

/**
 * Keep card entries well-formed and give every card a `monthlyPayment`
 * (v11): cards saved before v11 have no such field, so they load with
 * 0 — balances and payments stay separate, and with every payment at 0
 * all monthly totals are exactly what v10 computed.
 */
function sanitizeCcTotals(raw: unknown): AppState['ccTotals'] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c) => c && typeof c === 'object' && typeof (c as any).id === 'string'
      && typeof (c as any).name === 'string'
      && typeof (c as any).amount === 'number' && Number.isFinite((c as any).amount))
    .map((c) => ({
      ...(c as AppState['ccTotals'][number]),
      monthlyPayment:
        typeof (c as any).monthlyPayment === 'number' && Number.isFinite((c as any).monthlyPayment)
          ? (c as any).monthlyPayment : 0,
    }));
}

/**
 * Keep bill entries well-formed and give every bill a `balanceOwed`
 * (v12): bills saved before v12 have no such field, so they load with
 * 0 — balances and monthly payments stay separate, and with every
 * balance at 0 all monthly totals and Total debt are exactly what
 * v11.2 computed.
 */
function sanitizeBills(raw: unknown): AppState['bills'] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b) => b && typeof b === 'object' && typeof (b as any).id === 'string'
      && typeof (b as any).name === 'string'
      && typeof (b as any).amount === 'number' && Number.isFinite((b as any).amount))
    .map((b) => ({
      ...(b as AppState['bills'][number]),
      balanceOwed:
        typeof (b as any).balanceOwed === 'number' && Number.isFinite((b as any).balanceOwed)
          ? (b as any).balanceOwed : 0,
    }));
}

/**
 * The user's chosen display name (v14): a trimmed string, max 40
 * chars. Anything else (missing on pre-v14 saves, non-string) loads
 * as '' — meaning "no override, derive the name from the account".
 */
function sanitizeProfileName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 40);
}

let counter = 0;
export function uid(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/** Merge a parsed/partial state over the defaults so older or partial
 * saves (local or cloud) never crash the app. */
export function normalizeState(parsed: Partial<AppState> | null | undefined): AppState {
  if (!parsed || typeof parsed !== 'object') return defaultState;
  return {
    profileName: sanitizeProfileName((parsed as any).profileName),
    settings: { ...defaultState.settings, ...(parsed.settings || {}) },
    bills: sanitizeBills(parsed.bills),
    expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
    ccTotals: sanitizeCcTotals(parsed.ccTotals),
    ccMonthly: Array.isArray(parsed.ccMonthly) ? parsed.ccMonthly : [],
    incomeEntries: Array.isArray((parsed as any).incomeEntries) ? (parsed as any).incomeEntries : [],
    billPayments: parsed.billPayments && typeof parsed.billPayments === 'object'
      ? parsed.billPayments : {},
    billPaymentOverrides: sanitizeOverrides((parsed as any).billPaymentOverrides),
  };
}

export async function loadState(): Promise<AppState> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState;
    return normalizeState(JSON.parse(raw) as Partial<AppState>);
  } catch {
    return defaultState;
  }
}

export async function saveState(state: AppState): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // A failed local save is non-fatal; the next change retries.
  }
}

export async function saveLocalBackup(state: AppState): Promise<void> {
  try {
    await AsyncStorage.setItem(BACKUP_KEY, JSON.stringify(state));
  } catch {
    // Best effort only — the cloud load still proceeds.
  }
}

/**
 * Remove every local copy of the budget from this device (v44
 * sign-out): the state key and the pre-cloud backup key. Callers must
 * run this only AFTER the Supabase session has ended, so the cleared
 * device can never push anything back to the cloud. The in-memory
 * reset to `defaultState` is the caller's job; the standing save
 * effect then persists that empty default under STORAGE_KEY, which
 * is equivalent to the key being absent (loadState returns the
 * default either way).
 */
export async function clearLocalState(): Promise<void> {
  try {
    await AsyncStorage.multiRemove([STORAGE_KEY, BACKUP_KEY]);
  } catch {
    // Best effort — the in-memory state has already been reset.
  }
}
