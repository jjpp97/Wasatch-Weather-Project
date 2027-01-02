-- ThickTracks: the Supabase tables and their security rules (row-level security).
-- Paste all of this into Supabase's SQL Editor and press Run, once. It's safe to run again.
--
--   profiles          one row per account; is_admin marks who may publish (set by hand, below)
--   user_items        each person's own ski lines, routes, area names and zones, and saved spot
--                     lists (Forecast Points): one row each, only they can see or change them
--   published_lines   the lines everyone sees   (anyone reads; only admins write)
--   published_zones   the areas everyone sees   (the same)
--
-- Each row keeps a line, route, name or list as the site already stores it (`data`, JSON), under
-- the site's own id for it; `deleted` marks one removed (so other devices learn it's gone), and
-- `updated_ms` is when it was last changed on the device (an older copy never replaces a newer one).

-- Accounts: a profile made by itself for each new account, not an admin
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
-- (no insert or update rules: nobody can change is_admin from the website, themselves included)

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Whether the person asking is an admin (used by the rules below)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = (select auth.uid())), false);
$$;

-- Stamps updated_at on every change
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;

-- Each person's own things (the two-table layout of an earlier draft of this file, never used, goes)
drop table if exists public.user_lines, public.user_zones;
create table if not exists public.user_items (
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  kind text not null,                  -- line, route, name (area names and zones), list, or gone
  data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  updated_ms bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (owner, id),
  constraint user_items_size check (pg_column_size(data) < 300000)
);
create index if not exists user_items_owner_updated on public.user_items (owner, updated_at);

-- A copy older than the one already saved (updated_ms) leaves it as it is; each change is stamped
create or replace function public.user_items_keep_newer() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.updated_ms < old.updated_ms then return old; end if;
  new.updated_at = now();
  return new;
end; $$;
drop trigger if exists user_items_keep_newer on public.user_items;
create trigger user_items_keep_newer before update on public.user_items
  for each row execute function public.user_items_keep_newer();

alter table public.user_items enable row level security;
drop policy if exists "own rows" on public.user_items;
create policy "own rows" on public.user_items for all to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
revoke all on public.user_items from anon;
grant select, insert, update, delete on public.user_items to authenticated;

-- The published ones everyone sees
create table if not exists public.published_lines (
  id text primary key,
  data jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  constraint published_lines_size check (pg_column_size(data) < 300000)
);
create table if not exists public.published_zones (
  id text primary key,
  data jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  constraint published_zones_size check (pg_column_size(data) < 300000)
);

do $$
declare t text;
begin
  foreach t in array array['published_lines', 'published_zones'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
    execute format('create index if not exists %I on public.%I (updated_at)', t || '_updated', t);
  end loop;

  -- Published: anyone (signed in or not) reads; only admins add, change or remove
  foreach t in array array['published_lines', 'published_zones'] loop
    execute format('drop policy if exists "anyone reads" on public.%I', t);
    execute format('create policy "anyone reads" on public.%I for select to anon, authenticated using (true)', t);
    execute format('drop policy if exists "admins write" on public.%I', t);
    execute format('create policy "admins write" on public.%I for insert to authenticated with check ((select public.is_admin()))', t);
    execute format('drop policy if exists "admins change" on public.%I', t);
    execute format('create policy "admins change" on public.%I for update to authenticated
      using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format('drop policy if exists "admins remove" on public.%I', t);
    execute format('create policy "admins remove" on public.%I for delete to authenticated using ((select public.is_admin()))', t);
    execute format('grant select on public.%I to anon, authenticated', t);
    execute format('grant insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

grant select on public.profiles to authenticated;
revoke all on public.profiles from anon;
revoke execute on function public.handle_new_user() from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- MAKING YOURSELF THE ADMIN (a separate step, after your account exists):
-- 1. Authentication > Users > Add user > Create new user: your email and a password,
--    with "Auto Confirm User" ticked.
-- 2. In a new SQL Editor tab, run this with your own email in place of the example:
--
--    update public.profiles set is_admin = true
--    where id = (select id from auth.users where email = 'you@example.com');
--
-- 3. Check it: this should list your email with is_admin = true
--
--    select u.email, p.is_admin from public.profiles p join auth.users u on u.id = p.id;
-- ---------------------------------------------------------------------------
