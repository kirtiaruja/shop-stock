-- =====================================================================
-- StockPilot – 015: change paid / unpaid when editing a bill or purchase
-- Run AFTER 012. Safe to run again.
-- The edit screen now sends paid_total = how much is paid on the bill in all
-- (Paid now = the whole total, Credit = the amount typed, can be 0).
-- =====================================================================

create or replace function public.update_sale(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  s record; v_sub numeric; v_disc numeric := coalesce((p->>'discount')::numeric, 0);
  v_total numeric; v_paid_before numeric; v_extra numeric;
  v_mode text := coalesce(nullif(p->>'payment_mode', ''), 'Cash');
  v_cust bigint := nullif(p->>'customer_id', '')::bigint;
  v_cname text := nullif(p->>'customer_name', '');
  v_me text := (select full_name from profiles where id = auth.uid());
begin
  perform set_config('stockpilot.src', 'bill', true);
  if not public.is_manager() then raise exception 'Only Admin / Co-admin can edit bills'; end if;
  select * into s from sales where id = p_id for update;
  if not found then raise exception 'Bill #% not found', p_id; end if;
  if v_cust is not null then select name into v_cname from customers where id = v_cust; end if;

  -- put the old items back in stock, then replace them
  update products pr set stock = pr.stock + si.qty, updated_at = now()
    from sale_items si where si.sale_id = p_id and si.product_id = pr.id;
  delete from sale_items where sale_id = p_id;
  v_sub := public._sale_fill(p_id, p);

  if v_disc < 0 or v_disc > v_sub then raise exception 'Discount must be between 0 and the bill amount'; end if;
  v_total := v_sub - v_disc;
  v_paid_before := coalesce((select sum(amount) from payments where sale_id = p_id), 0);
  -- new total is less than what was paid (items returned): the difference is given back —
  -- the latest payments on this bill are reduced (or removed) by that amount
  if v_total < v_paid_before then
    perform public._give_back('sale_id', p_id, v_paid_before - v_total);
    v_paid_before := v_total;
  end if;
  -- p.paid_total (edit screen) = how much should be paid on this bill in all.
  -- More than before → the difference is added as a payment now; less → the latest payments are reduced.
  if p ? 'paid_total' then
    v_extra := round(coalesce(nullif(p->>'paid_total', '')::numeric, 0), 2);
    if v_extra < 0 or v_extra > v_total then raise exception 'Amount paid must be between 0 and the bill total'; end if;
    if v_extra < v_paid_before then
      perform public._give_back('sale_id', p_id, v_paid_before - v_extra);
      v_paid_before := v_extra;
    end if;
    v_extra := v_extra - v_paid_before;
    -- fully paid in one payment: its mode follows the mode chosen on the edit screen
    if v_mode <> 'Credit' and (select count(*) from payments where sale_id = p_id) = 1 and v_extra = 0 then
      update payments set mode = v_mode where sale_id = p_id;
    end if;
  else
    v_extra := coalesce((nullif(p->>'paid_amount', ''))::numeric, 0);
  end if;
  if v_extra < 0 or v_paid_before + v_extra > v_total then raise exception 'Amount paid now is more than the balance'; end if;
  if v_paid_before + v_extra < v_total and v_cust is null then
    raise exception 'Select a customer — this bill now has a balance due';
  end if;

  -- payments already on the bill follow the new customer
  update payments set customer_id = v_cust, party_name = v_cname where sale_id = p_id;
  if v_extra > 0 then
    insert into payments (direction, sale_id, customer_id, party_name, amount, mode, note, created_by, created_by_name)
    values ('in', p_id, v_cust, v_cname, v_extra, case when v_mode = 'Credit' then 'Cash' else v_mode end,
            'Paid when bill was edited', auth.uid(), v_me);
  end if;

  update sales set customer_id = v_cust, customer_name = v_cname, discount = v_disc, note = nullif(p->>'note', ''),
    subtotal = v_sub, total = v_total,
    payment_mode = case when v_paid_before + v_extra < v_total then 'Credit'
                        when s.payment_mode = 'Credit' or v_extra > 0 or p ? 'paid_total' then v_mode else s.payment_mode end,
    edited_at = now(), edited_by_name = v_me
  where id = p_id;
  return p_id;
end $$;

create or replace function public.update_purchase(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  o record; v_total numeric; v_paid_before numeric; v_extra numeric;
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
  -- new total is less than what was paid (items returned): the difference is given back —
  -- the latest payments on this purchase are reduced (or removed) by that amount
  if v_total < v_paid_before then
    perform public._give_back('purchase_id', p_id, v_paid_before - v_total);
    v_paid_before := v_total;
  end if;
  -- p.paid_total (edit screen) = how much should be paid on this purchase in all.
  -- More than before → the difference is added as a payment now; less → the latest payments are reduced.
  if p ? 'paid_total' then
    v_extra := round(coalesce(nullif(p->>'paid_total', '')::numeric, 0), 2);
    if v_extra < 0 or v_extra > v_total then raise exception 'Amount paid must be between 0 and the purchase total'; end if;
    if v_extra < v_paid_before then
      perform public._give_back('purchase_id', p_id, v_paid_before - v_extra);
      v_paid_before := v_extra;
    end if;
    v_extra := v_extra - v_paid_before;
    -- fully paid in one payment: its mode follows the mode chosen on the edit screen
    if v_mode <> 'Credit' and (select count(*) from payments where purchase_id = p_id) = 1 and v_extra = 0 then
      update payments set mode = v_mode where purchase_id = p_id;
    end if;
  else
    v_extra := coalesce((nullif(p->>'paid_amount', ''))::numeric, 0);
  end if;
  if v_extra < 0 or v_paid_before + v_extra > v_total then raise exception 'Amount paid now is more than the balance'; end if;
  if v_paid_before + v_extra < v_total and v_sup is null then
    raise exception 'Select a supplier — this purchase now has a balance due';
  end if;

  update payments set supplier_id = v_sup, party_name = v_sname where purchase_id = p_id;
  if v_extra > 0 then
    insert into payments (direction, purchase_id, supplier_id, party_name, amount, mode, note, created_by, created_by_name)
    values ('out', p_id, v_sup, v_sname, v_extra, case when v_mode = 'Credit' then 'Cash' else v_mode end,
            'Paid when purchase was edited', auth.uid(), v_me);
  end if;

  update purchases set payment_mode = case when v_paid_before + v_extra < v_total then 'Credit'
                                           when o.payment_mode = 'Credit' or v_extra > 0 or p ? 'paid_total' then v_mode else o.payment_mode end
  where id = p_id;
  return p_id;
end $$;
