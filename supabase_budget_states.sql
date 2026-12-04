-- Budget Tracker — cloud sync table (v8)
-- Run this ONCE in the Supabase dashboard (SQL Editor) for the Harmony
-- project. It creates a SEPARATE table for Budget Tracker data; it does
-- not touch any Harmony table. Until this is run, signing in still works
-- in the app, but cloud sync reports "needs a one-time setup" and all
-- budget data simply stays on the device.
--
-- One row per user: the whole budget state as JSON, exactly as the app
-- keeps it locally in AsyncStorage.

create table if not exists public.budget_states (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.budget_states enable row level security;

-- Each user can only see and change their OWN budget row.
drop policy if exists "budget_states_select_own" on public.budget_states;
create policy "budget_states_select_own" on public.budget_states
  for select using (auth.uid() = user_id);

drop policy if exists "budget_states_insert_own" on public.budget_states;
create policy "budget_states_insert_own" on public.budget_states
  for insert with check (auth.uid() = user_id);

drop policy if exists "budget_states_update_own" on public.budget_states;
create policy "budget_states_update_own" on public.budget_states
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "budget_states_delete_own" on public.budget_states;
create policy "budget_states_delete_own" on public.budget_states
  for delete using (auth.uid() = user_id);
