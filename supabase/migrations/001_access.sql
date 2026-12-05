-- Family access list + usage log. No health data is ever stored in this database.

create table public.allowed_emails (
  email        text primary key check (email = lower(email)),
  display_name text,
  is_admin     boolean not null default false,
  added_at     timestamptz not null default now()
);
alter table public.allowed_emails enable row level security;

create table public.usage_log (
  id         bigint generated always as identity primary key,
  email      text not null,
  created_at timestamptz not null default now()
);
create index usage_log_email_time on public.usage_log (email, created_at);
alter table public.usage_log enable row level security;

-- Helper: is the signed-in user an admin? (security definer avoids policy recursion)
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_emails
    where email = lower(coalesce(auth.jwt() ->> 'email', '')) and is_admin
  );
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- allowed_emails: everyone can see their own row; admins manage the list.
create policy "own row or admin can read" on public.allowed_emails
  for select to authenticated
  using (email = lower(auth.jwt() ->> 'email') or (select public.is_admin()));
create policy "admins add" on public.allowed_emails
  for insert to authenticated with check ((select public.is_admin()));
create policy "admins update" on public.allowed_emails
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins remove others" on public.allowed_emails
  for delete to authenticated using ((select public.is_admin()) and email <> lower(auth.jwt() ->> 'email'));

-- usage_log: users record and see their own usage; admins see everyone's. No updates or deletes.
create policy "read own usage or admin" on public.usage_log
  for select to authenticated
  using (email = lower(auth.jwt() ->> 'email') or (select public.is_admin()));
create policy "log own usage if allowed" on public.usage_log
  for insert to authenticated
  with check (
    email = lower(auth.jwt() ->> 'email')
    and exists (select 1 from public.allowed_emails a where a.email = lower(auth.jwt() ->> 'email'))
  );

revoke all on public.allowed_emails, public.usage_log from anon;

-- 002: move is_admin() out of the public API (applied as migration move_is_admin_to_private_schema)
-- create schema private; private.is_admin() with the same body; policies now call private.is_admin();
-- public.is_admin() dropped.

-- 003: newer Supabase projects don't auto-grant table access to signed-in users. RLS still restricts rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.allowed_emails to authenticated;
grant select, insert on public.usage_log to authenticated;
grant usage, select on all sequences in schema public to authenticated;
