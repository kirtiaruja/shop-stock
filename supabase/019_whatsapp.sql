-- =====================================================================
-- StockPilot – 019: WhatsApp bills
-- Run in Supabase SQL Editor. Safe to run again.
--
-- • whatsapp_messages: every bill sent on WhatsApp (sent → delivered → read, or failed + why)
-- • whatsapp_inbox:    what customers write back to the bill number (shown in StockPilot)
-- The Supabase functions "whatsapp-send" and "whatsapp-webhook" write to these tables.
-- =====================================================================

create table if not exists public.whatsapp_messages (
  id          bigint generated always as identity primary key,
  sale_id     bigint references public.sales(id) on delete set null,
  phone       text not null,
  wa_id       text unique,                        -- WhatsApp's message id
  status      text not null default 'sent',       -- sent / delivered / read / failed
  error       text,
  sent_by     uuid references auth.users default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists whatsapp_messages_sale_idx on public.whatsapp_messages(sale_id);
alter table public.whatsapp_messages enable row level security;
drop policy if exists "wa messages staff read" on public.whatsapp_messages;
create policy "wa messages staff read" on public.whatsapp_messages for select using (public.is_staff());
revoke all on public.whatsapp_messages from anon;
grant select on public.whatsapp_messages to authenticated;

create table if not exists public.whatsapp_inbox (
  id           bigint generated always as identity primary key,
  wa_id        text unique,
  phone        text not null,
  name         text,
  kind         text not null default 'text',      -- text / image / document / button …
  body         text,
  received_at  timestamptz not null default now(),
  seen         boolean not null default false
);
create index if not exists whatsapp_inbox_time_idx on public.whatsapp_inbox(received_at desc);
alter table public.whatsapp_inbox enable row level security;
drop policy if exists "wa inbox staff read" on public.whatsapp_inbox;
create policy "wa inbox staff read" on public.whatsapp_inbox for select using (public.is_staff());
revoke all on public.whatsapp_inbox from anon;
grant select on public.whatsapp_inbox to authenticated;

-- mark replies as seen (staff)
create or replace function public.whatsapp_inbox_seen(p_ids bigint[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  update whatsapp_inbox set seen = true where id = any(p_ids);
end $$;
revoke all on function public.whatsapp_inbox_seen(bigint[]) from public, anon;
grant execute on function public.whatsapp_inbox_seen(bigint[]) to authenticated;
