import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// Same live Supabase project as the Harmony app and website, so the same
// account (email + password) signs in to Budget Tracker and Harmony.
// These are the project's public/publishable client values (copied from
// harmony/mobile/src/supabase.ts) — safe to ship in the app bundle; all
// data access is controlled by Row Level Security in Supabase.
export const SUPABASE_URL = 'https://ndqhfftzumulkydznwgf.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_GaGYEneIKdnCJCTcslESkg_1fL6EP-K';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
