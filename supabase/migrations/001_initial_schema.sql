-- Solo Levelling: per-user game state with Row Level Security
-- Run this in the Supabase SQL Editor (or via CLI) on a new project.

-- Profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  total_xp integer not null default 0,
  stat_xp jsonb not null default '{"discipline":0,"intelligence":0,"vitality":0,"social":0,"creativity":0}'::jsonb,
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(split_part(coalesce(new.email, ''), '@', 1), 'Player')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Quests
create table if not exists public.quests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text not null default '',
  kind text not null check (kind in ('daily', 'weekly', 'side')),
  stat text not null check (stat in ('discipline', 'intelligence', 'vitality', 'social', 'creativity')),
  xp integer not null check (xp > 0),
  penalty_xp integer not null default 0,
  completions text[] not null default '{}',
  misses text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists quests_user_id_idx on public.quests (user_id);

alter table public.quests enable row level security;

create policy "quests_select_own"
  on public.quests for select
  using (auth.uid() = user_id);

create policy "quests_insert_own"
  on public.quests for insert
  with check (auth.uid() = user_id);

create policy "quests_update_own"
  on public.quests for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "quests_delete_own"
  on public.quests for delete
  using (auth.uid() = user_id);

-- Penalties
create table if not exists public.penalties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  created_on date not null,
  resolved boolean not null default false,
  resolved_on date,
  created_at timestamptz not null default now()
);

create index if not exists penalties_user_id_idx on public.penalties (user_id);

alter table public.penalties enable row level security;

create policy "penalties_select_own"
  on public.penalties for select
  using (auth.uid() = user_id);

create policy "penalties_insert_own"
  on public.penalties for insert
  with check (auth.uid() = user_id);

create policy "penalties_update_own"
  on public.penalties for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "penalties_delete_own"
  on public.penalties for delete
  using (auth.uid() = user_id);

-- Activity log
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now()
);

create index if not exists activity_logs_user_created_idx
  on public.activity_logs (user_id, created_at desc);

alter table public.activity_logs enable row level security;

create policy "activity_logs_select_own"
  on public.activity_logs for select
  using (auth.uid() = user_id);

create policy "activity_logs_insert_own"
  on public.activity_logs for insert
  with check (auth.uid() = user_id);

create policy "activity_logs_delete_own"
  on public.activity_logs for delete
  using (auth.uid() = user_id);
