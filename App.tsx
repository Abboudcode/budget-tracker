import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Modal, Pressable, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import type { AppState, Bill, CreditCardMonthly, CreditCardTotal, Expense, IncomeEntry, PayFrequency } from './src/types';
import { BILL_CATEGORIES, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './src/types';
import {
  MONTH_NAMES, billsForMonth, buildCsv, ccMonthlyForMonth, effectiveBillAmount, expensesForMonth,
  formatDateLong, formatDateShort, formatMoney, getMonthSummary, incomeForMonth, isBillPaid, isValidDateString,
  lastDayOfMonth, monthKey, parseAmount, parseDateInput, resolveFormDate, todayIso,
} from './src/logic';
import { clearLocalState, defaultState, loadState, saveLocalBackup, saveState, uid } from './src/store';
import FlipCard, { type BreakdownLine, type BreakdownSection, type CardDetails } from './src/components/FlipCard';
import { supabase } from './src/supabase';
import {
  fetchCloudState, pushCloudState, type SyncStatus,
} from './src/sync';
import type { User } from '@supabase/supabase-js';

const ACCENT = '#315b7d';

/**
 * Short display name derived from the signed-in account (never
 * hardcoded). This is only the FALLBACK: the name actually shown is
 * the effective name computed in App — the user's own `profileName`
 * from the state (v14, set via "Edit name"; v15: from the header ⋯
 * menu) wins
 * whenever it is non-empty; this derivation is used only while no
 * override is set. Derivation order:
 *  1. user_metadata name / full_name — first word.
 *  2. Email local part: first run of letters, capitalized
 *     (moh_aboud@hotmail.com -> "Mohamad").
 *  3. user_metadata display_name — first word, LAST resort only: on the
 *     shared Harmony accounts this field has held placeholder values
 *     (Mohamad's account literally carries "Tester", which is where the
 *     old Account card's "(Tester)" suffix came from — it rendered
 *     display_name in parentheses after the email). The user never
 *     wants to see that value, so it must not outrank the email name.
 * Returns '' when nothing usable exists.
 */
function displayNameForUser(u: User | null): string {
  if (!u) return '';
  const meta: any = u.user_metadata || {};
  for (const key of ['name', 'full_name']) {
    const v = typeof meta[key] === 'string' ? meta[key].trim() : '';
    if (v) return v.split(/\s+/)[0];
  }
  const local = String(u.email || '').split('@')[0];
  const token = local.split(/[^A-Za-z]+/).filter(Boolean)[0];
  if (token) return token.charAt(0).toUpperCase() + token.slice(1);
  const dn = typeof meta.display_name === 'string' ? meta.display_name.trim() : '';
  if (dn) return dn.split(/\s+/)[0];
  return '';
}

type Tab = 'dashboard' | 'bills' | 'expenses' | 'cards' | 'payincome';
const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'bills', label: 'Bills' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'cards', label: 'Cards' },
  { id: 'payincome', label: 'Pay & Income' },
];

function CategoryChips({ values, value, onChange }: {
  values: readonly string[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsRow}>
      <View style={styles.chipsInner}>
        {values.map((c) => (
          <Pressable key={c} onPress={() => onChange(c)}
            style={[styles.chip, value === c && styles.chipActive]}>
            <Text style={[styles.chipText, value === c && styles.chipTextActive]}>{c}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

function Field({ label, ...props }: React.ComponentProps<typeof TextInput> & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput {...props} style={[styles.input, props.style]} placeholderTextColor="#94a3b8" />
    </View>
  );
}

function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

function MaskedAmount({ value, revealed, onToggle, style }: {
  value: string; revealed: boolean; onToggle: () => void;
  style?: import('react-native').StyleProp<import('react-native').TextStyle>;
}) {
  return (
    <Pressable onPress={onToggle} hitSlop={8} style={styles.maskPress}>
      <Text style={style}>{revealed ? value : '\u2022\u2022\u2022\u2022'}</Text>
      {!revealed ? <Text style={styles.tapHint}>Tap to see</Text> : null}
    </Pressable>
  );
}

function Row({ label, value, bold, danger, moneyId, revealed, onToggleReveal }: {
  label: string; value: string; bold?: boolean; danger?: boolean;
  moneyId?: string; revealed?: boolean; onToggleReveal?: (id: string) => void;
}) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, bold && styles.bold]}>{label}</Text>
      {moneyId && onToggleReveal ? (
        <MaskedAmount value={value} revealed={!!revealed}
          onToggle={() => onToggleReveal(moneyId)}
          style={[styles.rowValue, bold && styles.bold, danger && styles.danger]} />
      ) : (
        <Text style={[styles.rowValue, bold && styles.bold, danger && styles.danger]}>{value}</Text>
      )}
    </View>
  );
}

function PrimaryButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
      <Text style={styles.primaryBtnText}>{title}</Text>
    </Pressable>
  );
}

function SmallButton({ title, onPress, danger }: { title: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} style={styles.smallBtn}>
      <Text style={[styles.smallBtnText, danger && styles.danger]}>{title}</Text>
    </Pressable>
  );
}

/** 'YYYY-MM' -> 'November 2026' (a bill's start month, a usage entry's month). */
function formatMonthKey(mk: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(mk || '');
  if (!m) return mk;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return mk;
  return `${MONTH_NAMES[mo - 1]} ${m[1]}`;
}

type DetailsRow = { label: string; value: string };
type DetailsData = { title: string; rows: DetailsRow[] };

/**
 * v25: the reusable Details sheet — a view-only full-screen page in
 * the same style as the Paycheck/Income pages (navy header with the
 * title + Close, scrolling content). Amounts inside are SHOWN, never
 * masked: opening the sheet is a deliberate tap on the item itself,
 * like flipping a Dashboard card. The lists keep their masked
 * tap-to-reveal amounts; Edit / Delete / Mark Paid / Change stay on
 * the list rows — this sheet only shows. Close (and Android back via
 * onRequestClose) dismisses it.
 */
function DetailsSheet({ data, onClose }: { data: DetailsData | null; onClose: () => void }) {
  return (
    <Modal visible={data !== null} animationType="slide" onRequestClose={onClose}>
      <View style={styles.pageRoot}>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{data?.title ?? 'Details'}</Text>
          <Pressable onPress={onClose} style={styles.pageCloseBtn} hitSlop={8}>
            <Text style={styles.pageCloseText}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
          <Card>
            {(data?.rows ?? []).map((r) => (
              <Row key={r.label} label={r.label} value={r.value} />
            ))}
          </Card>
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * v26: the Dashboard breakdown sheet — the other half of "when I flip
 * it, where can I see the details?". Same full-screen page style as
 * DetailsSheet (navy header with the card's title + Close). It lists
 * the individual payments inside one Dashboard card's total: each
 * line shows the payment's name, its amount, and — under the name —
 * its date and/or a small sub-label (category, type, "Card payment",
 * …). A header row at the top shows the card's total. Grouped cards
 * (Total spending) render one Card per section under a subheading.
 * View-only, amounts SHOWN (reaching it takes two deliberate taps:
 * flip the card, then "See details ›" on its back).
 */
function BreakdownSheet({ data, onClose }: { data: CardDetails | null; onClose: () => void }) {
  return (
    <Modal visible={data !== null} animationType="slide" onRequestClose={onClose}>
      <View style={styles.pageRoot}>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{data?.title ?? 'Details'}</Text>
          <Pressable onPress={onClose} style={styles.pageCloseBtn} hitSlop={8}>
            <Text style={styles.pageCloseText}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
          {data ? (
            <>
              <Card>
                <Row label="Total" value={data.total} bold />
              </Card>
              {data.sections.map((sec, i) => (
                <React.Fragment key={sec.heading ?? `section-${i}`}>
                  {sec.heading ? <Text style={styles.sectionHeading}>{sec.heading}</Text> : null}
                  <Card>
                    {sec.lines.map((l, j) => (
                      <View key={`${l.name}-${j}`} style={styles.breakdownLine}>
                        <View style={styles.listMain}>
                          <Text style={styles.listTitle}>{l.name}</Text>
                          {l.sub || l.date ? (
                            <Text style={styles.listSub}>{[l.sub, l.date].filter(Boolean).join(' · ')}</Text>
                          ) : null}
                        </View>
                        <Text style={styles.listAmount}>{l.amount}</Text>
                      </View>
                    ))}
                  </Card>
                </React.Fragment>
              ))}
            </>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

export default function App() {
  const now = new Date();
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<AppState>(defaultState);
  const [tab, setTab] = useState<Tab>('dashboard');
  // Privacy: in-memory only, never persisted — everything hidden on reload.
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const isRevealed = (id: string) => revealedIds.has(id);
  const toggleReveal = (id: string) => setRevealedIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const hideAll = () => setRevealedIds(new Set());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1); // 1-12

  // ---- Month/year picker (tap the date label) ----
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftYear, setDraftYear] = useState(now.getFullYear());
  const [draftMonth, setDraftMonth] = useState(now.getMonth() + 1); // 1-12

  // Settings form
  const [paycheckText, setPaycheckText] = useState('');
  const [paydateText, setPaydateText] = useState('');
  const [payFrequency, setPayFrequency] = useState<PayFrequency>('biweekly');
  // v19: the paycheck form and everything income-related live on
  // their own full-screen pages (Modals). v31: the Pay & Income tab
  // itself is two full-page flip cards (Paycheck / Income, the
  // Bills-tab v28–v30 machinery in an inverse design) — tapping a
  // card flips it, then opens its page; the sign-in form moved to
  // its own page too (see signInPageOpen below). All of these are
  // in-memory UI states only — never persisted, never synced, and
  // The pages close with their own Close button. (v38 removed the
  // header's ← back button and its view-history stack entirely —
  // he said "Now no need for the back arrow".)
  // (Supersedes the v19 rows + ⋯ menus design, and before it the
  // v17 collapsed-row / paycheckEditing design.)
  const [paycheckPageOpen, setPaycheckPageOpen] = useState(false);
  // v20: the Paycheck page opens in one of two modes. 'new' (card
  // tap) = a BLANK form — a fresh open
  // never shows the saved values, the same philosophy as v18's
  // empty date fields. 'edit' (the "Edit saved paycheck" button on
  // the page itself, v31) = the form prefilled from the saved
  // settings, with Delete / Clear shown. Both openers fully
  // (re)initialize the form fields, so nothing stale survives a
  // close.
  const [paycheckPageMode, setPaycheckPageMode] = useState<'new' | 'edit'>('new');
  const [incomePageOpen, setIncomePageOpen] = useState(false);
  // v27: the Bills tab is two tappable cards; each opens its own
  // full-screen page. `billListPageOpen` is the "Bill Total this
  // month" page (total + search + the bills list). `billFormPageOpen`
  // is the bill form page, in add or edit mode; `billFormOverList`
  // records WHERE it was opened from — the tab's "Add new Bill" card
  // (false: the page renders as the root-level Modal and closing it
  // returns to the tab) or a bill row's Edit button on the list page
  // (true: the page renders as the copy nested inside the list page's
  // Modal — the v25 nesting pattern — and closing it returns to the
  // list). In-memory UI state only, like the other pages.
  const [billListPageOpen, setBillListPageOpen] = useState(false);
  const [billFormPageOpen, setBillFormPageOpen] = useState(false);
  const [billFormOverList, setBillFormOverList] = useState(false);
  // v33: the Expenses tab gets the same two-page treatment.
  // `expListPageOpen` is the "Show Expenses" page (search + the
  // month's total + the list + category totals). `expFormPageOpen`
  // is the expense form page, in add or edit mode; `expFormOverList`
  // records WHERE it was opened from — the tab's "Add Expenses"
  // card (false: root-level Modal, closing returns to the tab) or
  // an expense row's Edit button on the Show page (true: the copy
  // nested inside the Show page's Modal, closing returns to the
  // list). In-memory UI state only, like the other pages.
  const [expListPageOpen, setExpListPageOpen] = useState(false);
  const [expFormPageOpen, setExpFormPageOpen] = useState(false);
  const [expFormOverList, setExpFormOverList] = useState(false);
  // v34: the Cards tab gets THREE pages. `ccListPageOpen` is the
  // "Credit Cards" page (the cards list + the "Add a Credit Card"
  // button). `ccFormPageOpen` is the card form page — it only ever
  // opens nested inside the Credit Cards page (from its Add button
  // in add mode, or a card row's Edit in edit mode), so it needs no
  // root-level copy and no over-list flag. `ccUsedPageOpen` is the
  // "Credit card used this month" page (the usage form at the top,
  // the month's usage list under it). `ccTotalsPageOpen` is the
  // "Total Credit Cards" page (read-only masked totals rows).
  // In-memory UI state only, like the other pages.
  const [ccListPageOpen, setCcListPageOpen] = useState(false);
  const [ccFormPageOpen, setCcFormPageOpen] = useState(false);
  const [ccUsedPageOpen, setCcUsedPageOpen] = useState(false);
  const [ccTotalsPageOpen, setCcTotalsPageOpen] = useState(false);
  // v28: the Bills tab's two cards are REAL flip cards (the Dashboard
  // FlipCard, `titleOnlyBack` backs). Their flip state is deliberately
  // NOT part of revealedIds — a flipped navigation card must not light
  // up the header "Hide all" button, which is about money amounts, and
  // "Hide all" must never flip these back mid-navigation. Tapping a
  // card flips it over; when the flip has played, its v27 page opens
  // (the flip-open handlers live next to the bill page openers below).
  // The flip resets to the front when the page closes or the tab
  // changes (effects below), so no card is ever left stuck flipped.
  const [billAddCardFlipped, setBillAddCardFlipped] = useState(false);
  const [billTotalCardFlipped, setBillTotalCardFlipped] = useState(false);
  const billFlipTimers = useRef<{ add?: ReturnType<typeof setTimeout>; total?: ReturnType<typeof setTimeout> }>({});
  // v31: the Pay & Income tab's two navigation flip cards — the same
  // machinery as the Bills cards above (flip state kept OUT of
  // revealedIds, a 430 ms timer opens the page once the flip has
  // played, effects reset the cards when their page closes or the
  // tab changes). The flip-open handlers live next to the income
  // openers below.
  const [paycheckCardFlipped, setPaycheckCardFlipped] = useState(false);
  const [incomeCardFlipped, setIncomeCardFlipped] = useState(false);
  const payFlipTimers = useRef<{ paycheck?: ReturnType<typeof setTimeout>; income?: ReturnType<typeof setTimeout> }>({});
  // v33: the Expenses tab's two navigation flip cards — the same
  // machinery again (flip state OUT of revealedIds, 430 ms flip-open
  // timers, reset effects by the expense openers below).
  const [expAddCardFlipped, setExpAddCardFlipped] = useState(false);
  const [expShowCardFlipped, setExpShowCardFlipped] = useState(false);
  const expFlipTimers = useRef<{ add?: ReturnType<typeof setTimeout>; show?: ReturnType<typeof setTimeout> }>({});
  // v34: the Cards tab's THREE navigation flip cards — the same
  // machinery again (flip state OUT of revealedIds, 430 ms
  // flip-open timers, reset effects by the credit-card openers
  // below).
  const [ccCardsCardFlipped, setCcCardsCardFlipped] = useState(false);
  const [ccUsedCardFlipped, setCcUsedCardFlipped] = useState(false);
  const [ccTotalsCardFlipped, setCcTotalsCardFlipped] = useState(false);
  const ccFlipTimers = useRef<{ cards?: ReturnType<typeof setTimeout>; used?: ReturnType<typeof setTimeout>; totals?: ReturnType<typeof setTimeout> }>({});
  // v31: the sign-in / create-account form lives on its own
  // full-screen page now, opened from the slim bar the Pay & Income
  // tab shows while signed out. In-memory UI state only.
  const [signInPageOpen, setSignInPageOpen] = useState(false);
  // v25: Details sheet state (see DetailsSheet above). Every list
  // now lives on its own page, so each page carries its own nested
  // sheet state: `incomeDetails` serves the copy inside the Income
  // page Modal, so an income entry's sheet opens over that page
  // instead of stacking on another sheet. Since v27 the bills list
  // lives on its own page too, so `billDetails` serves the copy
  // nested inside the bills list page Modal, the same way. Since
  // v33 the expenses list lives on the "Show Expenses" page, so
  // `expDetails` serves the copy nested inside that page's Modal.
  // Since v34 the cards list and the usage list live on their own
  // pages too, served by `ccDetails` and `ccUsageDetails` — the
  // old root-level sheet state (which served the Cards tab's rows
  // when they sat on the main tab) is gone with this change; the
  // DetailsSheet component itself is unchanged and still used by
  // every page's nested copy.
  // All are in-memory UI state only — never persisted, never synced.
  const [incomeDetails, setIncomeDetails] = useState<DetailsData | null>(null);
  const [billDetails, setBillDetails] = useState<DetailsData | null>(null);
  const [expDetails, setExpDetails] = useState<DetailsData | null>(null);
  const [ccDetails, setCcDetails] = useState<DetailsData | null>(null);
  const [ccUsageDetails, setCcUsageDetails] = useState<DetailsData | null>(null);
  // v26: the Dashboard breakdown sheet (see BreakdownSheet above) —
  // set from a flipped card's "See details ›" affordance. In-memory
  // UI state only, like the sheets above.
  const [cardDetails, setCardDetails] = useState<CardDetails | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const incomeScrollRef = useRef<any>(null);
  const mainScrollRef = useRef<any>(null);
  // v34: the "Credit card used this month" page's ScrollView — a
  // usage row's Edit loads the entry into the form at the TOP of
  // the page, so Edit scrolls the page up to the form (the Income
  // page's pattern).
  const ccUsedScrollRef = useRef<any>(null);

  // Bill form
  const [billName, setBillName] = useState('');
  const [billAmount, setBillAmount] = useState('');
  // Optional loan balance (v12): what is still owed on a mortgage/loan
  // bill. Counts in Total debt only — never in monthly payments.
  const [billBalanceOwed, setBillBalanceOwed] = useState('');
  const [billDay, setBillDay] = useState('');
  const [billCategory, setBillCategory] = useState('Other');
  const [billAutopay, setBillAutopay] = useState(false);
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [billSearch, setBillSearch] = useState('');
  // Add Bill only (v10): optional "payment this month" — when filled and
  // different from Amount, it becomes a payment override for the
  // currently selected month (and carries forward until changed).
  const [billPaymentThisMonth, setBillPaymentThisMonth] = useState('');
  // Per-row inline editor for a bill's payment in the selected month.
  const [payEditBillId, setPayEditBillId] = useState<string | null>(null);
  const [payEditText, setPayEditText] = useState('');

  // Expense form
  const [expName, setExpName] = useState('');
  const [expAmount, setExpAmount] = useState('');
  // v18: starts EMPTY (placeholder only) — no pre-filled date the user
  // didn't type. Blank on save = today (add) / the entry's date (edit).
  const [expDate, setExpDate] = useState('');
  const [expCategory, setExpCategory] = useState('Grocery');
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [expSearch, setExpSearch] = useState('');

  // Income form
  const [incName, setIncName] = useState('');
  const [incAmount, setIncAmount] = useState('');
  // v18: starts EMPTY, same rule as the expense date above.
  const [incDate, setIncDate] = useState('');
  const [incCategory, setIncCategory] = useState('Other Income');
  const [editingIncId, setEditingIncId] = useState<string | null>(null);
  const [incSearch, setIncSearch] = useState('');

  // ---- Account / auth (same Supabase accounts as the Harmony app) ----
  // Sign-in is OPTIONAL: signed out, the app works fully in local mode.
  const [user, setUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<'signin' | 'create'>('signin');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [authStatus, setAuthStatus] = useState('');
  const [authIsError, setAuthIsError] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('signedout');
  const userRef = useRef<User | null>(null);
  const stateRef = useRef<AppState>(defaultState);
  const loadedRef = useRef(false);
  // The user id whose initial cloud fetch/upload has already run, so the
  // initial sync happens once per sign-in, not on every auth event.
  const initialSyncForRef = useRef<string | null>(null);
  // The user id whose initial sync has fully COMPLETED (cloud state
  // applied, local state uploaded as the first row, or table missing).
  // The debounced-push effect must not upsert before this is set for
  // the current user (v11.2 fix): runInitialSync marks the sync as
  // STARTED synchronously, but its fetch is still in flight while the
  // 1.5s debounce can fire — an early upsert of a fresh second device's
  // empty local state would overwrite the cloud row before the fetch
  // returns, wiping the first device's data. On a generic fetch error
  // this stays unset (pushes stay gated) and the next sign-in retries.
  const initialSyncDoneRef = useRef<string | null>(null);
  // JSON of the last state known to be in the cloud, to skip no-op pushes
  // (including the state we just loaded FROM the cloud).
  const lastSyncedJsonRef = useRef<string | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- Display name override (v14; header ⋯ menu since v15) ----
  // The name shown in the header (its ONLY home since v15 — the Pay &
  // Income name block is gone). The user sets it once via "Edit name"
  // in the header ⋯ menu; it is stored as state.profileName so it
  // syncs to his other devices. Empty override = derived name.
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  // Close the menu/editor whenever the signed-in account changes, so a
  // stale draft from a previous session/account never lingers.
  useEffect(() => { setEditingName(false); setAccountMenuOpen(false); }, [user?.id]);

  // Credit card forms
  const [ccTotalName, setCcTotalName] = useState('');
  const [ccTotalAmount, setCcTotalAmount] = useState('');
  const [ccTotalMonthlyPayment, setCcTotalMonthlyPayment] = useState('');
  const [editingCcTotalId, setEditingCcTotalId] = useState<string | null>(null);
  const [ccMonthDesc, setCcMonthDesc] = useState('');
  const [ccMonthAmount, setCcMonthAmount] = useState('');
  const [editingCcMonthId, setEditingCcMonthId] = useState<string | null>(null);

  useEffect(() => {
    loadState().then((s) => {
      setState(s);
      setPaycheckText(s.settings.paycheck ? String(s.settings.paycheck) : '');
      setPaydateText(s.settings.firstPaydate ? formatDateLong(s.settings.firstPaydate) : '');
      setPayFrequency(s.settings.payFrequency || 'biweekly');
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (loaded) saveState(state);
  }, [state, loaded]);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { loadedRef.current = loaded; }, [loaded]);
  useEffect(() => { userRef.current = user; }, [user]);

  // Apply a state that came from the cloud: refresh the whole UI,
  // including the paycheck form fields, like the local-load path does.
  const applyCloudState = (cloud: AppState) => {
    lastSyncedJsonRef.current = JSON.stringify(cloud);
    setState(cloud);
    setPaycheckText(cloud.settings.paycheck ? String(cloud.settings.paycheck) : '');
    setPaydateText(cloud.settings.firstPaydate ? formatDateLong(cloud.settings.firstPaydate) : '');
    setPayFrequency(cloud.settings.payFrequency || 'biweekly');
  };

  // Initial sync for a freshly signed-in user: if the cloud has a row,
  // it wins (local state is backed up first); if not, the current local
  // state becomes the first cloud row. Missing table = friendly setup
  // status, local data untouched.
  const runInitialSync = async (u: User) => {
    if (initialSyncForRef.current === u.id) return;
    initialSyncForRef.current = u.id;
    setSyncStatus('syncing');
    const res = await fetchCloudState(u.id);
    if (userRef.current?.id !== u.id) return; // signed out meanwhile
    if (res.missingTable) {
      // No cloud row can exist yet, so there is nothing to protect:
      // pushes are safe (they will just report the setup status too).
      initialSyncDoneRef.current = u.id;
      setSyncStatus('setup');
      return;
    }
    if (res.error) { setSyncStatus('failed'); return; } // pushes stay gated; next sign-in retries
    if (res.state) {
      await saveLocalBackup(stateRef.current);
      applyCloudState(res.state);
      initialSyncDoneRef.current = u.id;
      setSyncStatus('synced');
    } else {
      const local = stateRef.current;
      const push = await pushCloudState(u.id, local);
      if (userRef.current?.id !== u.id) return;
      if (push.ok) {
        lastSyncedJsonRef.current = JSON.stringify(local);
        initialSyncDoneRef.current = u.id;
        setSyncStatus('synced');
      } else {
        if (push.missingTable) initialSyncDoneRef.current = u.id;
        setSyncStatus(push.missingTable ? 'setup' : 'failed');
      }
    }
  };

  // Session: restore on load, then follow auth changes. Signed-in means
  // a real user — never gate on is_anonymous (Harmony lesson).
  useEffect(() => {
    let live = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!live) return;
      const u = data.session?.user ?? null;
      setUser(u && !u.is_anonymous ? u : null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ?? null;
      setUser(u && !u.is_anonymous ? u : null);
    });
    return () => { live = false; sub.subscription.unsubscribe(); };
  }, []);

  // Kick off the initial cloud sync once we have both a user and the
  // locally loaded state.
  useEffect(() => {
    if (user && loaded) void runInitialSync(user);
    if (!user) {
      initialSyncForRef.current = null;
      initialSyncDoneRef.current = null;
      lastSyncedJsonRef.current = null;
      setSyncStatus('signedout');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, loaded]);

  // While signed in, push every state change to the cloud (debounced).
  // Signing out stops this automatically: user becomes null. (v44:
  // sign-out also clears the budget off this device — see the sign-out
  // flow below; the clear is sequenced after the session ends and the
  // sync refs are nulled first, so this effect can never push the
  // cleared empty state to the cloud.)
  useEffect(() => {
    if (!user || !loaded) return;
    // Gate on the initial sync being COMPLETE, not merely started:
    // until the first fetch/upload decision has finished, an upsert
    // could beat the fetch and overwrite cloud data (v11.2 race fix).
    if (initialSyncDoneRef.current !== user.id) return;
    if (syncStatus === 'setup') return; // no table yet — retry next sign-in
    const json = JSON.stringify(state);
    if (json === lastSyncedJsonRef.current) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(async () => {
      const u = userRef.current;
      if (!u) return;
      setSyncStatus('syncing');
      const push = await pushCloudState(u.id, stateRef.current);
      if (userRef.current?.id !== u.id) return;
      if (push.ok) {
        lastSyncedJsonRef.current = JSON.stringify(stateRef.current);
        setSyncStatus('synced');
      } else {
        setSyncStatus(push.missingTable ? 'setup' : 'failed');
      }
    }, 1500);
    return () => { if (syncTimerRef.current) clearTimeout(syncTimerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, user, loaded]);

  // ---- Auth actions (mirror the Harmony account screen) ----
  const sayAuth = (msg: string, err = false) => { setAuthStatus(msg); setAuthIsError(err); };
  const guardAuth = async (fn: () => Promise<void>) => {
    if (authBusy) return;
    setAuthBusy(true);
    try { await fn(); } finally { setAuthBusy(false); }
  };
  const doSignIn = () => guardAuth(async () => {
    if (!loginEmail.trim() || !loginPassword) { sayAuth('Please fill in your email and password.', true); return; }
    const { error } = await supabase.auth.signInWithPassword({
      email: loginEmail.trim(), password: loginPassword,
    });
    if (error) sayAuth(error.message, true);
    else { sayAuth('Signed in. Welcome back!'); setLoginPassword(''); }
  });
  const doForgotPassword = () => guardAuth(async () => {
    if (!loginEmail.trim()) { sayAuth('Enter your email above first, then tap Forgot password.', true); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(loginEmail.trim());
    if (error) sayAuth(error.message, true);
    else sayAuth('Password reset email sent — check your inbox.');
  });
  const doCreateAccount = () => guardAuth(async () => {
    if (!createEmail.trim() || !createPassword) { sayAuth('Please fill in your email and a password.', true); return; }
    const { data, error } = await supabase.auth.signUp({
      email: createEmail.trim(),
      password: createPassword,
      options: { data: { display_name: createName.trim() } },
    });
    if (error) { sayAuth(error.message, true); return; }
    setLoginEmail(createEmail.trim());
    if (data.session) {
      sayAuth('Account created and signed in. Welcome!');
    } else {
      sayAuth(`Account created for ${createEmail.trim()} — please check your email and tap the confirmation link, then sign in.`);
    }
    setCreatePassword('');
  });
  const doResendConfirmation = () => guardAuth(async () => {
    if (!createEmail.trim()) { sayAuth('Enter the email you signed up with first.', true); return; }
    const { error } = await supabase.auth.resend({ type: 'signup', email: createEmail.trim() });
    if (error) sayAuth(error.message, true);
    else sayAuth('Confirmation email sent again — check your inbox.');
  });
  // v44 sign-out (Mohamad's explicit choice after seeing the signed-
  // out budget still on the phone: "Clear it from the phone").
  // Signing out now REMOVES the budget from this device. The copy in
  // the account's cloud backup is untouched, and signing back in
  // downloads it again via the unchanged initial-sync path. The
  // sequence is fixed: confirm -> one final backup push -> end the
  // session -> clear the device. Steps live in three functions:
  // doSignOut (confirm), confirmSignOut (backup + warning path),
  // finishSignOutInner (session end + clear).
  const doSignOut = () => {
    Alert.alert(
      'Sign out?',
      'Your budget is backed up to your account and will be removed from this phone. Sign back in any time to get it all back.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => { void confirmSignOut(); } },
      ],
    );
  };

  // Step 2: one last backup push, awaited before anything else
  // happens. If the cloud already holds exactly this state
  // (lastSyncedJsonRef), there is provably nothing new to push and
  // we proceed at once. If the push fails (offline, error), nothing
  // is signed out or cleared yet — a second alert warns that the
  // newest changes would be lost and lets the user stay signed in.
  const confirmSignOut = () => guardAuth(async () => {
    const u = userRef.current;
    if (!u) return;
    const current = stateRef.current;
    const json = JSON.stringify(current);
    let backedUp = json === lastSyncedJsonRef.current;
    if (!backedUp) {
      // A pending debounced push must not fire during sign-out.
      if (syncTimerRef.current) { clearTimeout(syncTimerRef.current); syncTimerRef.current = null; }
      const push = await pushCloudState(u.id, current);
      if (userRef.current?.id !== u.id) return; // session changed meanwhile
      if (push.ok) { lastSyncedJsonRef.current = json; backedUp = true; }
    }
    if (!backedUp) {
      Alert.alert(
        'Backup did not finish',
        'Your latest changes could not be backed up. If you sign out now, they will be lost.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign out anyway', style: 'destructive', onPress: () => { void finishSignOut(); } },
        ],
      );
      return;
    }
    await finishSignOutInner();
  });

  const finishSignOut = () => guardAuth(async () => { await finishSignOutInner(); });

  // Step 3: end the session FIRST, clear the device SECOND — the
  // order is the safety. Every cloud push requires a signed-in user
  // (this screen's push effect early-returns without one, and the
  // budget_states row is only writable as that user), so once
  // signOut() completes, no push can ever carry the cleared state.
  // Belt and braces before the state reset: the pending debounce
  // timer is cleared and the sync refs are nulled synchronously,
  // which closes the push effect's gate (initialSyncDoneRef) no
  // matter how React's state updates interleave. On the NEXT
  // sign-in, runInitialSync fetches the cloud row before any push
  // is allowed (the v11.2 gate), so the cloud budget — never the
  // empty device state — is what comes back.
  const finishSignOutInner = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) { sayAuth(error.message, true); return; }
    if (syncTimerRef.current) { clearTimeout(syncTimerRef.current); syncTimerRef.current = null; }
    initialSyncForRef.current = null;
    initialSyncDoneRef.current = null;
    lastSyncedJsonRef.current = null;
    await clearLocalState(); // STORAGE_KEY + BACKUP_KEY off the device
    setRevealedIds(new Set());
    setPaycheckText(''); setPaydateText(''); setPayFrequency('biweekly');
    stateRef.current = defaultState;
    setState(defaultState); // the save effect persists this empty default locally
    sayAuth('Signed out. Your budget was removed from this phone — sign back in to get it back.');
  };

  const key = monthKey(year, month);
  const summary = useMemo(() => getMonthSummary(state, year, month), [state, year, month]);
  // A paycheck counts as "set" exactly when the income math uses it:
  // an amount AND a known payday are both saved (see getMonthSummary).
  const paycheckSet = !!(state.settings.paycheck && state.settings.firstPaydate);

  // Move to a new view (tab switch or month change). v38: this used
  // to push the previous view onto a history stack for the header's
  // Back button; the button and the stack are gone, so navigation is
  // a plain state change — the month picker and the tab bar are the
  // ways to move, exactly as they were.
  const navigateTo = (next: { tab: Tab; year: number; month: number }) => {
    setTab(next.tab); setYear(next.year); setMonth(next.month);
  };

  const navigateToTab = (nextTab: Tab) => navigateTo({ tab: nextTab, year, month });

  const goToMonth = (y: number, m: number) => navigateTo({ tab, year: y, month: m });

  const openPicker = () => {
    setDraftYear(year);
    setDraftMonth(month);
    setPickerOpen(true);
  };

  // Picking a month in the picker applies immediately and closes it.
  // Year steppers/chips only move the picker's draft year (no close).
  const applyPickedMonth = (m: number) => {
    setDraftMonth(m);
    goToMonth(draftYear, m);
    setPickerOpen(false);
  };

  const jumpToToday = () => {
    const t = new Date();
    goToMonth(t.getFullYear(), t.getMonth() + 1);
    setPickerOpen(false);
  };

  const confirmDelete = (label: string, onYes: () => void) => {
    Alert.alert('Delete', `Delete ${label}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onYes },
    ]);
  };

  // ---- Settings ----
  const saveSettings = () => {
    try {
      const amount = paycheckText.trim() === '' ? 0 : parseAmount(paycheckText);
      const paydayIso = paydateText.trim() === '' ? '' : parseDateInput(paydateText);
      // v20: a paycheck only counts when BOTH an amount and a payday
      // are saved (see paycheckSet), so both are required here — same
      // alert as before. This is what makes the v20 blank "new" form
      // safe: a stray Save tap on it can never replace the saved
      // paycheck with empty values.
      if (amount <= 0) throw new Error('amount');
      if (paydayIso === null || paydayIso === '') throw new Error('date');
      setState((s) => ({ ...s, settings: { paycheck: amount, firstPaydate: paydayIso, payFrequency } }));
      setPaycheckPageOpen(false); // v19: saving closes the Paycheck page (the card's "Set · …" line is the feedback)
    } catch {
      Alert.alert('Invalid entry', 'Enter a valid paycheck amount (example: 3,616.69) and a payday like 08-30-2026.');
    }
  };
  const clearSettings = () => confirmDelete('the saved paycheck settings', () => {
    setState((s) => ({ ...s, settings: { paycheck: 0, firstPaydate: '', payFrequency: 'biweekly' } }));
    setPaycheckText(''); setPaydateText(''); setPayFrequency('biweekly');
    setPaycheckPageOpen(false); // v19: clearing closes the Paycheck page too (card shows "Not set yet")
  });
  // Re-syncs the form fields from the saved settings (same sync the
  // load/cloud paths do). Used by EDIT mode only (v20).
  const syncPaycheckForm = () => {
    setPaycheckText(state.settings.paycheck ? String(state.settings.paycheck) : '');
    setPaydateText(state.settings.firstPaydate ? formatDateLong(state.settings.firstPaydate) : '');
    setPayFrequency(state.settings.payFrequency || 'biweekly');
  };
  // v20 NEW mode (card tap): blank form —
  // amount and payday empty, frequency back to the biweekly default.
  const openPaycheckPageNew = () => {
    setPaycheckText(''); setPaydateText(''); setPayFrequency('biweekly');
    setPaycheckPageMode('new');
    setPaycheckPageOpen(true);
  };
  // v20 EDIT mode (the "Edit saved paycheck" button under the note
  // on the page itself, v31): form prefilled from the saved
  // settings, exactly as v19's only open mode behaved.
  const openPaycheckPageEdit = () => {
    syncPaycheckForm();
    setPaycheckPageMode('edit');
    setPaycheckPageOpen(true);
  };
  // Closing needs no cleanup: both openers fully (re)initialize the
  // form, so unsaved typing can never linger into the next open.
  const closePaycheckPage = () => setPaycheckPageOpen(false);

  // ---- Bills ----
  const resetBillForm = () => {
    setBillName(''); setBillAmount(''); setBillBalanceOwed(''); setBillDay('');
    setBillCategory('Other'); setBillAutopay(false); setEditingBillId(null);
    setBillPaymentThisMonth('');
  };
  const saveBill = () => {
    try {
      const amount = parseAmount(billAmount);
      const day = Number(billDay);
      if (!billName.trim() || amount < 0 || !Number.isInteger(day) || day < 1 || day > 31) throw new Error('bad');
      // Optional loan balance (v12): empty means 0 (no balance). It is
      // stored on the bill in both add and edit, independent of the
      // monthly amount — changing one never changes the other.
      const balanceOwed = billBalanceOwed.trim() === '' ? 0 : parseAmount(billBalanceOwed);
      if (balanceOwed < 0) throw new Error('bad');
      // Optional "payment this month": only meaningful when adding, and
      // only stored when it actually differs from the regular Amount.
      const paymentText = billPaymentThisMonth.trim();
      const paymentThisMonth = !editingBillId && paymentText !== '' ? parseAmount(paymentText) : null;
      if (paymentThisMonth !== null && paymentThisMonth < 0) throw new Error('bad');
      if (editingBillId) {
        setState((s) => ({ ...s, bills: s.bills.map((b) => b.id === editingBillId
          ? { ...b, name: billName.trim(), amount, balanceOwed, dueDay: day, category: billCategory, autopay: billAutopay } : b) }));
      } else {
        const bill: Bill = {
          id: uid(), name: billName.trim(), amount, balanceOwed, dueDay: day,
          category: billCategory, autopay: billAutopay, startMonth: key,
        };
        setState((s) => {
          const next = { ...s, bills: [...s.bills, bill] };
          if (paymentThisMonth !== null && paymentThisMonth !== amount) {
            next.billPaymentOverrides = {
              ...(s.billPaymentOverrides || {}),
              [bill.id]: { [key]: paymentThisMonth },
            };
          }
          return next;
        });
      }
      // v27: a successful save closes the form page — back to the
      // Bills tab in add mode, back to the bills list in edit mode
      // (closeBillFormPage also resets the form). A failed save keeps
      // the page open with the alert below, as before.
      closeBillFormPage();
    } catch {
      Alert.alert('Invalid bill', 'Enter a bill name, valid amount, and due day from 1 to 31.');
    }
  };
  // ---- Per-month bill payment overrides (v10) ----
  // Saving writes an override for the SELECTED month only; the carry-
  // forward rule in effectiveBillAmount makes it the payment for later
  // months too, until a newer override replaces it.
  const startEditPayment = (b: Bill) => {
    setPayEditBillId(b.id);
    setPayEditText(String(effectiveBillAmount(state, b, key)));
  };
  const cancelEditPayment = () => { setPayEditBillId(null); setPayEditText(''); };
  const savePaymentOverride = (b: Bill) => {
    try {
      const amount = parseAmount(payEditText);
      if (amount < 0) throw new Error('bad');
      setState((s) => ({
        ...s,
        billPaymentOverrides: {
          ...(s.billPaymentOverrides || {}),
          [b.id]: { ...(s.billPaymentOverrides?.[b.id] || {}), [key]: amount },
        },
      }));
      cancelEditPayment();
    } catch {
      Alert.alert('Invalid amount', 'Enter a valid payment amount (example: 130.00).');
    }
  };
  const editBill = (b: Bill) => {
    setEditingBillId(b.id); setBillName(b.name); setBillAmount(String(b.amount));
    setBillBalanceOwed(b.balanceOwed ? String(b.balanceOwed) : '');
    setBillDay(String(b.dueDay)); setBillCategory(b.category); setBillAutopay(b.autopay);
  };
  const togglePaid = (b: Bill) => {
    const pkey = `${b.id}|${key}`;
    setState((s) => ({ ...s, billPayments: { ...s.billPayments, [pkey]: !s.billPayments[pkey] } }));
  };
  // ---- Bill form page openers (v27) ----
  // ADD (the tab's "Add new Bill" card): the form starts EMPTY every
  // time (his v20 rule — a fresh open never shows old values), at the
  // root level. EDIT (a bill row's Edit button on the list page):
  // editBill prefills the form, and the page opens as the copy nested
  // inside the list page's Modal, so closing it lands back on the
  // list. Closing the form page — by Close, by Android back, or by a
  // successful save — ALWAYS resets the form: unsaved typing and a
  // loaded edit are discarded, never carried into the next open.
  const openBillFormPageNew = () => {
    resetBillForm();
    setBillFormOverList(false);
    setBillFormPageOpen(true);
  };
  const openBillFormPageEdit = (b: Bill) => {
    cancelEditPayment();
    editBill(b);
    setBillFormOverList(true);
    setBillFormPageOpen(true);
  };
  const closeBillFormPage = () => {
    setBillFormPageOpen(false);
    setBillFormOverList(false);
    resetBillForm();
  };
  // ---- Bills tab flip cards (v28) ----
  // Tapping a card flips it over (the FlipCard animation runs 400 ms);
  // once the flip has played, its page opens — the form page for "Add
  // new Bill" (blank, via openBillFormPageNew), the list page for
  // "Bill Total this month". A tap while the card is already flipped
  // (flip playing, or its page open above the tab) is ignored.
  const flipOpenBillFormPage = () => {
    if (billAddCardFlipped) return;
    setBillAddCardFlipped(true);
    billFlipTimers.current.add = setTimeout(() => openBillFormPageNew(), 430);
  };
  const flipOpenBillListPage = () => {
    if (billTotalCardFlipped) return;
    setBillTotalCardFlipped(true);
    billFlipTimers.current.total = setTimeout(() => setBillListPageOpen(true), 430);
  };
  // A card returns to its front face when its page closes — by Close,
  // by Android back, or by a successful save (saveBill closes the form
  // page) — so no card is left stuck flipped. (The form page also
  // opens in EDIT mode from a list row; that never touches the Add
  // card, which is already on its front then.)
  useEffect(() => { if (!billFormPageOpen) setBillAddCardFlipped(false); }, [billFormPageOpen]);
  useEffect(() => { if (!billListPageOpen) setBillTotalCardFlipped(false); }, [billListPageOpen]);
  // Leaving the Bills tab cancels any pending flip-open and resets
  // both cards to their fronts.
  useEffect(() => {
    if (tab === 'bills') return;
    if (billFlipTimers.current.add) clearTimeout(billFlipTimers.current.add);
    if (billFlipTimers.current.total) clearTimeout(billFlipTimers.current.total);
    setBillAddCardFlipped(false);
    setBillTotalCardFlipped(false);
  }, [tab]);
  // v29: entering the Bills tab scrolls the main view back to the top,
  // so the two fill cards start exactly at the month bar (the tab
  // itself is not scrollable — see the main ScrollView below).
  // v31: the Pay & Income tab is a fill tab too — same treatment.
  // v33: the Expenses tab is a fill tab too — same treatment.
  // v34: the Cards tab is a fill tab too — same treatment.
  useEffect(() => {
    if (tab === 'bills' || tab === 'payincome' || tab === 'expenses' || tab === 'cards') mainScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [tab]);

  // ---- Expenses ----
  const resetExpForm = () => {
    // v18: the date clears back to empty too, like the other fields.
    setExpName(''); setExpAmount(''); setExpDate(''); setEditingExpId(null); setExpCategory('Grocery');
  };
  const saveExpense = () => {
    try {
      const amount = parseAmount(expAmount);
      // v18: blank date field = today when adding; when editing, blank
      // keeps the entry's existing date. Typed dates parse as before.
      const existingExp = editingExpId ? state.expenses.find((e) => e.id === editingExpId) : undefined;
      const expIso = resolveFormDate(expDate, existingExp ? existingExp.date : todayIso());
      if (!expName.trim() || amount < 0 || !expIso) throw new Error('bad');
      if (editingExpId) {
        setState((s) => ({ ...s, expenses: s.expenses.map((e) => e.id === editingExpId
          ? { ...e, name: expName.trim(), amount, date: expIso, category: expCategory } : e) }));
        // v33: a successful EDIT save closes the form page, back to
        // the Show Expenses list (closeExpFormPage also resets the
        // form). A failed save keeps the page open with the alert.
        closeExpFormPage();
      } else {
        const exp: Expense = { id: uid(), name: expName.trim(), amount, date: expIso, category: expCategory };
        setState((s) => ({ ...s, expenses: [...s.expenses, exp] }));
        // v33: in ADD mode the form page STAYS open — the form
        // clears so another expense can be added right away, like
        // the Income page (v19). Close discards and returns to the
        // tab.
        resetExpForm();
      }
    } catch {
      Alert.alert('Invalid expense', 'Enter a description, valid amount, and date like 08-30-2026.');
    }
  };
  const editExpense = (e: Expense) => {
    setEditingExpId(e.id); setExpName(e.name); setExpAmount(String(e.amount));
    setExpDate(formatDateLong(e.date)); setExpCategory(e.category);
  };
  // ---- Expense form page openers (v33) ----
  // ADD (the tab's "Add Expenses" card): the form starts EMPTY every
  // time (his v20 rule), at the root level. EDIT (an expense row's
  // Edit button on the Show page): editExpense prefills the form,
  // and the page opens as the copy nested inside the Show page's
  // Modal, so closing it lands back on the list. Closing the form
  // page — by Close, by Android back, or by a successful edit save
  // — ALWAYS resets the form: unsaved typing and a loaded edit are
  // discarded, never carried into the next open.
  const openExpFormPageNew = () => {
    resetExpForm();
    setExpFormOverList(false);
    setExpFormPageOpen(true);
  };
  const openExpFormPageEdit = (e: Expense) => {
    editExpense(e);
    setExpFormOverList(true);
    setExpFormPageOpen(true);
  };
  const closeExpFormPage = () => {
    setExpFormPageOpen(false);
    setExpFormOverList(false);
    resetExpForm();
  };
  // ---- Expenses tab flip cards (v33) ----
  // The same flip-then-open pattern as the Bills cards (v28):
  // tapping a card flips it over; once the flip has played, its
  // page opens — the form page for "Add Expenses" (blank, via
  // openExpFormPageNew), the list page for "Show Expenses". A tap
  // while the card is already flipped is ignored.
  const flipOpenExpFormPage = () => {
    if (expAddCardFlipped) return;
    setExpAddCardFlipped(true);
    expFlipTimers.current.add = setTimeout(() => openExpFormPageNew(), 430);
  };
  const flipOpenExpListPage = () => {
    if (expShowCardFlipped) return;
    setExpShowCardFlipped(true);
    expFlipTimers.current.show = setTimeout(() => setExpListPageOpen(true), 430);
  };
  // A card returns to its front face when its page closes — by
  // Close, by Android back, or (for the form page in edit mode) by
  // a successful save — so no card is left stuck flipped. (In ADD
  // mode a save keeps the page open, so the Add card simply stays
  // flipped behind it until the page closes.)
  useEffect(() => { if (!expFormPageOpen) setExpAddCardFlipped(false); }, [expFormPageOpen]);
  useEffect(() => { if (!expListPageOpen) setExpShowCardFlipped(false); }, [expListPageOpen]);
  // Leaving the Expenses tab cancels any pending flip-open and
  // resets both cards to their fronts.
  useEffect(() => {
    if (tab === 'expenses') return;
    if (expFlipTimers.current.add) clearTimeout(expFlipTimers.current.add);
    if (expFlipTimers.current.show) clearTimeout(expFlipTimers.current.show);
    setExpAddCardFlipped(false);
    setExpShowCardFlipped(false);
  }, [tab]);

  // ---- Income ----
  const resetIncForm = () => {
    // v18: the date clears back to empty too, like the other fields.
    setIncName(''); setIncAmount(''); setIncDate(''); setEditingIncId(null); setIncCategory('Other Income');
  };
  // v20: the Income page ALWAYS opens on a clean Add form (empty
  // fields, default type, no entry loaded) — even if a previous edit
  // was left loaded when the page was closed. Closing the page resets
  // the form too, so a stale edit can never survive into the next
  // open. Entry ⋯ → "Edit" is the only path that prefills the form,
  // and saveIncome's resetIncForm returns it to empty Add mode after
  // a successful add or edit, as before.
  const openIncomePage = () => { resetIncForm(); setIncomePageOpen(true); };
  const closeIncomePage = () => { resetIncForm(); setIncomePageOpen(false); };

  // ---- Pay & Income tab flip cards (v31) ----
  // The same flip-then-open pattern as the Bills cards (v28):
  // tapping a card flips it over; once the flip has played, its page
  // opens in NEW mode — the Paycheck page on its blank form
  // (openPaycheckPageNew), the Income page on its clean Add form
  // (openIncomePage). A tap while the card is already flipped is
  // ignored.
  const flipOpenPaycheckPage = () => {
    if (paycheckCardFlipped) return;
    setPaycheckCardFlipped(true);
    payFlipTimers.current.paycheck = setTimeout(() => openPaycheckPageNew(), 430);
  };
  const flipOpenIncomePage = () => {
    if (incomeCardFlipped) return;
    setIncomeCardFlipped(true);
    payFlipTimers.current.income = setTimeout(() => openIncomePage(), 430);
  };
  // A card returns to its front face when its page closes — by
  // Close, by Android back, or by a successful save (saveSettings /
  // clearSettings close the Paycheck page) — so no card is left
  // stuck flipped.
  useEffect(() => { if (!paycheckPageOpen) setPaycheckCardFlipped(false); }, [paycheckPageOpen]);
  useEffect(() => { if (!incomePageOpen) setIncomeCardFlipped(false); }, [incomePageOpen]);
  // Leaving the Pay & Income tab cancels any pending flip-open and
  // resets both cards to their fronts.
  useEffect(() => {
    if (tab === 'payincome') return;
    if (payFlipTimers.current.paycheck) clearTimeout(payFlipTimers.current.paycheck);
    if (payFlipTimers.current.income) clearTimeout(payFlipTimers.current.income);
    setPaycheckCardFlipped(false);
    setIncomeCardFlipped(false);
  }, [tab]);
  // v31: signing in while the sign-in page is open closes it — the
  // form's job is done (the header now shows the name + ⋯ menu, and
  // the tab drops its sign-in bar).
  useEffect(() => { if (user) setSignInPageOpen(false); }, [user]);
  const saveIncome = () => {
    try {
      const amount = parseAmount(incAmount);
      // v18: blank date field = today when adding; when editing, blank
      // keeps the entry's existing date. Typed dates parse as before.
      const existingInc = editingIncId ? (state.incomeEntries || []).find((e) => e.id === editingIncId) : undefined;
      const incIso = resolveFormDate(incDate, existingInc ? existingInc.date : todayIso());
      if (!incName.trim() || amount < 0 || !incIso) throw new Error('bad');
      if (editingIncId) {
        setState((s) => ({ ...s, incomeEntries: (s.incomeEntries || []).map((e) => e.id === editingIncId
          ? { ...e, name: incName.trim(), amount, date: incIso, category: incCategory } : e) }));
      } else {
        const entry: IncomeEntry = { id: uid(), name: incName.trim(), amount, date: incIso, category: incCategory };
        setState((s) => ({ ...s, incomeEntries: [...(s.incomeEntries || []), entry] }));
      }
      resetIncForm();
    } catch {
      Alert.alert('Invalid income', 'Enter a description, valid amount, and date like 08-30-2026.');
    }
  };
  const editIncome = (e: IncomeEntry) => {
    setEditingIncId(e.id); setIncName(e.name); setIncAmount(String(e.amount));
    setIncDate(formatDateLong(e.date)); setIncCategory(e.category);
  };

  // ---- Credit cards ----
  const resetCcTotalForm = () => {
    setCcTotalName(''); setCcTotalAmount(''); setCcTotalMonthlyPayment(''); setEditingCcTotalId(null);
  };
  const saveCcTotal = () => {
    try {
      const amount = parseAmount(ccTotalAmount);
      // Monthly payment is optional: empty means 0 (no payment set).
      // Balance and payment are independent — either can change alone.
      const monthlyPayment = ccTotalMonthlyPayment.trim() === '' ? 0 : parseAmount(ccTotalMonthlyPayment);
      if (!ccTotalName.trim() || monthlyPayment < 0) throw new Error('bad');
      if (editingCcTotalId) {
        setState((s) => ({ ...s, ccTotals: s.ccTotals.map((c) => c.id === editingCcTotalId
          ? { ...c, name: ccTotalName.trim(), amount, monthlyPayment } : c) }));
      } else {
        const c: CreditCardTotal = { id: uid(), name: ccTotalName.trim(), amount, monthlyPayment };
        setState((s) => ({ ...s, ccTotals: [...s.ccTotals, c] }));
      }
      // v34: a successful save closes the card form page, back to
      // the Credit Cards list (closeCcFormPage also resets the
      // form). A failed save keeps the page open with the alert.
      closeCcFormPage();
    } catch {
      Alert.alert('Invalid card', 'Enter a card name, a valid amount owed, and a valid monthly payment (or leave the payment empty).');
    }
  };
  const saveCcMonthly = () => {
    try {
      const amount = parseAmount(ccMonthAmount);
      if (!ccMonthDesc.trim() || amount < 0) throw new Error('bad');
      if (editingCcMonthId) {
        setState((s) => ({ ...s, ccMonthly: s.ccMonthly.map((c) => c.id === editingCcMonthId
          ? { ...c, description: ccMonthDesc.trim(), amount } : c) }));
      } else {
        const c: CreditCardMonthly = { id: uid(), description: ccMonthDesc.trim(), amount, monthKey: key };
        setState((s) => ({ ...s, ccMonthly: [...s.ccMonthly, c] }));
      }
      setCcMonthDesc(''); setCcMonthAmount(''); setEditingCcMonthId(null);
    } catch {
      Alert.alert('Invalid entry', 'Enter a description and a valid amount used.');
    }
  };
  // ---- Card form page openers (v34) ----
  // The card form page only ever opens NESTED inside the Credit
  // Cards page: ADD (its "Add a Credit Card" button) starts EMPTY
  // every time (his v20 rule); EDIT (a card row's Edit button)
  // prefills the form from the card. Closing the form page — by
  // Close, by Android back, or by a successful save — ALWAYS
  // resets the form: unsaved typing and a loaded edit are
  // discarded, never carried into the next open.
  const openCcFormPageNew = () => {
    resetCcTotalForm();
    setCcFormPageOpen(true);
  };
  const openCcFormPageEdit = (c: CreditCardTotal) => {
    setEditingCcTotalId(c.id); setCcTotalName(c.name); setCcTotalAmount(String(c.amount));
    setCcTotalMonthlyPayment(c.monthlyPayment ? String(c.monthlyPayment) : '');
    setCcFormPageOpen(true);
  };
  const closeCcFormPage = () => {
    setCcFormPageOpen(false);
    resetCcTotalForm();
  };
  // ---- Cards tab flip cards (v34) ----
  // The same flip-then-open pattern as the other tabs (v28):
  // tapping a card flips it over; once the flip has played, its
  // page opens — the Credit Cards list page, the Used this month
  // page, or the Total Credit Cards page. A tap while the card is
  // already flipped is ignored.
  const flipOpenCcListPage = () => {
    if (ccCardsCardFlipped) return;
    setCcCardsCardFlipped(true);
    ccFlipTimers.current.cards = setTimeout(() => setCcListPageOpen(true), 430);
  };
  const flipOpenCcUsedPage = () => {
    if (ccUsedCardFlipped) return;
    setCcUsedCardFlipped(true);
    ccFlipTimers.current.used = setTimeout(() => setCcUsedPageOpen(true), 430);
  };
  const flipOpenCcTotalsPage = () => {
    if (ccTotalsCardFlipped) return;
    setCcTotalsCardFlipped(true);
    ccFlipTimers.current.totals = setTimeout(() => setCcTotalsPageOpen(true), 430);
  };
  // A card returns to its front face when its page closes — by
  // Close or by Android back — so no card is left stuck flipped.
  useEffect(() => { if (!ccListPageOpen) setCcCardsCardFlipped(false); }, [ccListPageOpen]);
  useEffect(() => { if (!ccUsedPageOpen) setCcUsedCardFlipped(false); }, [ccUsedPageOpen]);
  useEffect(() => { if (!ccTotalsPageOpen) setCcTotalsCardFlipped(false); }, [ccTotalsPageOpen]);
  // Leaving the Cards tab cancels any pending flip-open and
  // resets all three cards to their fronts.
  useEffect(() => {
    if (tab === 'cards') return;
    if (ccFlipTimers.current.cards) clearTimeout(ccFlipTimers.current.cards);
    if (ccFlipTimers.current.used) clearTimeout(ccFlipTimers.current.used);
    if (ccFlipTimers.current.totals) clearTimeout(ccFlipTimers.current.totals);
    setCcCardsCardFlipped(false);
    setCcUsedCardFlipped(false);
    setCcTotalsCardFlipped(false);
  }, [tab]);

  const exportCsv = async () => {
    const csv = buildCsv(state, year, month);
    await Share.share({ title: `Budget ${key}`, message: csv });
  };

  if (!loaded) {
    return <View style={styles.loading}><Text style={styles.loadingText}>Loading Budget Tracker…</Text></View>;
  }

  const monthBills = billsForMonth(state, key)
    .filter((b) => b.name.toLowerCase().includes(billSearch.trim().toLowerCase())
      || b.category.toLowerCase().includes(billSearch.trim().toLowerCase()))
    .sort((a, b) => a.dueDay - b.dueDay || a.name.localeCompare(b.name));
  // v30: the live count line on the Bills tab's "Bill Total this
  // month" flip card — counts ONLY (never money, so the card can say
  // something while amounts stay hidden). Derived read-only from the
  // month's full bill set (the unfiltered billsForMonth, the same
  // set the list page shows) and the same per-month paid state the
  // bill rows use (isBillPaid).
  const monthAllBills = billsForMonth(state, key);
  const monthUnpaidCount = monthAllBills.filter((b) => !isBillPaid(state, b.id, key)).length;
  const billTotalCardLine = monthAllBills.length === 0
    ? 'No bills yet'
    : monthUnpaidCount === 0
      ? `${monthAllBills.length} ${monthAllBills.length === 1 ? 'bill' : 'bills'} · all paid`
      : `${monthAllBills.length} ${monthAllBills.length === 1 ? 'bill' : 'bills'} · ${monthUnpaidCount} not paid yet`;
  // v31: the live lines on the Pay & Income tab's two flip cards —
  // status and counts ONLY (never money, same rule as the Bills
  // cards). The Paycheck card mirrors the saved frequency when a
  // paycheck is set. The Income card counts the month-bar month's
  // entries from the UNFILTERED incomeForMonth set (monthIncome
  // below is search-filtered for the Income page's list).
  const paycheckCardLine = !paycheckSet
    ? 'Not set yet'
    : state.settings.payFrequency === 'weekly'
      ? 'Set · weekly'
      : state.settings.payFrequency === 'monthly'
        ? 'Set · monthly'
        : 'Set · every 2 weeks';
  const monthIncomeCount = incomeForMonth(state, key).length;
  const incomeCardLine = monthIncomeCount === 0
    ? 'No entries this month'
    : monthIncomeCount === 1
      ? '1 entry this month'
      : `${monthIncomeCount} entries this month`;
  const monthExpenses = expensesForMonth(state, key)
    .filter((e) => e.name.toLowerCase().includes(expSearch.trim().toLowerCase())
      || e.category.toLowerCase().includes(expSearch.trim().toLowerCase()))
    .sort((a, b) => a.date.localeCompare(b.date));
  // v33: the live line on the Expenses tab's "Show Expenses" flip
  // card — a count ONLY (never money, same rule as the other tabs'
  // cards), from the month's UNFILTERED expense set (monthExpenses
  // above is search-filtered for the Show page's list).
  const monthAllExpenses = expensesForMonth(state, key);
  const expensesCardLine = monthAllExpenses.length === 0
    ? 'No expenses this month'
    : monthAllExpenses.length === 1
      ? '1 expense this month'
      : `${monthAllExpenses.length} expenses this month`;
  const monthCc = ccMonthlyForMonth(state, key);
  // v34: the live lines on the Cards tab's flip cards — counts
  // ONLY (never money, same rule as the other tabs' cards). The
  // Credit Cards card counts ALL cards (unfiltered); the Used
  // card counts the month-bar month's usage entries (monthCc).
  const ccCardsCardLine = state.ccTotals.length === 0
    ? 'No cards yet'
    : state.ccTotals.length === 1
      ? '1 card'
      : `${state.ccTotals.length} cards`;
  const ccUsedCardLine = monthCc.length === 0
    ? 'No use this month'
    : monthCc.length === 1
      ? '1 use this month'
      : `${monthCc.length} uses this month`;
  const monthIncome = incomeForMonth(state, key)
    .filter((e) => e.name.toLowerCase().includes(incSearch.trim().toLowerCase())
      || e.category.toLowerCase().includes(incSearch.trim().toLowerCase()))
    .sort((a, b) => a.date.localeCompare(b.date));
  // Effective display name (v14): the user's own profileName override
  // wins; otherwise the name derived from the account (v13 helper).
  const derivedName = displayNameForUser(user);
  const displayName = state.profileName.trim() || derivedName;
  const openNameEditor = () => { setNameDraft(displayName); setEditingName(true); };
  const saveProfileName = () => {
    setState((prev) => ({ ...prev, profileName: nameDraft.trim().slice(0, 40) }));
    setEditingName(false);
  };
  // Header ⋯ menu actions (v15): each closes the menu first, then runs
  // the same action the old Pay & Income block's buttons ran.
  const menuEditName = () => { setAccountMenuOpen(false); openNameEditor(); };
  const menuSignOut = () => { setAccountMenuOpen(false); doSignOut(); };
  // Income entry actions (v46): each entry row carries visible
  // Edit / Delete buttons, like the Bills / Expenses / Cards rows —
  // the v19 entry ⋯ menu is gone (Mohamad: two sets of dots on one
  // row, the masked amount and the menu, was confusing). Edit loads
  // the entry into the form at the top of the Income page and
  // scrolls to it; Delete keeps the shared confirm dialog.
  // (The v19 Paycheck / Income ROW ⋯ menus are gone in v31: the
  // rows became flip cards. Edit paycheck is reached from the
  // "Edit saved paycheck" button on the Paycheck page itself, and
  // Delete / Clear already lived on that page's edit mode.)
  const editIncomeEntry = (e: IncomeEntry) => {
    editIncome(e); // loads the entry into the form at the top of the Income page
    incomeScrollRef.current?.scrollTo({ y: 0, animated: true });
  };
  const deleteIncomeEntry = (e: IncomeEntry) => {
    confirmDelete(`"${e.name}"`,
      () => setState((s) => ({ ...s, incomeEntries: (s.incomeEntries || []).filter((x) => x.id !== e.id) })));
  };
  // ---- Details sheets (v25) ----
  // Tapping a list row (anywhere not covered by an inner button or a
  // masked amount — those Pressables keep their own behavior) opens a
  // view-only sheet with everything about that item, amounts SHOWN.
  // The values are read from the current state and the month in the
  // month bar at tap time. Nothing here writes state.
  const openBillDetails = (b: Bill) => {
    // Due date as a real date for the selected month: the bill's due
    // day applied to the selected month/year, clamped to the month's
    // last day (the same clamp the paycheck logic uses).
    const dueDay = Math.min(b.dueDay, lastDayOfMonth(year, month));
    const rows: DetailsRow[] = [
      { label: 'Name', value: b.name },
      { label: 'Category', value: b.category },
      { label: 'Usual monthly payment', value: formatMoney(b.amount) },
      { label: "This month's payment", value: formatMoney(effectiveBillAmount(state, b, key)) },
    ];
    if (b.balanceOwed > 0) rows.push({ label: 'Balance owed', value: formatMoney(b.balanceOwed) });
    rows.push({ label: 'Due date', value: formatDateLong(`${key}-${String(dueDay).padStart(2, '0')}`) });
    rows.push({ label: 'Auto Pay', value: b.autopay ? 'Yes' : 'No' });
    rows.push({ label: 'Paid status', value: isBillPaid(state, b.id, key) ? 'Paid' : 'Not paid yet' });
    if (b.startMonth) rows.push({ label: 'Started', value: formatMonthKey(b.startMonth) });
    // v27: bills are opened from the bills list page, so the sheet is
    // the copy nested inside that page's Modal (billDetails), not the
    // main tabs' sheet.
    setBillDetails({ title: 'Bill details', rows });
  };
  const openExpenseDetails = (e: Expense) => {
    // v33: expenses are opened from the Show Expenses page, so the
    // sheet is the copy nested inside that page's Modal
    // (expDetails), not the main tabs' sheet.
    setExpDetails({
      title: 'Expense details',
      rows: [
        { label: 'Description', value: e.name },
        { label: 'Amount', value: formatMoney(e.amount) },
        { label: 'Date', value: formatDateLong(e.date) },
        { label: 'Category', value: e.category },
      ],
    });
  };
  const openCardDetails = (c: CreditCardTotal) => {
    // v34: cards are opened from the Credit Cards page, so the
    // sheet is the copy nested inside that page's Modal
    // (ccDetails), not a root-level sheet.
    setCcDetails({
      title: 'Card details',
      rows: [
        { label: 'Card name', value: c.name },
        { label: 'Balance owed', value: formatMoney(c.amount) },
        { label: 'Monthly payment', value: formatMoney(c.monthlyPayment || 0) },
      ],
    });
  };
  const openCcUsageDetails = (c: CreditCardMonthly) => {
    // v34: usage rows are opened from the Used this month page,
    // so the sheet is the copy nested inside that page's Modal
    // (ccUsageDetails).
    setCcUsageDetails({
      title: 'Card usage details',
      rows: [
        { label: 'Description', value: c.description },
        { label: 'Amount', value: formatMoney(c.amount) },
        { label: 'Month', value: formatMonthKey(c.monthKey) },
      ],
    });
  };
  const openIncomeDetails = (e: IncomeEntry) => setIncomeDetails({
    title: 'Income details',
    rows: [
      { label: 'Description', value: e.name },
      { label: 'Amount', value: formatMoney(e.amount) },
      { label: 'Date', value: formatDateLong(e.date) },
      { label: 'Type', value: e.category },
    ],
  });

  // ---- Dashboard card breakdowns (v26) ----
  // The Dashboard side of "see the details": flip a card, tap
  // "See details ›" on its back, and this payload lists the payments
  // inside that card's total, with their dates. Built fresh on every
  // render from the current state and the month in the month bar —
  // read-only, nothing here writes state. A card whose list is empty
  // gets NO payload (undefined), so its back shows no dead affordance.
  // Bill due dates are real dates for the selected month (due day
  // clamped to the month's last day — the v25 helper logic).
  const dashBills = billsForMonth(state, key);
  const dashExpenses = expensesForMonth(state, key);
  const dashIncome = incomeForMonth(state, key);
  const dashCcUsage = ccMonthlyForMonth(state, key);
  const billDueDate = (b: Bill) => {
    const d = Math.min(b.dueDay, lastDayOfMonth(year, month));
    return formatDateLong(`${key}-${String(d).padStart(2, '0')}`);
  };
  const byDueDay = (a: Bill, b: Bill) => a.dueDay - b.dueDay || a.name.localeCompare(b.name);
  const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const billBreakdownLines = (list: Bill[]): BreakdownLine[] =>
    [...list].sort(byDueDay).map((b) => ({
      name: b.name,
      amount: formatMoney(effectiveBillAmount(state, b, key)),
      date: billDueDate(b),
    }));
  const expenseBreakdownLines = (list: Expense[]): BreakdownLine[] =>
    [...list].sort(byDate).map((e) => ({
      name: e.name, amount: formatMoney(e.amount), date: formatDateLong(e.date), sub: e.category,
    }));
  const incomeBreakdownLines = (list: IncomeEntry[]): BreakdownLine[] =>
    [...list].sort(byDate).map((e) => ({
      name: e.name, amount: formatMoney(e.amount), date: formatDateLong(e.date), sub: e.category,
    }));
  const usageBreakdownLines = (list: CreditCardMonthly[]): BreakdownLine[] =>
    list.map((c) => ({ name: c.description, amount: formatMoney(c.amount), sub: formatMonthKey(c.monthKey) }));

  // Total bill/credit: every bill at this month's amount, then every
  // card's monthly payment.
  const totalBillCreditDetails: CardDetails | undefined =
    dashBills.length > 0 || state.ccTotals.length > 0 ? {
      title: 'Total bill/credit',
      total: formatMoney(summary.monthlyPaymentsTotal),
      sections: [{
        lines: [
          ...billBreakdownLines(dashBills),
          ...[...state.ccTotals].sort(byName).map((c) => ({
            name: c.name, amount: formatMoney(c.monthlyPayment || 0), sub: 'Card payment',
          })),
        ],
      }],
    } : undefined;
  // Total Extra spending: every expense this month.
  const totalExtraSpendingDetails: CardDetails | undefined =
    dashExpenses.length > 0 ? {
      title: 'Total Extra spending',
      total: formatMoney(summary.extrasTotal),
      sections: [{ lines: expenseBreakdownLines(dashExpenses) }],
    } : undefined;
  // Paycheck (each): not a list — the one paycheck's setup, as rows.
  // (paycheckSet is the existing flag from above — amount AND payday saved.)
  const freqLabel = ({ weekly: 'Weekly', biweekly: 'Every 2 weeks', monthly: 'Monthly' } as Record<PayFrequency, string>)[
    state.settings.payFrequency || 'biweekly'];
  const paycheckEachDetails: CardDetails | undefined = paycheckSet ? {
    title: 'Paycheck (each)',
    total: formatMoney(summary.paycheckEach),
    sections: [{
      lines: [
        { name: 'Amount per paycheck', amount: formatMoney(summary.paycheckEach) },
        { name: 'How often', amount: freqLabel },
        { name: 'Known payday', amount: formatDateLong(state.settings.firstPaydate) },
      ],
    }],
  } : undefined;
  // One line per payday — shared by "Total paycheck" and
  // "Paychecks this month" (the count card's details add the amounts
  // its back's date list doesn't show).
  const paydayLines: BreakdownLine[] = summary.payDates.map((d) => ({
    name: 'Payday', amount: formatMoney(summary.paycheckEach), date: formatDateLong(d),
  }));
  const totalPaycheckDetails: CardDetails | undefined =
    summary.payDates.length > 0 ? {
      title: 'Total paycheck',
      total: formatMoney(summary.paycheckIncome),
      sections: [{ lines: paydayLines }],
    } : undefined;
  const paychecksMonthDetails: CardDetails | undefined =
    summary.payDates.length > 0 ? {
      title: 'Paychecks this month',
      total: String(summary.paycheckCount),
      sections: [{ lines: paydayLines }],
    } : undefined;
  // Other income: every extra income entry this month.
  const otherIncomeDetails: CardDetails | undefined =
    dashIncome.length > 0 ? {
      title: 'Other income',
      total: formatMoney(summary.extraIncome),
      sections: [{ lines: incomeBreakdownLines(dashIncome) }],
    } : undefined;
  const unpaidBills = dashBills.filter((b) => !isBillPaid(state, b.id, key));
  const unpaidBillsDetails: CardDetails | undefined =
    unpaidBills.length > 0 ? {
      title: 'Unpaid bills',
      total: formatMoney(summary.unpaidBillsTotal),
      sections: [{ lines: billBreakdownLines(unpaidBills) }],
    } : undefined;
  const autopayBills = dashBills.filter((b) => b.autopay);
  const autoPayDetails: CardDetails | undefined =
    autopayBills.length > 0 ? {
      title: 'Auto Pay',
      total: formatMoney(summary.autopayTotal),
      sections: [{ lines: billBreakdownLines(autopayBills) }],
    } : undefined;
  const ccUsedDetails: CardDetails | undefined =
    dashCcUsage.length > 0 ? {
      title: 'Credit card used this month',
      total: formatMoney(summary.ccUsedTotal),
      sections: [{ lines: usageBreakdownLines(dashCcUsage) }],
    } : undefined;
  // v37: the spending-by-category Dashboard cards (and this builder,
  // which only served them) are removed — he circled the whole section
  // on a screenshot and confirmed "the whole section". Category totals
  // are still computed in getMonthSummary and still shown on the Show
  // Expenses page (and the CSV still lists every expense by category).
  // Total spending: the three groups, each under its own subheading;
  // empty groups are omitted.
  const totalSpendingSections: BreakdownSection[] = [];
  if (dashBills.length > 0) totalSpendingSections.push({ heading: 'Bills', lines: billBreakdownLines(dashBills) });
  if (dashExpenses.length > 0) totalSpendingSections.push({ heading: 'Extra spending', lines: expenseBreakdownLines(dashExpenses) });
  if (dashCcUsage.length > 0) totalSpendingSections.push({ heading: 'Credit card used', lines: usageBreakdownLines(dashCcUsage) });
  const totalSpendingDetails: CardDetails | undefined =
    totalSpendingSections.length > 0 ? {
      title: 'Total spending',
      total: formatMoney(summary.totalSpending),
      sections: totalSpendingSections,
    } : undefined;
  // Total debt: card balances first, then loan balances. Balances are
  // not monthly — loan balances come from ALL bills (the same set
  // loanBalancesTotal sums), not just this month's.
  const debtLines: BreakdownLine[] = [
    ...[...state.ccTotals].sort(byName).map((c) => ({
      name: c.name, amount: formatMoney(c.amount), sub: 'Credit card',
    })),
    ...state.bills.filter((b) => (b.balanceOwed || 0) > 0).map((b) => ({
      name: b.name, amount: formatMoney(b.balanceOwed), sub: 'Loan balance',
    })),
  ];
  const totalDebtDetails: CardDetails | undefined =
    debtLines.length > 0 ? {
      title: 'Total debt',
      total: formatMoney(summary.totalDebt),
      sections: [{ lines: debtLines }],
    } : undefined;
  // Total income: the paychecks as one line, then every entry.
  const totalIncomeLines: BreakdownLine[] = [];
  if (summary.paycheckIncome > 0) {
    totalIncomeLines.push({
      name: 'Paychecks', amount: formatMoney(summary.paycheckIncome), sub: `${summary.paycheckCount} paydays`,
    });
  }
  totalIncomeLines.push(...incomeBreakdownLines(dashIncome));
  const totalIncomeDetails: CardDetails | undefined =
    totalIncomeLines.length > 0 ? {
      title: 'Total income',
      total: formatMoney(summary.income),
      sections: [{ lines: totalIncomeLines }],
    } : undefined;

  // v27: the bill form page — ONE page, rendered twice in the tree
  // (see the Modals below): as the root-level Modal for ADD mode
  // (opened from the Bills tab's "Add new Bill" card) and as the copy
  // nested inside the bills list page's Modal for EDIT mode (opened
  // from a bill row's Edit button). Only one instance is ever visible
  // — billFormOverList picks which — so the two never stack. The
  // header reads "Add new Bill" / "Edit Bill"; the form inside is the
  // same "Add a Recurring Monthly Bill" form the tab used to hold,
  // with every current field and rule: the "This month's payment
  // (only if different)" field exists in ADD mode only, and in edit
  // mode the page's Close (or "Cancel editing") discards.
  const billFormPage = (visible: boolean) => (
    <Modal visible={visible} animationType="slide" onRequestClose={closeBillFormPage}>
      <View style={styles.pageRoot}>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{editingBillId ? 'Edit Bill' : 'Add new Bill'}</Text>
          <Pressable onPress={closeBillFormPage} style={styles.pageCloseBtn} hitSlop={8}>
            <Text style={styles.pageCloseText}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
          <Card title={editingBillId ? undefined : 'Add a Recurring Monthly Bill'}>
            <Field label="Bill name" value={billName} onChangeText={setBillName} placeholder="e.g. Mortgage" />
            <Field label="Usual monthly payment" value={billAmount} onChangeText={setBillAmount} placeholder="0.00" keyboardType="decimal-pad" />
            <Text style={styles.note}>What this bill normally costs each month. You set this once.</Text>
            <Field label="Balance owed (optional)" value={billBalanceOwed} onChangeText={setBillBalanceOwed} placeholder="0.00" keyboardType="decimal-pad" />
            <Text style={styles.note}>For a mortgage or loan, put what you still owe here — it counts in Total debt, never in monthly payments.</Text>
            {!editingBillId ? (
              <>
                <Field label="This month's payment (only if different)" value={billPaymentThisMonth} onChangeText={setBillPaymentThisMonth} placeholder="Leave empty if usual" keyboardType="decimal-pad" />
                <Text style={styles.note}>Leave empty if this month is the usual amount. If this month costs more or less, put that amount here — it becomes the payment from this month on, until you change it again.</Text>
              </>
            ) : null}
            <Field label="Due day (1-31)" value={billDay} onChangeText={setBillDay} placeholder="1" keyboardType="number-pad" />
            <Text style={styles.fieldLabel}>Category</Text>
            <CategoryChips values={BILL_CATEGORIES} value={billCategory} onChange={setBillCategory} />
            <View style={styles.switchRow}>
              <Text style={styles.bodyText}>Auto Pay</Text>
              <Switch value={billAutopay} onValueChange={setBillAutopay} trackColor={{ true: ACCENT }} />
            </View>
            <PrimaryButton title={editingBillId ? 'Save Changes' : 'Add Bill'} onPress={saveBill} />
            {editingBillId ? <SmallButton title="Cancel editing" onPress={closeBillFormPage} /> : null}
          </Card>
        </ScrollView>
      </View>
    </Modal>
  );

  // v33: the expense form page — ONE page, rendered twice in the
  // tree (see the Modals below), exactly like billFormPage: as the
  // root-level Modal for ADD mode (opened from the Expenses tab's
  // "Add Expenses" card) and as the copy nested inside the Show
  // Expenses page's Modal for EDIT mode (opened from an expense
  // row's Edit button). Only one instance is ever visible —
  // expFormOverList picks which. The header reads "Add Expenses" /
  // "Edit Expense"; the form inside is the same "Add Household /
  // Extra Spending" form the tab used to hold, with every current
  // field and rule (the v18 empty-date rule included). ADD mode:
  // the page STAYS open after a successful add, form cleared for
  // the next one. EDIT mode: Save Changes closes back to the list;
  // Close / "Cancel editing" discards.
  const expFormPage = (visible: boolean) => (
    <Modal visible={visible} animationType="slide" onRequestClose={closeExpFormPage}>
      <View style={styles.pageRoot}>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{editingExpId ? 'Edit Expense' : 'Add Expenses'}</Text>
          <Pressable onPress={closeExpFormPage} style={styles.pageCloseBtn} hitSlop={8}>
            <Text style={styles.pageCloseText}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
          <Card title={editingExpId ? undefined : 'Add Household / Extra Spending'}>
            <Field label="Description" value={expName} onChangeText={setExpName} placeholder="e.g. Groceries" />
            <Field label="Amount" value={expAmount} onChangeText={setExpAmount} placeholder="0.00" keyboardType="decimal-pad" />
            <Field label="Date (MM-DD-YYYY)" value={expDate} onChangeText={setExpDate} placeholder="MM-DD-YYYY" />
            <Text style={styles.fieldLabel}>Category</Text>
            <CategoryChips values={EXPENSE_CATEGORIES} value={expCategory} onChange={setExpCategory} />
            <PrimaryButton title={editingExpId ? 'Save Changes' : 'Add Expense'} onPress={saveExpense} />
            {editingExpId ? <SmallButton title="Cancel editing" onPress={closeExpFormPage} /> : null}
          </Card>
        </ScrollView>
      </View>
    </Modal>
  );

  // v34: the card form page — rendered ONCE, nested inside the
  // Credit Cards page below (it only ever opens from that page:
  // its "Add a Credit Card" button in ADD mode, or a card row's
  // Edit button in EDIT mode). The header reads "Add a Credit
  // Card" / "Edit Card"; the form inside is the same form the
  // Cards tab used to hold, with every current field and rule
  // (Card / Description, Balance owed, Monthly payment — balance
  // and payment stay two separate numbers). A successful save
  // closes the page back to the list (saveCcTotal →
  // closeCcFormPage); Close / "Cancel editing" discards.
  const ccFormPage = (visible: boolean) => (
    <Modal visible={visible} animationType="slide" onRequestClose={closeCcFormPage}>
      <View style={styles.pageRoot}>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{editingCcTotalId ? 'Edit Card' : 'Add a Credit Card'}</Text>
          <Pressable onPress={closeCcFormPage} style={styles.pageCloseBtn} hitSlop={8}>
            <Text style={styles.pageCloseText}>Close</Text>
          </Pressable>
        </View>
        <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
          <Card>
            <Field label="Card / Description" value={ccTotalName} onChangeText={setCcTotalName} placeholder="e.g. Citi" />
            <Field label="Balance owed" value={ccTotalAmount} onChangeText={setCcTotalAmount} placeholder="0.00" keyboardType="decimal-pad" />
            <Field label="Monthly payment" value={ccTotalMonthlyPayment} onChangeText={setCcTotalMonthlyPayment} placeholder="0.00" keyboardType="decimal-pad" />
            <Text style={styles.note}>Balance owed is your total debt on this card. Monthly payment is what you pay toward it each month — only the payment counts in the monthly totals, never the whole balance.</Text>
            <PrimaryButton title={editingCcTotalId ? 'Save Changes' : 'Add'} onPress={saveCcTotal} />
            {editingCcTotalId ? <SmallButton title="Cancel editing" onPress={closeCcFormPage} /> : null}
          </Card>
        </ScrollView>
      </View>
    </Modal>
  );

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        {/* v38 header: no back arrow (removed at his word, with its
            view-history stack). The title is CENTERED, and under it
            a three-slot row — LEFT: Hide all (only when a number is
            revealed, same condition as before), CENTER: the
            signed-in name (empty when signed out), RIGHT: the ⋯
            account menu when signed in. The side slots are equal
            flex width, so the name stays truly centered whatever
            the buttons do.
            v43: the row now ALWAYS renders, and when signed out the
            right slot carries a white "Sign in" pill instead of the
            ⋯ — after signing out there was no visible way back in
            except the Pay & Income tab's slim bar (his report:
            "when I signed out I can not see where I have to sign in
            again"). The header sits above every tab, so the button
            shows on all five; it opens the same root-level Sign-in
            page the tab's bar opens, and the v31 effect closes that
            page by itself once sign-in succeeds. */}
        <Text style={styles.headerTitle}>Budget Tracker</Text>
        <View style={styles.headerAccountRow}>
          <View style={styles.headerSlotLeft}>
            {revealedIds.size > 0 ? (
              <Pressable onPress={hideAll} style={styles.hideAllBtn} hitSlop={8}>
                <Text style={styles.hideAllBtnText}>Hide all</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.headerAccount} numberOfLines={1}>{user ? (displayName || 'Your account') : ''}</Text>
          <View style={styles.headerSlotRight}>
            {user ? (
              <Pressable onPress={() => setAccountMenuOpen(true)} style={styles.headerMenuBtn}
                hitSlop={6} accessibilityLabel="Account menu">
                <Text style={styles.headerMenuBtnText}>⋯</Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => setSignInPageOpen(true)} style={styles.headerSignInBtn}
                hitSlop={6} accessibilityLabel="Sign in">
                <Text style={styles.headerSignInBtnText}>Sign in</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>

      {user && syncStatus === 'failed' ? (
        <View style={styles.headerWarning}>
          <Text style={styles.syncWarning}>Backup problem — your latest changes are only on this device.</Text>
        </View>
      ) : null}
      {user && syncStatus === 'setup' ? (
        <View style={styles.headerWarning}>
          <Text style={styles.syncWarning}>Backup needs a one-time setup — your budget is only on this device for now.</Text>
        </View>
      ) : null}

      {/* Month bar (v21): no Prev/Next buttons — tapping the month name
          opens the month/year picker, which is the one way to move. */}
      <View style={styles.monthBar}>
        <Pressable onPress={openPicker} style={styles.monthLabelBtn} hitSlop={8} accessibilityLabel="Pick month and year">
          <Text style={styles.monthLabel}>{MONTH_NAMES[month - 1]} {year}</Text>
          <Text style={styles.monthPickHint}>Pick ▾</Text>
        </Pressable>
      </View>

      <Modal visible={pickerOpen} transparent animationType="fade" onRequestClose={() => setPickerOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Pick month &amp; year</Text>

            <View style={styles.yearRow}>
              <Pressable onPress={() => setDraftYear((y) => y - 1)} style={styles.yearStepBtn} hitSlop={6}>
                <Text style={styles.yearStepText}>−</Text>
              </Pressable>
              <Text style={styles.yearValue}>{draftYear}</Text>
              <Pressable onPress={() => setDraftYear((y) => y + 1)} style={styles.yearStepBtn} hitSlop={6}>
                <Text style={styles.yearStepText}>+</Text>
              </Pressable>
            </View>

            <View style={styles.yearChipsRow}>
              {[-2, -1, 0, 1, 2].map((off) => {
                const y = now.getFullYear() + off;
                return (
                  <Pressable key={y} onPress={() => setDraftYear(y)}
                    style={[styles.chip, draftYear === y && styles.chipActive]}>
                    <Text style={[styles.chipText, draftYear === y && styles.chipTextActive]}>{y}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.monthGrid}>
              {MONTH_NAMES.map((name, i) => {
                const m = i + 1;
                const selected = draftMonth === m && draftYear === year && month === m;
                const isDraft = draftMonth === m;
                return (
                  <Pressable key={name} onPress={() => applyPickedMonth(m)}
                    style={[styles.monthCell, isDraft && styles.monthCellActive]}>
                    <Text style={[styles.monthCellText, isDraft && styles.monthCellTextActive]}>
                      {name.slice(0, 3)}
                    </Text>
                    {selected ? <Text style={styles.monthCellSub}>current</Text> : null}
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.note}>Tap a month to go to {draftYear} right away — handy for jumping back a year or more.</Text>

            <View style={styles.modalBtnRow}>
              <Pressable onPress={jumpToToday} style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>Today</Text>
              </Pressable>
              <Pressable onPress={() => setPickerOpen(false)} style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={accountMenuOpen} transparent animationType="fade" onRequestClose={() => setAccountMenuOpen(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setAccountMenuOpen(false)}>
          <Pressable style={styles.menuSheet} onPress={() => {}}>
            <Text style={styles.modalTitle} numberOfLines={1}>{displayName || 'Your account'}</Text>
            <Pressable onPress={menuEditName} style={styles.menuRow} hitSlop={4}>
              <Text style={styles.menuRowText}>Edit name</Text>
            </Pressable>
            <Pressable onPress={menuSignOut} style={styles.menuRow} hitSlop={4}>
              <Text style={[styles.menuRowText, styles.danger]}>{authBusy ? 'Signing out…' : 'Sign out'}</Text>
            </Pressable>
            <Pressable onPress={() => setAccountMenuOpen(false)} style={styles.menuRow} hitSlop={4}>
              <Text style={[styles.menuRowText, styles.menuCancelText]}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={editingName} transparent animationType="fade" onRequestClose={() => setEditingName(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Edit name</Text>
            <TextInput
              value={nameDraft}
              onChangeText={setNameDraft}
              placeholder="Your name"
              placeholderTextColor="#94a3b8"
              autoFocus
              maxLength={40}
              style={styles.nameModalInput}
            />
            <Text style={styles.note}>This name shows at the top of the app. Leave it empty to use the name from your account.</Text>
            <View style={styles.modalBtnRow}>
              <Pressable onPress={() => setEditingName(false)} style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={saveProfileName} style={styles.modalBtn}>
                <Text style={styles.modalBtnText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Paycheck page — the Regular Paycheck Setup form on its own
          full-screen sheet. UI state only: not persisted. v20 two open modes: NEW (card
          tap) shows a BLANK form — plus,
          when a paycheck is already saved, one short line warning
          that saving replaces it, an "Edit saved paycheck" button
          under that line (v31 — it replaced the old row's ⋯ →
          "Edit paycheck"), and NO Delete / Clear button; EDIT shows
          the form prefilled from the saved settings, with Delete /
          Clear. Save closes it (card shows "Set · …"); Delete /
          Clear closes it too (card shows "Not set yet"); Close
          discards unsaved typing. v32: the page header follows the
          Bills pattern (card name = page name) — "Add Paycheck" in
          NEW mode, "Edit Paycheck" in EDIT mode. */}
      <Modal visible={paycheckPageOpen} animationType="slide" onRequestClose={closePaycheckPage}>
        <View style={styles.pageRoot}>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{paycheckPageMode === 'edit' ? 'Edit Paycheck' : 'Add Paycheck'}</Text>
            <Pressable onPress={closePaycheckPage} style={styles.pageCloseBtn} hitSlop={8}>
              <Text style={styles.pageCloseText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <Card title="Regular Paycheck Setup">
              {paycheckPageMode === 'new' && paycheckSet ? (
                <>
                  <Text style={styles.note}>You have a paycheck set. Saving this form will replace it — or tap Edit saved paycheck below to change the one you have.</Text>
                  <PrimaryButton title="Edit saved paycheck" onPress={openPaycheckPageEdit} />
                </>
              ) : null}
              <Text style={styles.bodyText}>Paid on a different schedule, or paid per job / tips / commission? Add each payment on the Income page instead (the Add income card on this tab).</Text>
              <Field label="Paycheck amount ($)" value={paycheckText} onChangeText={setPaycheckText}
                placeholder="e.g. 3,616.69" keyboardType="decimal-pad" />
              <Field label="A known payday (MM-DD-YYYY)" value={paydateText} onChangeText={setPaydateText}
                placeholder="MM-DD-YYYY" />
              <Text style={styles.fieldLabel}>How often are you paid?</Text>
              <View style={styles.freqRow}>
                {([['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly']] as [PayFrequency, string][]).map(([f, label]) => (
                  <Pressable key={f} onPress={() => setPayFrequency(f)}
                    style={[styles.chip, payFrequency === f && styles.chipActive]}>
                    <Text style={[styles.chipText, payFrequency === f && styles.chipTextActive]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <PrimaryButton title="Save Paycheck" onPress={saveSettings} />
              {paycheckPageMode === 'edit' && paycheckSet ? <SmallButton title="Delete / Clear Paycheck" onPress={clearSettings} /> : null}
            </Card>
          </ScrollView>
        </View>
      </Modal>

      {/* Income page — everything income-related that used to sit
          open on the Pay & Income tab, in the same order: the Add/Edit
          Income form (v18 empty-date rule unchanged), Search income,
          the two totals rows, the by-type card, and the entry list.
          Adding an entry keeps the page open with the form cleared, so
          another can be added right away. Each entry has a ⋯ menu
          (Edit / Delete) instead of the old visible Edit/Delete
          buttons; since v25, tapping the entry row itself opens the
          entry's Details sheet (description, amount, date, type —
          amounts shown). v20: the
          page always opens AND closes on a clean Add form (see
          openIncomePage / closeIncomePage) — a stale edit left loaded
          when the page was closed never survives into the next open;
          entry ⋯ → "Edit" is the only prefill path. v32: the page
          header reads "Add income", matching the tab card's name
          (the Bills pattern: card name = page name). */}
      <Modal visible={incomePageOpen} animationType="slide" onRequestClose={closeIncomePage}>
        <View style={styles.pageRoot}>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>Add income</Text>
            <Pressable onPress={closeIncomePage} style={styles.pageCloseBtn} hitSlop={8}>
              <Text style={styles.pageCloseText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView ref={incomeScrollRef} style={styles.body} contentContainerStyle={styles.bodyContent}>
            <Card title={editingIncId ? 'Edit Income' : 'Add Income'}>
              <Text style={styles.bodyText}>
                Whatever way you get paid — salary, tips, commission, rewards, cash jobs — add it here, one payment at a time. It all counts toward this month's income.
              </Text>
              <Field label="Description / source" value={incName} onChangeText={setIncName} placeholder="e.g. Tips from restaurant" />
              <Field label="Amount" value={incAmount} onChangeText={setIncAmount} placeholder="0.00" keyboardType="decimal-pad" />
              <Field label="Date (MM-DD-YYYY)" value={incDate} onChangeText={setIncDate} placeholder="MM-DD-YYYY" />
              <Text style={styles.fieldLabel}>Type</Text>
              <CategoryChips values={INCOME_CATEGORIES} value={incCategory} onChange={setIncCategory} />
              {!(INCOME_CATEGORIES as readonly string[]).includes(incCategory) ? (
                <Text style={styles.note}>Current type: {incCategory} (from an earlier version — kept as-is unless you pick a new type)</Text>
              ) : null}
              <PrimaryButton title={editingIncId ? 'Save Changes' : 'Add Income'} onPress={saveIncome} />
              {editingIncId ? <SmallButton title="Cancel editing" onPress={resetIncForm} /> : null}
            </Card>

            <Field label="Search income" value={incSearch} onChangeText={setIncSearch} placeholder="Search description or type" />
            <Row label={`Income entries this month (${MONTH_NAMES[month - 1]})`} value={formatMoney(summary.extraIncome)} bold moneyId="inc-total" revealed={isRevealed('inc-total')} onToggleReveal={toggleReveal} />
            <Row label="Total income this month (paycheck + entries)" value={formatMoney(summary.income)} moneyId="inc-grand-total" revealed={isRevealed('inc-grand-total')} onToggleReveal={toggleReveal} />
            {summary.incomeByType.length > 0 ? (
              <Card title="Income by type this month">
                {summary.incomeByType.map((g) => (
                  <Row key={g.category} label={g.category} value={formatMoney(g.total)} moneyId={`inc-type-${g.category}`} revealed={isRevealed(`inc-type-${g.category}`)} onToggleReveal={toggleReveal} />
                ))}
              </Card>
            ) : null}
            {monthIncome.length === 0 ? <Text style={styles.empty}>No income entries for this month. Add a payment above — tips, commission, a reward, a cash job, anything.</Text> : monthIncome.map((e) => (
              <Pressable key={e.id} onPress={() => openIncomeDetails(e)} style={styles.listItem}>
                <View style={styles.listMain}>
                  <Text style={styles.listTitle}>{e.name}</Text>
                  <Text style={styles.listSub}>{e.category} · {formatDateLong(e.date)}</Text>
                </View>
                <MaskedAmount value={formatMoney(e.amount)} revealed={isRevealed(`inc-${e.id}`)} onToggle={() => toggleReveal(`inc-${e.id}`)} style={styles.listAmount} />
                <View style={styles.listActions}>
                  <SmallButton title="Edit" onPress={() => editIncomeEntry(e)} />
                  <SmallButton title="Delete" danger onPress={() => deleteIncomeEntry(e)} />
                </View>
              </Pressable>
            ))}
          </ScrollView>
          {/* v25: the income entries' Details sheet lives INSIDE this
              page's Modal, so it opens over the Income page. */}
          <DetailsSheet data={incomeDetails} onClose={() => setIncomeDetails(null)} />
        </View>
      </Modal>

      {/* v31: Sign-in page — the sign-in / create-account form that
          used to sit open at the top of the Pay & Income tab, on its
          own full-screen sheet, opened from the slim "Sign in to
          back up your budget ›" bar the tab shows while signed out.
          v43: the header's white "Sign in" pill (visible on every
          tab while signed out) opens this same page — this Modal is
          rendered at root level, so it opens over any tab. The
          form, its toggle, and all its handlers are unchanged;
          the About card's content sits below the form inside this
          page. A successful sign-in closes the page by itself (the
          effect by the flip-card handlers above). */}
      <Modal visible={signInPageOpen} animationType="slide" onRequestClose={() => setSignInPageOpen(false)}>
        <View style={styles.pageRoot}>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>Sign in</Text>
            <Pressable onPress={() => setSignInPageOpen(false)} style={styles.pageCloseBtn} hitSlop={8}>
              <Text style={styles.pageCloseText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {!user && (
              <View style={styles.card}>
                  <View style={styles.authToggle}>
                    <Pressable onPress={() => setAuthMode('signin')}
                      style={[styles.authToggleBtn, authMode === 'signin' && styles.authToggleBtnActive]}>
                      <Text style={[styles.authToggleText, authMode === 'signin' && styles.authToggleTextActive]}>Sign in</Text>
                    </Pressable>
                    <Pressable onPress={() => setAuthMode('create')}
                      style={[styles.authToggleBtn, authMode === 'create' && styles.authToggleBtnActive]}>
                      <Text style={[styles.authToggleText, authMode === 'create' && styles.authToggleTextActive]}>Create account</Text>
                    </Pressable>
                  </View>
                  {authStatus ? (
                    <Text style={authIsError ? styles.authError : styles.authOk}>{authStatus}</Text>
                  ) : null}
                  {authMode === 'signin' ? (
                    <>
                      <Field label="Email" value={loginEmail} onChangeText={setLoginEmail}
                        placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" />
                      <Field label="Password" value={loginPassword} onChangeText={setLoginPassword}
                        placeholder="Password" secureTextEntry />
                      <PrimaryButton title={authBusy ? 'Signing in…' : 'Sign in'} onPress={doSignIn} />
                      <Pressable onPress={doForgotPassword} hitSlop={8} style={styles.smallBtn}>
                        <Text style={styles.linkText}>Forgot password?</Text>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Field label="Display name" value={createName} onChangeText={setCreateName}
                        placeholder="Your name" />
                      <Field label="Email" value={createEmail} onChangeText={setCreateEmail}
                        placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" />
                      <Field label="Password" value={createPassword} onChangeText={setCreatePassword}
                        placeholder="Password" secureTextEntry />
                      <PrimaryButton title={authBusy ? 'Creating…' : 'Create account'} onPress={doCreateAccount} />
                      <Text style={styles.note}>
                        If email confirmation is on, we will email you a link — tap it, then come back
                        and sign in.
                      </Text>
                      <SmallButton title="Resend confirmation email" onPress={doResendConfirmation} />
                    </>
                  )}
              </View>
            )}
            <Card title="About">
              <Text style={styles.bodyText}>
                Budget Tracker saves everything on this device (AsyncStorage). Signing in above is
                optional: it adds a cloud backup of your budget to your account (the same account as
                Harmony), so it follows you across devices. Use Export CSV on the Dashboard to share
                a month's report.
              </Text>
            </Card>
          </ScrollView>
        </View>
      </Modal>

      {/* v25: every list lives on its own page now, and each page
          carries its own nested DetailsSheet copy for its rows
          (Income page, bills list page since v27, Show Expenses
          page since v33, Credit Cards and Used this month pages
          since v34) — there is no root-level sheet anymore. */}

      {/* v26: breakdown sheet for the Dashboard flip cards — opened
          from a flipped card's "See details ›" affordance. */}
      <BreakdownSheet data={cardDetails} onClose={() => setCardDetails(null)} />

      {/* v27: the bill form page, root-level copy — ADD mode, opened
          from the Bills tab's "Add new Bill" card. (The EDIT-mode
          copy is nested inside the list page below.) */}
      {billFormPage(billFormPageOpen && !billFormOverList)}

      {/* v27: the "Bill Total this month" page (renamed in v28, his
          sketch's exact words) — what used to sit
          under the form on the Bills tab: the month's bills total at
          the top (masked tap-to-reveal, as the tab's total line
          behaved), Search bills, and the list of this month's bills.
          The month bar still drives it: the total and the list are
          for the selected month. Every bill row keeps its exact
          behavior — masked amounts, Balance owed line, Mark Paid /
          Mark Unpaid per month, the "This month's payment" Change
          editor, Edit, Delete with confirm, and row tap → Details —
          except Edit now opens the form page (the copy nested at the
          bottom of this page) and the Details sheet is the copy
          nested here too, the v25 Income-page pattern. */}
      <Modal visible={billListPageOpen} animationType="slide" onRequestClose={() => setBillListPageOpen(false)}>
        <View style={styles.pageRoot}>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>Bill Total this month</Text>
            <Pressable onPress={() => setBillListPageOpen(false)} style={styles.pageCloseBtn} hitSlop={8}>
              <Text style={styles.pageCloseText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <Row label="Bills total for this month" value={formatMoney(summary.billsPaymentsTotal)} bold moneyId="bills-total" revealed={isRevealed('bills-total')} onToggleReveal={toggleReveal} />
            <Field label="Search bills" value={billSearch} onChangeText={setBillSearch} placeholder="Search name or category" />
            {monthBills.length === 0 ? <Text style={styles.empty}>No bills for this month.</Text> : monthBills.map((b) => {
              const paid = isBillPaid(state, b.id, key);
              const dueDay = Math.min(b.dueDay, lastDayOfMonth(year, month));
              const payAmount = effectiveBillAmount(state, b, key);
              const payChanged = payAmount !== b.amount;
              const editingPay = payEditBillId === b.id;
              return (
                <Pressable key={b.id} onPress={editingPay ? undefined : () => openBillDetails(b)}
                  style={[styles.listItem, paid && styles.listItemPaid]}>
                  <View style={styles.listMain}>
                    <Text style={styles.listTitle}>{b.name}</Text>
                    <Text style={styles.listSub}>
                      {b.category} · Due {MONTH_NAMES[month - 1].slice(0, 3)} {dueDay}{b.autopay ? ' · Auto Pay' : ''} · {paid ? 'Paid' : 'Unpaid'}
                    </Text>
                  </View>
                  <MaskedAmount value={formatMoney(b.amount)} revealed={isRevealed(`bill-${b.id}`)} onToggle={() => toggleReveal(`bill-${b.id}`)} style={styles.listAmount} />
                  <View style={styles.payBlock}>
                    {b.balanceOwed > 0 ? (
                      <View style={styles.payLine}>
                        <Text style={styles.payLabel}>Balance owed:</Text>
                        <MaskedAmount value={formatMoney(b.balanceOwed)} revealed={isRevealed(`billbal-${b.id}`)} onToggle={() => toggleReveal(`billbal-${b.id}`)} style={styles.payAmount} />
                      </View>
                    ) : null}
                    {editingPay ? (
                      <View style={styles.payEditRow}>
                        <Text style={styles.payLabel}>This month's payment:</Text>
                        <TextInput value={payEditText} onChangeText={setPayEditText}
                          style={styles.payInput} placeholder="0.00" placeholderTextColor="#94a3b8"
                          keyboardType="decimal-pad" autoFocus />
                        <SmallButton title="Save" onPress={() => savePaymentOverride(b)} />
                        <SmallButton title="Cancel" onPress={cancelEditPayment} />
                      </View>
                    ) : (
                      <View style={styles.payLine}>
                        <Text style={styles.payLabel}>This month's payment:</Text>
                        <MaskedAmount value={formatMoney(payAmount)} revealed={isRevealed(`billpay-${b.id}`)} onToggle={() => toggleReveal(`billpay-${b.id}`)} style={styles.payAmount} />
                        <SmallButton title="Change" onPress={() => startEditPayment(b)} />
                      </View>
                    )}
                    {payChanged ? (
                      <Text style={styles.payNote}>Usual is {isRevealed(`bill-${b.id}`) ? formatMoney(b.amount) : '••••'} — this changed amount stays until you change it again.</Text>
                    ) : null}
                  </View>
                  <View style={styles.listActions}>
                    <SmallButton title={paid ? 'Mark Unpaid' : 'Mark Paid'} onPress={() => togglePaid(b)} />
                    <SmallButton title="Edit" onPress={() => openBillFormPageEdit(b)} />
                    <SmallButton title="Delete" danger onPress={() => confirmDelete(`"${b.name}"`,
                      () => setState((s) => ({ ...s, bills: s.bills.filter((x) => x.id !== b.id) })))} />
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
          {/* v27: the EDIT-mode bill form page, nested inside this
              page's Modal so it opens over the list (the v25 pattern
              used for the Income page's Details sheet). */}
          {billFormPage(billFormPageOpen && billFormOverList)}
          {/* v25/v27: the bill rows' Details sheet, nested here so it
              opens over the list page. */}
          <DetailsSheet data={billDetails} onClose={() => setBillDetails(null)} />
        </View>
      </Modal>

      {/* v33: the expense form page, root-level copy — ADD mode,
          opened from the Expenses tab's "Add Expenses" card. (The
          EDIT-mode copy is nested inside the Show page below.) */}
      {expFormPage(expFormPageOpen && !expFormOverList)}

      {/* v33: the "Show Expenses" page — what used to sit under the
          form on the Expenses tab: Search expenses, the month's
          Expenses total row (masked tap-to-reveal, as the tab's
          total line behaved), the month's expense list, and the
          Category totals card. The month bar still drives it.
          Every expense row keeps its exact behavior — masked
          amount, Edit, Delete with confirm, and row tap → Details —
          except Edit now opens the form page (the copy nested at
          the bottom of this page) and the Details sheet is the copy
          nested here too, the v25/v27 pattern. */}
      <Modal visible={expListPageOpen} animationType="slide" onRequestClose={() => setExpListPageOpen(false)}>
        <View style={styles.pageRoot}>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>Show Expenses</Text>
            <Pressable onPress={() => setExpListPageOpen(false)} style={styles.pageCloseBtn} hitSlop={8}>
              <Text style={styles.pageCloseText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <Field label="Search expenses" value={expSearch} onChangeText={setExpSearch} placeholder="Search description or category" />
            <Row label={`Expenses total (${MONTH_NAMES[month - 1]})`} value={formatMoney(summary.extrasTotal)} bold moneyId="exp-total" revealed={isRevealed('exp-total')} onToggleReveal={toggleReveal} />
            {monthExpenses.length === 0 ? <Text style={styles.empty}>No expenses for this month.</Text> : monthExpenses.map((e) => (
              <Pressable key={e.id} onPress={() => openExpenseDetails(e)} style={styles.listItem}>
                <View style={styles.listMain}>
                  <Text style={styles.listTitle}>{e.name}</Text>
                  <Text style={styles.listSub}>{e.category} · {formatDateLong(e.date)}</Text>
                </View>
                <MaskedAmount value={formatMoney(e.amount)} revealed={isRevealed(`exp-${e.id}`)} onToggle={() => toggleReveal(`exp-${e.id}`)} style={styles.listAmount} />
                <View style={styles.listActions}>
                  <SmallButton title="Edit" onPress={() => openExpFormPageEdit(e)} />
                  <SmallButton title="Delete" danger onPress={() => confirmDelete(`"${e.name}"`,
                    () => setState((s) => ({ ...s, expenses: s.expenses.filter((x) => x.id !== e.id) })))} />
                </View>
              </Pressable>
            ))}

            <Card title="Category totals">
              {summary.categoryTotals.length === 0 ? (
                <Text style={styles.bodyText}>No spending entered for this month.</Text>
              ) : summary.categoryTotals.map((c) => (
                <Row key={c.category} label={c.category} value={formatMoney(c.total)} moneyId={`exp-cat-${c.category}`} revealed={isRevealed(`exp-cat-${c.category}`)} onToggleReveal={toggleReveal} />
              ))}
            </Card>
          </ScrollView>
          {/* v33: the EDIT-mode expense form page, nested inside
              this page's Modal so it opens over the list (the v27
              pattern used for the bill form page). */}
          {expFormPage(expFormPageOpen && expFormOverList)}
          {/* v33: the expense rows' Details sheet, nested here so
              it opens over the Show page. */}
          <DetailsSheet data={expDetails} onClose={() => setExpDetails(null)} />
        </View>
      </Modal>

      {/* v34: the "Credit Cards" page — the cards list that used to
          sit open on the Cards tab. An "Add a Credit Card" button
          at the top opens the card form page (the copy nested at
          the bottom of this page); a row's Edit opens the same
          form page in edit mode. Every card row keeps its exact
          behavior — name, the two separately masked amounts
          (Balance owed / Monthly payment), Edit, Delete with
          confirm, and row tap → Details — with the Details sheet
          nested here too, the v25 pattern. (The old tab's "Total
          credit card owed" line lives on the Total Credit Cards
          page now.) */}
      <Modal visible={ccListPageOpen} animationType="slide" onRequestClose={() => setCcListPageOpen(false)}>
        <View style={styles.pageRoot}>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>Credit Cards</Text>
            <Pressable onPress={() => setCcListPageOpen(false)} style={styles.pageCloseBtn} hitSlop={8}>
              <Text style={styles.pageCloseText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <PrimaryButton title="Add a Credit Card" onPress={openCcFormPageNew} />
            {state.ccTotals.length === 0 ? <Text style={styles.empty}>No cards added yet.</Text> : state.ccTotals.map((c) => (
              <Pressable key={c.id} onPress={() => openCardDetails(c)} style={styles.listItem}>
                <View style={styles.listMain}>
                  <Text style={styles.listTitle}>{c.name}</Text>
                  <View style={styles.cardAmounts}>
                    <View style={styles.cardAmountItem}>
                      <Text style={styles.cardAmountLabel}>Balance owed</Text>
                      <MaskedAmount value={formatMoney(c.amount)} revealed={isRevealed(`cctotal-${c.id}`)} onToggle={() => toggleReveal(`cctotal-${c.id}`)} style={styles.listAmount} />
                    </View>
                    <View style={styles.cardAmountItem}>
                      <Text style={styles.cardAmountLabel}>Monthly payment</Text>
                      <MaskedAmount value={formatMoney(c.monthlyPayment || 0)} revealed={isRevealed(`ccpay-${c.id}`)} onToggle={() => toggleReveal(`ccpay-${c.id}`)} style={styles.listAmount} />
                    </View>
                  </View>
                </View>
                <View style={styles.listActions}>
                  <SmallButton title="Edit" onPress={() => openCcFormPageEdit(c)} />
                  <SmallButton title="Delete" danger onPress={() => confirmDelete(`"${c.name}"`,
                    () => setState((s) => ({ ...s, ccTotals: s.ccTotals.filter((x) => x.id !== c.id) })))} />
                </View>
              </Pressable>
            ))}
          </ScrollView>
          {/* v34: the card form page, nested inside this page's
              Modal so it opens over the list (the v27 pattern). */}
          {ccFormPage(ccFormPageOpen)}
          {/* v34: the card rows' Details sheet, nested here so it
              opens over the list page. */}
          <DetailsSheet data={ccDetails} onClose={() => setCcDetails(null)} />
        </View>
      </Modal>

      {/* v34: the "Credit card used this month" page — the usage
          form at the top and the selected month's usage list under
          it, exactly as they sat on the Cards tab. The form has no
          date field: entries are stamped with the month in the
          month bar. Adding a use clears the form and the list
          updates in place (the page stays open); a row's Edit
          loads the entry into the form at the top (and scrolls
          the page up to it, the Income page's pattern). Rows keep
          their behavior — masked amount, Edit, Delete with
          confirm, row tap → Details — with the Details sheet
          nested here too. */}
      <Modal visible={ccUsedPageOpen} animationType="slide" onRequestClose={() => setCcUsedPageOpen(false)}>
        <View style={styles.pageRoot}>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>Credit card used this month</Text>
            <Pressable onPress={() => setCcUsedPageOpen(false)} style={styles.pageCloseBtn} hitSlop={8}>
              <Text style={styles.pageCloseText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView ref={ccUsedScrollRef} style={styles.body} contentContainerStyle={styles.bodyContent}>
            <Card title={editingCcMonthId ? 'Edit Monthly Usage' : `Credit Card Used — ${MONTH_NAMES[month - 1]} ${year}`}>
              <Field label="Card / Description" value={ccMonthDesc} onChangeText={setCcMonthDesc} placeholder="e.g. Citi" />
              <Field label="Amount Used" value={ccMonthAmount} onChangeText={setCcMonthAmount} placeholder="0.00" keyboardType="decimal-pad" />
              <PrimaryButton title={editingCcMonthId ? 'Save Changes' : 'Add'} onPress={saveCcMonthly} />
              {editingCcMonthId ? <SmallButton title="Cancel editing" onPress={() => {
                setEditingCcMonthId(null); setCcMonthDesc(''); setCcMonthAmount('');
              }} /> : null}
            </Card>
            {monthCc.length === 0 ? <Text style={styles.empty}>No card usage entered for this month.</Text> : monthCc.map((c) => (
              <Pressable key={c.id} onPress={() => openCcUsageDetails(c)} style={styles.listItem}>
                <View style={styles.listMain}><Text style={styles.listTitle}>{c.description}</Text></View>
                <MaskedAmount value={formatMoney(c.amount)} revealed={isRevealed(`ccmonth-${c.id}`)} onToggle={() => toggleReveal(`ccmonth-${c.id}`)} style={styles.listAmount} />
                <View style={styles.listActions}>
                  <SmallButton title="Edit" onPress={() => {
                    setEditingCcMonthId(c.id); setCcMonthDesc(c.description); setCcMonthAmount(String(c.amount));
                    ccUsedScrollRef.current?.scrollTo({ y: 0, animated: true });
                  }} />
                  <SmallButton title="Delete" danger onPress={() => confirmDelete(`"${c.description}"`,
                    () => setState((s) => ({ ...s, ccMonthly: s.ccMonthly.filter((x) => x.id !== c.id) })))} />
                </View>
              </Pressable>
            ))}
            <Row label="Credit card used this month" value={formatMoney(summary.ccUsedTotal)} bold moneyId="cards-used-total" revealed={isRevealed('cards-used-total')} onToggleReveal={toggleReveal} />
            <Text style={styles.note}>
              Note: monthly usage and totals owed are tracked as two separate lists, like the original app — adding usage does not automatically change the amount owed.
            </Text>
          </ScrollView>
          {/* v34: the usage rows' Details sheet, nested here so it
              opens over the Used page. */}
          <DetailsSheet data={ccUsageDetails} onClose={() => setCcUsageDetails(null)} />
        </View>
      </Modal>

      {/* v34: the "Total Credit Cards" page — read-only totals for
          all the cards, as masked tap-to-reveal rows in the app's
          masked-row style. "Number of cards" is a count, shown
          plainly; the money rows stay hidden until tapped, like
          everywhere else. Every value is the existing summary
          derivation — Total balance owed is summary.ccOwedTotal
          (the same number the Dashboard's Total debt card builds
          on), Total monthly payments is
          summary.cardMonthlyPaymentsTotal, and Used this month is
          summary.ccUsedTotal for the month in the month bar. */}
      <Modal visible={ccTotalsPageOpen} animationType="slide" onRequestClose={() => setCcTotalsPageOpen(false)}>
        <View style={styles.pageRoot}>
          <View style={styles.pageHeader}>
            <Text style={styles.pageTitle} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>Total Credit Cards</Text>
            <Pressable onPress={() => setCcTotalsPageOpen(false)} style={styles.pageCloseBtn} hitSlop={8}>
              <Text style={styles.pageCloseText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            <Card>
              <Row label="Number of cards" value={String(state.ccTotals.length)} bold />
              <Row label="Total balance owed" value={formatMoney(summary.ccOwedTotal)} bold moneyId="cctotals-owed" revealed={isRevealed('cctotals-owed')} onToggleReveal={toggleReveal} />
              <Row label="Total monthly payments" value={formatMoney(summary.cardMonthlyPaymentsTotal)} moneyId="cctotals-payments" revealed={isRevealed('cctotals-payments')} onToggleReveal={toggleReveal} />
              <Row label="Used this month" value={formatMoney(summary.ccUsedTotal)} moneyId="cctotals-used" revealed={isRevealed('cctotals-used')} onToggleReveal={toggleReveal} />
            </Card>
            <Text style={styles.note}>
              Total balance owed is everything you owe on all your cards together — it counts in Total debt on the Dashboard. Total monthly payments is what you pay toward all your cards each month — only the payments count in the monthly totals, never the whole balances.
            </Text>
          </ScrollView>
        </View>
      </Modal>

      {/* v29: on the Bills tab the content container is flex-grown
          with no padding and no gap, and scrolling is off, so the
          tab's two flip cards fill the whole area between the month
          bar and the tab bar — no spaces. Every other tab keeps the
          normal padded, scrolling layout.
          v31: the Pay & Income tab is a fill tab too (two flip
          cards, plus the slim sign-in bar when signed out) — same
          treatment.
          v33: the Expenses tab is a fill tab too (two flip
          cards) — same treatment.
          v34: the Cards tab is a fill tab too (THREE flip
          cards) — same treatment. */}
      <ScrollView ref={mainScrollRef} style={styles.body}
        scrollEnabled={tab !== 'bills' && tab !== 'payincome' && tab !== 'expenses' && tab !== 'cards'}
        contentContainerStyle={[styles.bodyContent, (tab === 'bills' || tab === 'payincome' || tab === 'expenses' || tab === 'cards') && styles.bodyContentFill]}>
        {tab === 'dashboard' && (
          <>
            {/* v39: "Overview" is the TITLE of the whole Dashboard
                page (his words: "Overview should be for the whole
                page") — a larger centered title with a short navy
                accent bar under it. The three section headings
                below it started as small quiet labels; v42 makes
                them full-width navy title bars (dashSectionBar) in
                the exact style of the Export CSV button below. */}
            <View style={styles.dashTitleWrap}>
              <Text style={styles.dashTitle}>Overview</Text>
              <View style={styles.dashTitleBar} />
            </View>

            {/* v24: the Dashboard is rebuilt to his hand-drawn sketch
                (confirmed in chat, with his clarification that "Total
                extra spending is everything spending in the house but
                not bills or credit card like birthday, cloth, vacation"
                — exactly the Expenses total). Under the "Overview"
                heading the page is now three sections — Spending,
                Income, Bills & card — then Export CSV and the bottom
                rows. (A spending-by-category section sat between
                Bills & card and Export CSV until v37 removed it —
                see the note by the Export button; v37 also centered
                these section headings.) The old cards
                "Monthly payments" (renamed "Total bill/credit"), "New
                spending", "Cash outflow", "Money left", "Bills (excl.
                card payments)", "CC bill payments", "Card payments" and
                "Bills & loans" (replaced by "Total spending") are gone
                from the Dashboard — display only: every value is still
                computed in getMonthSummary and still used by the CSV.
                v26: every card below also carries a breakdown payload
                (built with the openers above) — flip a card and tap
                "See details ›" on its back to see the payments inside
                its total, with their dates, in the BreakdownSheet. */}
            <View style={styles.dashSectionBar}><Text style={styles.dashSectionBarText}>Spending</Text></View>
            <View style={styles.summaryGrid}>
              <FlipCard title="Total bill/credit" value={formatMoney(summary.monthlyPaymentsTotal)} badgeIcon="list"
                flipped={isRevealed('dash-monthly-payments')} onToggle={() => toggleReveal('dash-monthly-payments')}
                details={totalBillCreditDetails} onSeeDetails={setCardDetails} />
              <FlipCard title="Total Extra spending" value={formatMoney(summary.extrasTotal)} badgeIcon="tag"
                flipped={isRevealed('pic-extras')} onToggle={() => toggleReveal('pic-extras')}
                details={totalExtraSpendingDetails} onSeeDetails={setCardDetails} />
            </View>

            <View style={styles.dashSectionBar}><Text style={styles.dashSectionBarText}>Income</Text></View>
            <View style={styles.summaryGrid}>
              <FlipCard title="Paycheck (each)" value={formatMoney(summary.paycheckEach)} badgeIcon="calendar"
                flipped={isRevealed('dash-paycheck-each')} onToggle={() => toggleReveal('dash-paycheck-each')}
                details={paycheckEachDetails} onSeeDetails={setCardDetails} />
              <FlipCard title="Total paycheck" value={formatMoney(summary.paycheckIncome)} badgeIcon="calendar"
                flipped={isRevealed('dash-paycheck-income')} onToggle={() => toggleReveal('dash-paycheck-income')}
                details={totalPaycheckDetails} onSeeDetails={setCardDetails} />
              {/* v24: ONE wide "Other income" card = the total of ALL
                  extra income entries this month. The per-type cards
                  (Tips, Commission, …) no longer appear on the
                  Dashboard — income by type still lives on the Income
                  page in Pay & Income, unchanged. */}
              <FlipCard wide title="Other income" value={formatMoney(summary.extraIncome)} badgeIcon="wallet"
                flipped={isRevealed('dash-other-income')} onToggle={() => toggleReveal('dash-other-income')}
                details={otherIncomeDetails} onSeeDetails={setCardDetails} />
            </View>
            {/* v41: the note under the Income cards ("Whatever way
                you get paid — salary, tips, …") and the Set Paycheck /
                Add Income buttons under it are REMOVED — he circled
                the whole block on a screenshot ("delete the thing I
                circled in red"). The Income section now ends with the
                Other income card; the Pay & Income tab and its pages
                are untouched (its flip cards open the same pages). */}

            <View style={styles.dashSectionBar}><Text style={styles.dashSectionBarText}>Bills & card</Text></View>
            <View style={styles.summaryGrid}>
              <FlipCard title="Unpaid bills" value={formatMoney(summary.unpaidBillsTotal)} badgeIcon="receipt"
                flipped={isRevealed('dash-unpaid')} onToggle={() => toggleReveal('dash-unpaid')}
                details={unpaidBillsDetails} onSeeDetails={setCardDetails} />
              <FlipCard title="Auto Pay" value={formatMoney(summary.autopayTotal)} badgeIcon="check"
                flipped={isRevealed('dash-autopay')} onToggle={() => toggleReveal('dash-autopay')}
                details={autoPayDetails} onSeeDetails={setCardDetails} />
              <FlipCard wide title="Credit card used this month" value={formatMoney(summary.ccUsedTotal)} badgeIcon="card"
                flipped={isRevealed('pic-cc-used')} onToggle={() => toggleReveal('pic-cc-used')}
                details={ccUsedDetails} onSeeDetails={setCardDetails} />
            </View>
            {/* v21: the standalone line listing this month's payday
                dates under the grids is gone — the flipped "Paychecks
                this month" card (at the end of the Dashboard since
                v23) already shows the count with the payday dates on
                its back. Only the no-paycheck guidance remains, for
                months with no paydays at all. */}
            {summary.payDates.length === 0 ? (
              <Text style={styles.bodyText}>
                No regular paycheck counted this month. Set one, or add each payment, in the Pay & Income tab.
              </Text>
            ) : null}

            {/* v37: the "<Month Year> spending by category" section
                (v21 heading + per-category flip cards) is REMOVED from
                the Dashboard entirely — he circled the whole section
                on a screenshot ("We do not need this") and confirmed
                "the whole section — heading and the category cards".
                Display only: summary.categoryTotals is still computed
                in getMonthSummary and still shown as Category totals
                on the Show Expenses page, and the CSV still lists
                every expense with its category. */}

            <PrimaryButton title="Export CSV for this month" onPress={exportCsv} />

            {/* Bottom rows of the Dashboard. "Total spending" (v24,
                from his sketch — it replaces the old "Bills & loans"
                card): all bills at this month's effective amounts +
                expenses + credit card used this month. Beside it,
                "Total debt": every BALANCE added together — credit
                card balances (v11) plus mortgage/loan bill balances
                (v12). It shows in exactly one place — down here. */}
            <View style={styles.summaryGrid}>
              <FlipCard title="Total spending" value={formatMoney(summary.totalSpending)} badgeIcon="chart"
                flipped={isRevealed('dash-total-spending')} onToggle={() => toggleReveal('dash-total-spending')}
                details={totalSpendingDetails} onSeeDetails={setCardDetails} />
              <FlipCard title="Total debt" value={formatMoney(summary.totalDebt)} badgeIcon="calc"
                flipped={isRevealed('dash-total-debt')} onToggle={() => toggleReveal('dash-total-debt')}
                subtext="Cards + loans"
                details={totalDebtDetails} onSeeDetails={setCardDetails} />
            </View>

            {/* The last row of the Dashboard (v23) — "Paychecks this
                month" and "Total income", at the very end, below
                Total debt. Same cards, same backs — the Paychecks
                card back still shows the count with the payday dates.
                No section heading: just the final row. */}
            <View style={styles.summaryGrid}>
              <FlipCard title="Paychecks this month" value={String(summary.paycheckCount)} badgeIcon="calendar"
                flipped={isRevealed('dash-paycheck-count')} onToggle={() => toggleReveal('dash-paycheck-count')}
                subtext={summary.payDates.length > 0 ? summary.payDates.map(formatDateShort).join(' · ') : undefined}
                details={paychecksMonthDetails} onSeeDetails={setCardDetails} />
              <FlipCard title="Total income" value={formatMoney(summary.income)} badgeIcon="wallet"
                flipped={isRevealed('dash-income')} onToggle={() => toggleReveal('dash-income')}
                details={totalIncomeDetails} onSeeDetails={setCardDetails} />
            </View>
          </>
        )}

        {tab === 'bills' && (
          <View style={styles.billsFill}>
            {/* v28: the Bills tab is two REAL flip cards (the
                Dashboard FlipCard, `titleOnlyBack` backs) — his
                sketch drew them as flip cards, the second one
                mid-flip, and he picked "Open as a full page" for what
                the flip leads to. Tapping a card flips it over; when
                the flip has played, its v27 page opens: "Add new Bill"
                → the bill form page (blank every time), "Bill Total
                this month" → the page with the month's total, Search
                bills, and the bills list. Both pages are Modals above
                (the form page's root copy and the list page). When a
                page closes, its card flips back to its front (the
                reset effects by the openers). No form sits open on
                the tab anymore (v27).
                v29: the two cards FILL the whole tab — "I do not
                want to see any spaces." This container is flex:1
                inside the main ScrollView's fill content container
                (bodyContentFill), and each card is in FlipCard's
                fill mode (flex:1, edge to edge, square corners), so
                "Add new Bill" takes the top half of the tab and
                "Bill Total this month" the bottom half on any screen
                size, with no margins and no gap — the only line
                between them is the cards' own borders.
                v30: the two cards are dressed up so they no longer
                read as empty white boxes (his reaction to v29:
                "Man I do not feel it good" — the approved fix).
                "Add new Bill" is NAVY on both faces: a big white
                circle with a navy "+" above the white title and one
                small line, "Mortgage, electric, phone — any monthly
                bill." "Bill Total this month" stays white on both
                faces: a big navy circle with a white list icon, the
                navy title, and one LIVE line under it —
                billTotalCardLine ("6 bills · 2 not paid yet" /
                "N bills · all paid" / "No bills yet") — counts
                only, never money. Flip-then-open (v28) and the
                fill layout (v29) are unchanged. */}
            <FlipCard title="Add new Bill" value="" fill titleOnlyBack frontDark frontIcon="plus"
              frontSubline="Mortgage, electric, phone — any monthly bill."
              flipped={billAddCardFlipped} onToggle={flipOpenBillFormPage} />
            <FlipCard title="Bill Total this month" value="" fill titleOnlyBack backLight frontIcon="list"
              frontSubline={billTotalCardLine}
              flipped={billTotalCardFlipped} onToggle={flipOpenBillListPage} />
          </View>
        )}

        {tab === 'expenses' && (
          <View style={styles.expensesFill}>
            {/* v33: the Expenses tab is two REAL flip cards that
                FILL the whole tab, like Bills (v28–v30) and Pay &
                Income (v31) — his words: "Now on Expenses will make
                two tabs, one add expenses and other one show
                expenses, and make a good design" — the design was
                offered and he tapped "Build it like that". Tapping
                a card flips it over; when the flip has played, its
                full page opens: "Add Expenses" → the expense form
                page (blank every time; a successful add CLEARS the
                form and the page STAYS open for the next one, like
                the Income page), "Show Expenses" → the page with
                Search expenses, the month's Expenses total, the
                expense list, and Category totals. Both pages are
                Modals above (the form page's root copy and the Show
                page). When a page closes, its card flips back to
                its front (the reset effects by the openers).
                The tab is a fill tab: this container is flex:1
                inside the main ScrollView's fill content container
                (bodyContentFill) with scrolling off, and each card
                is in FlipCard's fill mode, so "Add Expenses" takes
                the top half and "Show Expenses" the bottom half,
                edge to edge, no spaces.
                Design (the Bills scheme, navy-on-top): "Add
                Expenses" is NAVY on both faces — a big white circle
                with a navy RECEIPT (white text lines, torn zigzag
                bottom edge), the white title, and one small line,
                "Groceries, eating out, gas — everyday spending."
                "Show Expenses" stays white on both faces — a big
                navy circle with a white BAR CHART, the navy title,
                and one LIVE line under it — expensesCardLine
                ("8 expenses this month" / "1 expense this month" /
                "No expenses this month") — counts only, never
                money. */}
            <FlipCard title="Add Expenses" value="" fill titleOnlyBack frontDark frontIcon="receipt"
              frontSubline="Groceries, eating out, gas — everyday spending."
              flipped={expAddCardFlipped} onToggle={flipOpenExpFormPage} />
            <FlipCard title="Show Expenses" value="" fill titleOnlyBack backLight frontIcon="chart"
              frontSubline={expensesCardLine}
              flipped={expShowCardFlipped} onToggle={flipOpenExpListPage} />
          </View>
        )}

        {tab === 'cards' && (
          <View style={styles.cardsFill}>
            {/* v34: the Cards tab is THREE REAL flip cards that
                FILL the whole tab in thirds, like the other tabs
                (his words: "For cards should be three tabs — one
                for credit card, one for credit card used this
                month, and one for total credit cards — and make a
                good design" — the design was offered and he tapped
                "Build it like that"). Tapping a card flips it over;
                when the flip has played, its full page opens (the
                three page Modals above): "Credit Cards" → the
                cards list page (with the Add a Credit Card button
                and the nested form page), "Credit card used this
                month" → the page with the usage form and the
                month's usage list, "Total Credit Cards" → the
                read-only totals page. When a page closes, its card
                flips back to its front (the reset effects by the
                openers). No form sits open on the tab anymore.
                The tab is a fill tab: this container is flex:1
                inside the main ScrollView's fill content container
                (bodyContentFill) with scrolling off, and each card
                is in FlipCard's fill mode, so the three cards split
                the tab into equal thirds, edge to edge, no spaces.
                Design (navy / white / navy): "Credit Cards" is
                NAVY — a big white circle with a navy CREDIT CARD
                (stripe + chip), the white title, and one LIVE line
                under it — ccCardsCardLine ("5 cards" / "1 card" /
                "No cards yet"). "Credit card used this month" is
                WHITE on both faces — a big navy circle with a
                white PRICE TAG, the navy title, and one LIVE line
                — ccUsedCardLine ("3 uses this month" / "1 use this
                month" / "No use this month"). "Total Credit Cards"
                is NAVY — a big white circle with a navy
                CALCULATOR, the white title, and one small static
                line, "Balances and payments, all in one place."
                Counts and words only on the fronts — never money.
                v35: all three cards pass navCompact — at the
                two-card dressing size the middle card's front
                overflowed its third of the tab (badge clipped at
                the top, "Tap to flip" pushed out; his screenshot:
                "Middle one doesn't work good"), so the Cards
                fronts use the compact size (54pt badge, 21pt
                title, tighter gaps) and everything fits.
                v38 polish ("make this page with perfect and good
                design"): the three fronts now share ONE rhythm —
                the title is a FIXED 21pt on all three (no
                per-title shrink, so the middle name wraps to two
                centered lines at the same size as the others),
                the same gaps run badge → title → line → hint on
                every front, the hint is a touch bigger (12pt),
                the badge circles carry a soft shadow, and a
                hairline divider marks each seam (cardsDivider). */}
            <FlipCard title="Credit Cards" value="" fill titleOnlyBack frontDark frontIcon="card" navCompact
              frontSubline={ccCardsCardLine}
              flipped={ccCardsCardFlipped} onToggle={flipOpenCcListPage} />
            {/* v38: a hairline divider at each seam — the navy
                cards sit directly on navy at the joins, so without
                it the three thirds blur into one block. */}
            <View style={styles.cardsDivider} />
            <FlipCard title="Credit card used this month" value="" fill titleOnlyBack backLight frontIcon="tag" navCompact
              frontSubline={ccUsedCardLine}
              flipped={ccUsedCardFlipped} onToggle={flipOpenCcUsedPage} />
            <View style={styles.cardsDivider} />
            <FlipCard title="Total Credit Cards" value="" fill titleOnlyBack frontDark frontIcon="calc" navCompact
              frontSubline="Balances and payments, all in one place."
              flipped={ccTotalsCardFlipped} onToggle={flipOpenCcTotalsPage} />
          </View>
        )}

        {tab === 'payincome' && (
          <View style={styles.payFill}>
            {/* v31: the Pay & Income tab is two full-page flip cards,
                like the Bills tab (v28–v30) but in the INVERSE
                design — Bills is navy-on-top, this tab is
                white-on-top. "Paycheck" (top half) is a WHITE card:
                a navy circle with a white calendar, the navy title,
                and a live line — paycheckCardLine ("Set · every 2
                weeks" / "Set · weekly" / "Set · monthly" /
                "Not set yet"). "Income" (bottom half) is a NAVY
                card: a white circle with a navy money-in arrow, the
                white title, and a live line — incomeCardLine
                ("N entries this month" / "1 entry this month" /
                "No entries this month"). Status and counts ONLY —
                never money. v32: the cards are renamed "Add
                Paycheck" and "Add income" (his exact words) and the
                page headers match — "Add Paycheck" / "Edit Paycheck"
                and "Add income"; the income badge is now a navy
                WALLET with an arrow going into it (the arrow-into-
                tray read as a download button). Tapping a card
                flips it; when the flip
                has played, its page opens in NEW mode (the flip-open
                handlers sit by the income openers), and closing the
                page flips the card back. The v19 rows and their ⋯
                menus are gone; Edit paycheck lives on the Paycheck
                page ("Edit saved paycheck"), and the income entries
                carry visible Edit / Delete buttons inside the
                Income page (v46 — their own ⋯ menu is gone too).
                While SIGNED OUT, a slim navy bar sits directly
                under the month bar — "Sign in to back up your
                budget ›" — and the two cards fill the rest of the
                tab under it; tapping the bar opens the sign-in
                page (above, with the About card inside it). Signed
                in, there is no bar and the cards fill the whole
                tab. Both pages work fully while signed out. */}
            {!user && (
              <Pressable onPress={() => setSignInPageOpen(true)} style={styles.signInBar} hitSlop={4}>
                <Text style={styles.signInBarText}>Sign in to back up your budget ›</Text>
              </Pressable>
            )}
            <FlipCard title="Add Paycheck" value="" fill titleOnlyBack backLight frontIcon="calendar"
              frontSubline={paycheckCardLine}
              flipped={paycheckCardFlipped} onToggle={flipOpenPaycheckPage} />
            <FlipCard title="Add income" value="" fill titleOnlyBack frontDark frontIcon="wallet"
              frontSubline={incomeCardLine}
              flipped={incomeCardFlipped} onToggle={flipOpenIncomePage} />
          </View>
        )}
      </ScrollView>

      {/* v40: the bottom tab bar — five equal slots with small
          labels, and the tab you are on is a filled navy pill (the
          old underline indicator is gone).
          v41: all five labels are ONE fixed size (11pt) — the v40
          0.75 shrink floor let "Pay & Income" render visibly smaller
          than the rest, and he asked for the same size as the other
          tabs. The floor is now 0.92: an invisible safety that only
          engages if a label would clip on a very narrow screen. */}
      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <Pressable key={t.id} onPress={() => navigateToTab(t.id)}
            style={[styles.tabBtn, tab === t.id && styles.tabBtnActive]}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.92}
              style={[styles.tabText, tab === t.id && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f8fafc' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc' },
  loadingText: { color: '#475569', fontSize: 16 },
  header: { backgroundColor: ACCENT, paddingTop: 52, paddingBottom: 14, paddingHorizontal: 16 },
  // v38: the title is centered (the back arrow that used to share
  // its row is gone), and the row under it is three slots — Hide all
  // left, the name centered, ⋯ right — with equal-flex side slots
  // so the center slot is truly in the middle.
  headerTitle: { color: '#fff', fontSize: 22, fontWeight: '700', textAlign: 'center' },
  headerAccount: { color: '#e8f0f7', fontSize: 13, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  headerAccountRow: {
    flexDirection: 'row', alignItems: 'center',
    gap: 12, marginTop: 6,
  },
  headerSlotLeft: { flex: 1, alignItems: 'flex-start' },
  headerSlotRight: { flex: 1, alignItems: 'flex-end' },
  headerMenuBtn: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  headerMenuBtnText: { color: '#fff', fontSize: 22, fontWeight: '700', lineHeight: 24 },
  // v43: the signed-out right-slot button — a white pill with navy
  // bold text, sized to sit comfortably in the name row opposite
  // the Hide all button (same white-on-navy family).
  headerSignInBtn: {
    backgroundColor: '#fff', borderRadius: 999,
    paddingHorizontal: 16, paddingVertical: 8,
  },
  headerSignInBtnText: { color: ACCENT, fontSize: 13, fontWeight: '700' },
  headerWarning: {
    backgroundColor: '#fffbeb', paddingHorizontal: 16, paddingVertical: 6,
    borderBottomWidth: 1, borderBottomColor: '#fde68a',
  },
  menuSheet: {
    backgroundColor: '#fff', borderRadius: 16, padding: 18, gap: 4,
    width: '100%', maxWidth: 340,
  },
  menuRow: { paddingVertical: 12, alignItems: 'center' },
  menuRowText: { fontSize: 16, fontWeight: '600', color: '#0f172a' },
  menuCancelText: { color: ACCENT, fontWeight: '700' },
  nameModalInput: {
    borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 9, fontSize: 15, color: '#0f172a', backgroundColor: '#fff',
  },
  authToggle: {
    flexDirection: 'row', backgroundColor: '#e5e7eb', borderRadius: 999, padding: 4, gap: 4,
  },
  authToggleBtn: { flex: 1, borderRadius: 999, paddingVertical: 9, alignItems: 'center' },
  authToggleBtnActive: { backgroundColor: ACCENT },
  authToggleText: { fontWeight: '700', fontSize: 14, color: '#334155' },
  authToggleTextActive: { color: '#fff' },
  authOk: { color: '#15803d', fontSize: 13, lineHeight: 18 },
  authError: { color: '#b91c1c', fontSize: 13, lineHeight: 18 },
  linkText: { color: ACCENT, fontWeight: '600', fontSize: 14 },
  hideAllBtn: { backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  hideAllBtnText: { color: ACCENT, fontWeight: '700', fontSize: 13 },
  maskPress: { alignItems: 'flex-end', paddingVertical: 2, paddingLeft: 8 },
  tapHint: { fontSize: 10, color: '#64748b', marginTop: 2 },
  monthBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#fff',
    borderBottomWidth: 1, borderBottomColor: '#e2e8f0',
  },
  monthLabel: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  monthLabelBtn: { alignItems: 'center', paddingHorizontal: 8, paddingVertical: 2 },
  monthPickHint: { fontSize: 11, color: ACCENT, fontWeight: '600', marginTop: 1 },
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(15,23,42,0.5)',
    alignItems: 'center', justifyContent: 'center', padding: 20,
  },
  modalSheet: {
    backgroundColor: '#fff', borderRadius: 16, padding: 18, gap: 12,
    width: '100%', maxWidth: 440,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#0f172a', textAlign: 'center' },
  yearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  yearStepBtn: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: '#cbd5e1',
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc',
  },
  yearStepText: { fontSize: 22, fontWeight: '700', color: ACCENT },
  yearValue: { fontSize: 24, fontWeight: '800', color: '#0f172a', minWidth: 76, textAlign: 'center' },
  yearChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  monthCell: {
    width: '30%', flexGrow: 1, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10,
    paddingVertical: 12, alignItems: 'center', backgroundColor: '#fff',
  },
  monthCellActive: { backgroundColor: ACCENT, borderColor: ACCENT },
  monthCellText: { fontSize: 15, fontWeight: '600', color: '#334155' },
  monthCellTextActive: { color: '#fff' },
  monthCellSub: { fontSize: 10, color: '#e8f0f7', marginTop: 2 },
  modalBtnRow: { flexDirection: 'row', gap: 10 },
  modalBtn: {
    flex: 1, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8,
    paddingVertical: 11, alignItems: 'center',
  },
  modalBtnText: { color: ACCENT, fontWeight: '700', fontSize: 15 },
  body: { flex: 1 },
  bodyContent: { padding: 12, paddingBottom: 32, gap: 12 },
  // v29 (Bills tab first; Pay & Income in v31, Expenses in v33):
  // the content container grows to the full height of the main
  // ScrollView with zero padding and zero gap, so a fill tab's two
  // flip cards cover the whole area — no spaces.
  bodyContentFill: { flexGrow: 1, padding: 0, paddingBottom: 0, gap: 0 },
  billsFill: { flex: 1 },
  card: {
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 14, gap: 8,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  syncWarning: { color: '#b45309', fontSize: 13, lineHeight: 18 },
  field: { gap: 4 },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: '#475569' },
  input: {
    borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10,
    paddingVertical: 9, fontSize: 15, color: '#0f172a', backgroundColor: '#fff',
  },
  chipsRow: { marginVertical: 4 },
  chipsInner: { flexDirection: 'row', gap: 6, paddingRight: 8 },
  chip: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#fff' },
  chipActive: { backgroundColor: ACCENT, borderColor: ACCENT },
  chipText: { fontSize: 13, color: '#334155' },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  // (v41: btnRow/btnHalf removed with the Dashboard's Set Paycheck /
  // Add Income button row — nothing else used them.)
  freqRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 4 },
  primaryBtn: { backgroundColor: ACCENT, borderRadius: 8, paddingVertical: 11, alignItems: 'center', marginTop: 4 },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  pressed: { opacity: 0.85 },
  smallBtn: { paddingHorizontal: 6, paddingVertical: 4 },
  smallBtnText: { color: ACCENT, fontWeight: '600', fontSize: 13 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 3 },
  // v31: the Pay & Income tab's fill column (the two flip cards,
  // plus the sign-in bar when signed out) and the bar itself — a
  // slim navy strip directly under the month bar. (The v19 navRow /
  // navRowLabel / divider / chevron / mutedText styles went away
  // with the rows they styled.)
  payFill: { flex: 1 },
  // v33: the Expenses tab's fill column (its two flip cards).
  expensesFill: { flex: 1 },
  // v34: the Cards tab's fill container — the three flip cards
  // split it into equal thirds (each card is flex:1 in fill mode).
  cardsFill: { flex: 1 },
  // v38: the hairline at the two seams between the three Cards
  // cards — a light line that reads on navy and stays subtle on
  // the white middle card.
  cardsDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.35)' },
  signInBar: { backgroundColor: ACCENT, paddingVertical: 11, paddingHorizontal: 16, alignItems: 'center' },
  signInBarText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  mutedText: { color: '#94a3b8' },
  pageRoot: { flex: 1, backgroundColor: '#f8fafc' },
  // v36: the page header is a proper row — the title takes flex:1
  // and shrinks/wraps to fit what's left (numberOfLines={2} +
  // adjustsFontSizeToFit, floor 0.7, at every use site), while the
  // Close button keeps its full natural size (flexShrink: 0,
  // marginLeft: 12) pinned at the right edge, vertically centered.
  // Before, a long title ("Credit card used this month") took its
  // full natural width and pushed Close halfway off the screen —
  // the real "middle one doesn't work good" problem.
  pageHeader: {
    backgroundColor: ACCENT, paddingTop: 52, paddingBottom: 14, paddingHorizontal: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  pageTitle: { color: '#fff', fontSize: 20, fontWeight: '700', flex: 1 },
  pageCloseBtn: {
    backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8,
    flexShrink: 0, marginLeft: 12,
  },
  pageCloseText: { color: ACCENT, fontWeight: '700', fontSize: 13 },
  rowLabel: { color: '#334155', fontSize: 14, flex: 1, paddingRight: 8 },
  rowValue: { color: '#0f172a', fontSize: 14 },
  bold: { fontWeight: '700' },
  danger: { color: '#b91c1c' },
  good: { color: '#15803d' },
  bodyText: { color: '#334155', fontSize: 14, lineHeight: 20 },
  pictureText: { color: '#0f172a', fontSize: 14, fontWeight: '600', lineHeight: 21 },
  note: { color: '#64748b', fontSize: 13, lineHeight: 18 },
  empty: { color: '#64748b', fontSize: 14, paddingVertical: 6 },
  sectionHeading: { fontSize: 16, fontWeight: '700', color: '#0f172a', marginTop: 4 },
  // v37: centered variant for the DASHBOARD's section headings only
  // (Overview / Spending / Income / Bills & card — he drew an arrow on
  // "Overview" and said "make overview in the middle"). The shared
  // sectionHeading style itself is untouched: the BreakdownSheet's
  // group subheadings keep the left-aligned default.
  // v39: no longer used on the Dashboard — Overview became the page
  // title (dashTitle) and the sections became labels, then navy
  // title bars in v42 (dashSectionBar). Kept for reference;
  // harmless if unused.
  sectionHeadingCentered: { textAlign: 'center' },
  // v39: the Dashboard's page title — "Overview" for the WHOLE page
  // (his words), larger and centered, with a short navy accent bar
  // centered directly under it.
  dashTitleWrap: { alignItems: 'center', marginTop: 4, marginBottom: 2 },
  dashTitle: { fontSize: 24, fontWeight: '800', color: '#0f172a', textAlign: 'center' },
  dashTitleBar: { width: 44, height: 3, borderRadius: 1.5, backgroundColor: ACCENT, marginTop: 6 },
  // v39: the Dashboard's section labels (Spending / Income /
  // Bills & card) — small, uppercase and letter-spaced, centered,
  // under the Overview page title.
  // v41: the labels became the navy accent and bold, a touch
  // bigger (14pt) — his words: "make the title for each section
  // blue and bold".
  // v42: the labels are now full-width navy title BARS in the exact
  // style of the Export CSV button (he sent a screenshot of that
  // bar: "Make the expenses, income and other titles like the
  // screen shot") — same ACCENT fill, same 8pt radius, same 11pt
  // vertical padding, same white bold 15pt text as primaryBtn /
  // primaryBtnText, sentence case, spanning the content width.
  // marginTop 6 on top of bodyContent's 12pt gap gives each bar a
  // little more air above (18) than below (12), as a section break.
  dashSectionBar: {
    backgroundColor: ACCENT, borderRadius: 8, paddingVertical: 11,
    alignItems: 'center', marginTop: 6,
  },
  dashSectionBarText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  summaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  summaryCard: {
    width: '48%', flexGrow: 1, backgroundColor: '#fff', borderWidth: 1,
    borderColor: '#e2e8f0', borderRadius: 12, padding: 12,
  },
  summaryLabel: { color: '#64748b', fontSize: 12 },
  summaryValue: { color: '#0f172a', fontSize: 19, fontWeight: '700', marginTop: 4 },
  listItem: {
    backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 10,
    padding: 12, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6,
  },
  listItemPaid: { backgroundColor: '#f0fdf4' },
  // v26: one payment line inside the Dashboard breakdown sheet.
  breakdownLine: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  listMain: { flex: 1, minWidth: 140 },
  listTitle: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  listSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  listAmount: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  cardAmounts: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 4 },
  cardAmountItem: {},
  cardAmountLabel: { fontSize: 11, fontWeight: '600', color: '#64748b' },
  payBlock: { width: '100%', marginTop: 2 },
  payLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  payEditRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  payLabel: { fontSize: 12, fontWeight: '600', color: '#475569' },
  payAmount: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  payNote: { fontSize: 11, color: '#b45309', marginTop: 2 },
  payInput: {
    borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 8,
    paddingVertical: 5, fontSize: 14, color: '#0f172a', backgroundColor: '#fff', minWidth: 90,
  },
  listActions: { flexDirection: 'row', width: '100%', justifyContent: 'flex-end' },
  // v40: smaller tab bar — five equal-width slots, ~58pt of bar
  // above the 22pt bottom inset (the app's safe-area convention),
  // and the active tab is a navy pill (radius 11, inset by the
  // slot's side margins) with white bold text instead of the old
  // underline.
  // v41: labels are a uniform 11pt (was 12pt with a 0.75 shrink
  // floor, which made "Pay & Income" render smaller than the
  // other labels). Fit check on a ~430pt-wide phone: slot =
  // (430 − 8 bar padding) / 5 ≈ 84pt, pill ≈ 78pt after the 3pt
  // side margins; "Pay & Income" at 11pt bold ≈ 70pt natural
  // width — it fits the pill at the FULL 11pt, the same size as
  // "Dashboard" / "Bills" / "Expenses" / "Cards", no shrink.
  tabBar: {
    flexDirection: 'row', backgroundColor: '#fff',
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e2e8f0',
    paddingTop: 14, paddingBottom: 22, paddingHorizontal: 4, alignItems: 'center',
  },
  tabBtn: {
    flex: 1, marginHorizontal: 3, paddingVertical: 15, borderRadius: 11,
    alignItems: 'center', justifyContent: 'center',
  },
  tabBtnActive: { backgroundColor: ACCENT },
  tabText: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  tabTextActive: { color: '#fff', fontWeight: '700' },
});
