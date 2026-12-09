-- =====================================================================
-- StockPilot – 023: Usage & balance page
-- Run once in Supabase SQL Editor (after 022). Safe to run again.
-- Choose "Run and enable RLS" or "Run without RLS" — RLS is turned on below either way.
--
-- * wa_wallet: money added to WhatsApp (Meta prepaid) and balance checks, so the app
--   can show the balance left. Meta has no API to read the balance itself.
-- * app_usage(): database size and this month's WhatsApp bills, for the free-plan limits.
-- =====================================================================

create table if not exists public.wa_wallet (
  id              bigint generated always as identity primary key,
  kind            text not null check (kind in ('topup', 'balance')),  -- money added / balance seen in Meta
  amount          numeric(12,2) not null check (amount >= 0),
  at              timestamptz not null default now(),
  note            text,
  created_by      uuid references auth.users default auth.uid()
);
alter table public.wa_wallet enable row level security;
drop policy if exists wa_wallet_admin_read on public.wa_wallet;
create policy wa_wallet_admin_read on public.wa_wallet for select to authenticated using (public.is_admin());
drop policy if exists wa_wallet_admin_add on public.wa_wallet;
create policy wa_wallet_admin_add on public.wa_wallet for insert to authenticated with check (public.is_admin());
drop policy if exists wa_wallet_admin_delete on public.wa_wallet;
create policy wa_wallet_admin_delete on public.wa_wallet for delete to authenticated using (public.is_admin());
grant select, insert, delete on public.wa_wallet to authenticated;

create or replace function public.app_usage() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  if not public.is_admin() then raise exception 'Only Admin can see usage'; end if;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'tables', (select coalesce(jsonb_agg(t), '[]') from (
                 select c.relname as name, pg_total_relation_size(c.oid) as bytes, greatest(c.reltuples, 0)::bigint as rows
                 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relkind = 'r'
                 order by pg_total_relation_size(c.oid) desc limit 6) t),
    'users', (select count(*) from auth.users),
    'month_start', v_month,
    'wa_month', (select count(*) from whatsapp_messages where created_at >= v_month and status <> 'failed'),
    'wa_month_failed', (select count(*) from whatsapp_messages where created_at >= v_month and status = 'failed')
  );
end $$;
revoke all on function public.app_usage() from public, anon;
grant execute on function public.app_usage() to authenticated;
