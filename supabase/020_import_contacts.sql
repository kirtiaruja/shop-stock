-- =====================================================================
-- StockPilot – 020: import Vyapar parties that have no dues (name + mobile only)
-- Run in Supabase SQL Editor. Safe to run again.
--
-- Dues → Import opening balances already brings in every party WITH a balance (name, mobile, amount).
-- This adds the rest of the Party Report as customers, so their mobile is ready for WhatsApp bills.
-- A name already in Customers or Suppliers is not added twice; a missing mobile is filled in.
-- =====================================================================

create or replace function public.import_party_contacts(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_name text; v_phone text; v_id bigint;
  n_new int := 0; n_phone int := 0; n_skip int := 0;
begin
  if not public.is_manager() then raise exception 'Not allowed'; end if;

  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    v_name := nullif(btrim(r->>'name'), '');
    continue when v_name is null;
    v_phone := nullif(regexp_replace(coalesce(r->>'phone', ''), '[^0-9+]', '', 'g'), '');

    select id into v_id from customers where lower(btrim(name)) = lower(v_name) order by id limit 1;
    if v_id is not null then
      if v_phone is not null then
        update customers set contact = v_phone where id = v_id and nullif(btrim(contact), '') is null;
        if found then n_phone := n_phone + 1; else n_skip := n_skip + 1; end if;
      else
        n_skip := n_skip + 1;
      end if;
    elsif exists (select 1 from suppliers where lower(btrim(name)) = lower(v_name)) then
      -- a supplier, not a customer: just fill in their mobile if missing
      if v_phone is not null then
        update suppliers set contact = v_phone where lower(btrim(name)) = lower(v_name) and nullif(btrim(contact), '') is null;
      end if;
      n_skip := n_skip + 1;
    else
      insert into customers (name, contact) values (v_name, v_phone);
      n_new := n_new + 1;
    end if;
    v_id := null;
  end loop;

  return jsonb_build_object('added', n_new, 'phones_filled', n_phone, 'already_there', n_skip);
end $$;
revoke all on function public.import_party_contacts(jsonb) from public, anon;
grant execute on function public.import_party_contacts(jsonb) to authenticated;
