import { supabase } from './supabase';
import { normalizeState } from './store';
import type { AppState } from './types';

/**
 * Cloud sync for Budget Tracker (v8).
 *
 * The whole budget state is stored as one JSON row per user in the
 * `budget_states` table of the SAME Supabase project the Harmony app
 * uses (see supabase_budget_states.sql at the project root). That SQL
 * has to be run once in the Supabase dashboard; until then every call
 * below fails with a "table missing" error, which the app treats as a
 * friendly "needs a one-time setup" status — local data is never lost
 * and the app keeps working fully offline / signed out.
 */

export type SyncStatus = 'signedout' | 'syncing' | 'synced' | 'setup' | 'failed';

// v14: no sync-status text is shown in the UI anymore (the user asked
// for the Harmony-style name + sign-in/out block with no "Account" /
// "Synced" wording). The status is only used internally, plus two
// plain warning lines in App.tsx for the failed/setup states. The old
// SYNC_STATUS_TEXT map was removed so its strings cannot reach the
// bundle.

/** True when the error means the budget_states table does not exist yet. */
export function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  if (code === '42P01' || code === 'PGRST205') return true;
  const text = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
  return text.includes('budget_states')
    && /(does not exist|not exist|could not find|schema cache)/i.test(text);
}

export interface CloudFetch {
  /** The cloud state, or null when the user has no row yet. */
  state: AppState | null;
  missingTable: boolean;
  error: any;
}

export async function fetchCloudState(userId: string): Promise<CloudFetch> {
  const { data, error } = await supabase
    .from('budget_states')
    .select('state')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return { state: null, missingTable: isMissingTableError(error), error };
  if (!data) return { state: null, missingTable: false, error: null };
  return { state: normalizeState((data as any).state), missingTable: false, error: null };
}

export interface CloudPush {
  ok: boolean;
  missingTable: boolean;
  error: any;
}

export async function pushCloudState(userId: string, state: AppState): Promise<CloudPush> {
  const { error } = await supabase
    .from('budget_states')
    .upsert(
      { user_id: userId, state, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    );
  if (error) return { ok: false, missingTable: isMissingTableError(error), error };
  return { ok: true, missingTable: false, error: null };
}
