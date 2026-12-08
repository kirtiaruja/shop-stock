-- =====================================================================
-- StockPilot – 022: pay a supplier any amount ("on account")
-- Run once in Supabase SQL Editor (after 021). Safe to run again.
-- Choose "Run without RLS" if asked (no new tables).
--
-- Before: a payment to a supplier had to be against a bill and no more than the dues.
-- Now:
--   * Payment out = any amount to a supplier. It is kept on the supplier's account,
--     not on one bill, and settles their purchases oldest first, automatically.
--   * Paying more than the dues is allowed: the extra is an ADVANCE, used up by the
--     next purchases from that supplier.
--   * You can pay a supplier who has no dues (advance).
--   * Paying against one purchase still works (that purchase is settled first).
--   * Deleting a purchase / opening balance no longer deletes the supplier's payments —
--     they stay on the account and move to the other purchases (or become an advance).
--     Only money paid together with that purchase ("Paid at purchase") is removed with it.
-- Customers (Payment in) work as before.
-- =====================================================================

-- 1. a supplier payment may be on the account (no purchase), and survives deleting the purchase
alter table public.payments drop constraint if exists payment_has_one_bill;
alter table public.payments drop constraint if exists payment_has_bill_or_party;
alter table public.payments add constraint payment_has_bill_or_party check (
  (direction = 'in'  and sale_id is not null and purchase_id is null) or
  (direction = 'out' and sale_id is null and (purchase_id is not null or supplier_id is not null)));
alter table public.payments drop constraint if exists payments_purchase_id_fkey;
alter table public.payments add constraint payments_purchase_id_fkey
  foreign key (purchase_id) references public.purchases(id) on delete set null;
create index if not exists payments_supplier_idx on public.payments (supplier_id) where direction = 'out';

-- every supplier payment carries the supplier of its purchase
update public.payments p set supplier_id = pu.supplier_id
  from public.purchases pu
  where p.purchase_id = pu.id and pu.supplier_id is not null and p.supplier_id is distinct from pu.supplier_id;

-- 2. share a supplier's payments over their purchases:
--    a purchase's own payments go to it first (up to its total); everything else
--    (account payments + any extra) fills the purchases oldest first; what is left is an advance.
create or replace function public._alloc_supplier(p_sup bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_pool numeric; b record; v_paid numeric;
begin
  if p_sup is null then return; end if;
  select coalesce(sum(amount), 0) into v_pool from payments
    where direction = 'out' and supplier_id = p_sup and purchase_id is null;
  v_pool := v_pool + coalesce((
    select sum(greatest(l.s - pu.total, 0))
    from (select purchase_id, sum(amount) s from payments where purchase_id is not null group by purchase_id) l
    join purchases pu on pu.id = l.purchase_id where pu.supplier_id = p_sup), 0);
  for b in select pu.id, pu.total, pu.paid_amount,
                  least(coalesce((select sum(amount) from payments where purchase_id = pu.id), 0), pu.total) as own
           from purchases pu where pu.supplier_id = p_sup order by pu.created_at, pu.id loop
    v_paid := b.own + least(v_pool, greatest(b.total - b.own, 0));
    v_pool := v_pool - (v_paid - b.own);
    if v_paid is distinct from b.paid_amount then
      update purchases set paid_amount = v_paid where id = b.id;
    end if;
  end loop;
end $$;
revoke all on function public._alloc_supplier(bigint) from public, anon, authenticated;

-- 3. keep paid amounts right whenever payments change …
create or replace function public.sync_paid_amount() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  -- customers' bills: as before (each payment belongs to one bill)
  for r in select * from (values (new.sale_id), (old.sale_id)) v(id) where id is not null loop
    update sales set paid_amount = coalesce((select sum(amount) from payments where sale_id = r.id), 0) where id = r.id;
  end loop;
  -- suppliers: share their payments again
  for r in select distinct x from (values
             (new.supplier_id), (old.supplier_id),
             ((select supplier_id from purchases where id = new.purchase_id)),
             ((select supplier_id from purchases where id = old.purchase_id))) v(x)
           where x is not null loop
    perform public._alloc_supplier(r.x);
  end loop;
  -- purchases with no supplier: only their own payments
  for r in select id from purchases where supplier_id is null and id in (new.purchase_id, old.purchase_id) loop
    update purchases set paid_amount = coalesce((select sum(amount) from payments where purchase_id = r.id), 0) where id = r.id;
  end loop;
  return null;
end $$;
drop trigger if exists payments_sync on public.payments;
create trigger payments_sync after insert or update or delete on public.payments
  for each row execute function public.sync_paid_amount();

-- … and when a purchase is added, deleted, changes total / supplier / date
create or replace function public.purchases_realloc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' then perform public._alloc_supplier(new.supplier_id); end if;
  if tg_op = 'DELETE' or old.supplier_id is distinct from new.supplier_id then perform public._alloc_supplier(old.supplier_id); end if;
  return null;
end $$;
drop trigger if exists purchases_realloc on public.purchases;
create trigger purchases_realloc after insert or delete or update of total, supplier_id, created_at on public.purchases
  for each row execute function public.purchases_realloc();

-- 4. record a payment: suppliers — any amount, on account (or against one purchase)
create or replace function public.record_payment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := p->>'kind';
  v_amount numeric := round((p->>'amount')::numeric, 2);
  v_left numeric; v_bill bigint := nullif(p->>'bill_id', '')::bigint;
  v_party bigint := nullif(p->>'party_id', '')::bigint;
  v_mode text := coalesce(nullif(p->>'mode', ''), 'Cash');
  v_note text := nullif(p->>'note', '');
  v_me text := (select full_name from profiles where id = auth.uid());
  b record; v_take numeric; v_pid bigint; v_out jsonb := '[]'; v_due numeric;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_date date := coalesce(nullif(p->>'paid_on', '')::date, v_today);
  v_at timestamptz; v_sname text;
begin
  if v_kind not in ('sale', 'purchase') then raise exception 'kind must be sale or purchase'; end if;
  if v_kind = 'sale' and not public.is_staff() then raise exception 'Not allowed'; end if;
  if v_kind = 'purchase' and not public.is_manager() then raise exception 'Only Admin / Co-admin can pay suppliers'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Amount must be more than 0'; end if;
  if v_mode = 'Credit' then raise exception 'Choose how the money was paid (Cash, UPI…)'; end if;
  if v_bill is null and v_party is null then raise exception 'Choose a bill or a customer / supplier'; end if;
  if v_date > v_today then raise exception 'The payment date can''t be in the future'; end if;
  if v_date < v_today - 3650 then raise exception 'Check the payment date'; end if;
  v_at := case when v_date = v_today then now()
               else (v_date + (now() at time zone 'Asia/Kolkata')::time) at time zone 'Asia/Kolkata' end;

  if v_kind = 'purchase' then
    if v_bill is not null then
      select id, supplier_id, supplier, due_amount into b from purchases where id = v_bill for update;
      if not found then raise exception 'Purchase #% not found', v_bill; end if;
      -- a purchase with no supplier can't take more than its balance
      if b.supplier_id is null and v_amount > b.due_amount then
        raise exception 'Amount is more than the balance due (₹%)', b.due_amount;
      end if;
      insert into payments (direction, purchase_id, supplier_id, party_name, amount, mode, note, created_by, created_by_name, created_at)
      values ('out', b.id, b.supplier_id, b.supplier, v_amount, v_mode, v_note, auth.uid(), v_me, v_at) returning id into v_pid;
      return jsonb_build_array(jsonb_build_object('bill_id', b.id, 'amount', v_amount, 'payment_id', v_pid));
    end if;
    select name into v_sname from suppliers where id = v_party;
    if not found then raise exception 'Supplier not found'; end if;
    insert into payments (direction, supplier_id, party_name, amount, mode, note, created_by, created_by_name, created_at)
    values ('out', v_party, v_sname, v_amount, v_mode, v_note, auth.uid(), v_me, v_at) returning id into v_pid;
    return jsonb_build_array(jsonb_build_object('bill_id', null, 'amount', v_amount, 'payment_id', v_pid));
  end if;

  -- customers: as before — against their bills, oldest first, up to what is due
  select coalesce(sum(due_amount), 0) into v_due from sales
    where due_amount > 0 and (id = v_bill or (v_bill is null and customer_id = v_party));
  if v_due = 0 then raise exception 'Nothing is due'; end if;
  if v_amount > v_due then raise exception 'Amount is more than the balance due (₹%)', v_due; end if;
  v_left := v_amount;
  for b in select id, customer_id, customer_name as pname, due_amount from sales
           where due_amount > 0 and (id = v_bill or (v_bill is null and customer_id = v_party))
           order by created_at, id for update loop
    exit when v_left <= 0;
    v_take := least(v_left, b.due_amount);
    insert into payments (direction, sale_id, customer_id, party_name, amount, mode, note, created_by, created_by_name, created_at)
    values ('in', b.id, b.customer_id, b.pname, v_take, v_mode, v_note, auth.uid(), v_me, v_at) returning id into v_pid;
    v_out := v_out || jsonb_build_object('bill_id', b.id, 'amount', v_take, 'payment_id', v_pid);
    v_left := v_left - v_take;
  end loop;
  return v_out;
end $$;

-- 5. balances: a supplier's balance = all their purchases − all payments to them
--    (negative = advance paid). Suppliers with nothing to pay and no advance are left out.
create or replace function public.party_balances(p_kind text)
returns table (party_id bigint, name text, contact text, bills bigint, total numeric, paid numeric, due numeric, oldest timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_kind = 'sale' then
    if not public.is_staff() then raise exception 'Not allowed'; end if;
    return query
      select c.id, c.name, c.contact, count(s.id), sum(s.total), sum(s.paid_amount), sum(s.due_amount), min(s.created_at)
      from sales s join customers c on c.id = s.customer_id
      where s.due_amount > 0 group by c.id order by sum(s.due_amount) desc;
  elsif p_kind = 'purchase' then
    if not public.is_manager() then raise exception 'Not allowed'; end if;
    return query
      select x.id, x.name, x.contact, b.n, b.t, coalesce(pay.s, 0), b.t - coalesce(pay.s, 0), b.oldest
      from suppliers x
      cross join lateral (select count(*) filter (where pu.due_amount > 0) as n, coalesce(sum(pu.total), 0) as t,
                                 min(pu.created_at) filter (where pu.due_amount > 0) as oldest
                          from purchases pu where pu.supplier_id = x.id) b
      left join lateral (select sum(amount) as s from payments where direction = 'out' and supplier_id = x.id) pay on true
      where b.t - coalesce(pay.s, 0) <> 0
      order by b.t - coalesce(pay.s, 0) desc;
  else
    raise exception 'kind must be sale or purchase';
  end if;
end $$;

-- 6. delete a purchase: stock goes back; money paid together with it goes too,
--    later payments to the supplier stay on their account
create or replace function public.delete_purchase(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('stockpilot.src', 'bill', true);
  if not public.is_manager() then raise exception 'Only Admin or Co-admin can delete purchases'; end if;
  update products pr set stock = pr.stock - pi.qty, updated_at = now()
    from purchase_items pi where pi.purchase_id = p_id and pi.product_id = pr.id;
  delete from payments where purchase_id = p_id
    and (supplier_id is null or note like 'Paid at purchase%' or note like 'Paid when purchase was edited%' or note = 'Opening entry');
  delete from purchases where id = p_id;
end $$;

-- 7. edit a purchase: "paid" counts supplier account money too
create or replace function public.update_purchase(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  o record; v_total numeric; v_paid_before numeric; v_extra numeric; v_shown numeric; v_want numeric;
  v_mode text := coalesce(nullif(p->>'payment_mode', ''), 'Cash');
  v_sup bigint := nullif(p->>'supplier_id', '')::bigint;
  v_sname text := nullif(p->>'supplier', '');
  v_me text := (select full_name from profiles where id = auth.uid());
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_date date;
  v_at timestamptz;
begin
  perform set_config('stockpilot.src', 'bill', true);
  if not public.is_manager() then raise exception 'Only Admin / Co-admin can edit purchases'; end if;
  select * into o from purchases where id = p_id for update;
  if not found then raise exception 'Purchase #% not found', p_id; end if;
  v_date := coalesce(nullif(p->>'bill_date', '')::date, o.bill_date, (o.created_at at time zone 'Asia/Kolkata')::date);
  if v_date > v_today then raise exception 'The bill date can''t be in the future'; end if;
  if v_date < v_today - 3650 then raise exception 'Check the bill date'; end if;
  if v_sup is not null then select name into v_sname from suppliers where id = v_sup; end if;
  -- keep the original time of day, move it to the (new) bill date
  v_at := (v_date + (o.created_at at time zone 'Asia/Kolkata')::time) at time zone 'Asia/Kolkata';

  -- take the old items back out of stock, then replace them
  update products pr set stock = pr.stock - pi.qty, updated_at = now()
    from purchase_items pi where pi.purchase_id = p_id and pi.product_id = pr.id;
  delete from purchase_items where purchase_id = p_id;

  update purchases set supplier_id = v_sup, supplier = v_sname, invoice_no = nullif(p->>'invoice_no', ''),
    note = nullif(p->>'note', ''), bill_date = v_date, created_at = v_at,
    edited_at = now(), edited_by_name = v_me
  where id = p_id;

  v_total := (public._purchase_fill(p_id, p)->>'total')::numeric;

  v_paid_before := coalesce((select sum(amount) from payments where purchase_id = p_id), 0);
  -- new total is less than what was paid with this purchase (items returned): the difference is given back —
  -- the latest payments made with this purchase are reduced (or removed) by that amount
  if v_total < v_paid_before then
    perform public._give_back('purchase_id', p_id, v_paid_before - v_total);
    v_paid_before := v_total;
  end if;
  -- what the purchase showed as paid before editing (its own payments + supplier account money)
  v_shown := least(coalesce(o.paid_amount, 0), v_total);
  -- p.paid_total (edit screen) = how much should show as paid on this purchase in all.
  -- More than before → the difference is added as a payment now; less → its own latest payments are reduced.
  if p ? 'paid_total' then
    v_want := round(coalesce(nullif(p->>'paid_total', '')::numeric, 0), 2);
    if v_want < 0 or v_want > v_total then raise exception 'Amount paid must be between 0 and the purchase total'; end if;
    v_extra := 0;
    if v_want < v_shown then
      perform public._give_back('purchase_id', p_id, least(v_shown - v_want, v_paid_before));
      v_paid_before := v_paid_before - least(v_shown - v_want, v_paid_before);
    else
      v_extra := v_want - v_shown;
    end if;
    -- fully paid in one payment: its mode follows the mode chosen on the edit screen
    if v_mode <> 'Credit' and (select count(*) from payments where purchase_id = p_id) = 1 and v_extra = 0 then
      update payments set mode = v_mode where purchase_id = p_id;
    end if;
  else
    v_extra := coalesce((nullif(p->>'paid_amount', ''))::numeric, 0);
  end if;
  if v_extra < 0 then raise exception 'Amount paid can''t be less than 0'; end if;
  if v_sup is null then
    -- no supplier: the purchase must be paid in full, by its own payments
    if v_paid_before + v_extra > v_total then raise exception 'Amount paid now is more than the balance'; end if;
    if v_paid_before + v_extra < v_total then raise exception 'Select a supplier — this purchase now has a balance due'; end if;
  end if;

  update payments set supplier_id = v_sup, party_name = v_sname where purchase_id = p_id;
  if v_extra > 0 then
    insert into payments (direction, purchase_id, supplier_id, party_name, amount, mode, note, created_by, created_by_name)
    values ('out', p_id, v_sup, v_sname, v_extra, case when v_mode = 'Credit' then 'Cash' else v_mode end,
            'Paid when purchase was edited', auth.uid(), v_me);
  end if;

  update purchases pu set payment_mode = case when pu.paid_amount < pu.total then 'Credit'
                                              when o.payment_mode = 'Credit' or v_extra > 0 or p ? 'paid_total' then v_mode else o.payment_mode end
  where pu.id = p_id;
  return p_id;
end $$;

-- 8. work out every supplier's purchases once now
do $$ declare r record; begin
  for r in select id from public.suppliers loop perform public._alloc_supplier(r.id); end loop;
end $$;
