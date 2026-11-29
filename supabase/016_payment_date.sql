-- =====================================================================
-- StockPilot – 016: choose the date of a payment (Receive / Pay window)
-- Run once in Supabase SQL Editor. Safe to run again.
-- p.paid_on = 'YYYY-MM-DD' (optional, default today; not in the future)
-- =====================================================================

create or replace function public.record_payment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := p->>'kind';
  v_amount numeric := (p->>'amount')::numeric;
  v_left numeric; v_bill bigint := nullif(p->>'bill_id', '')::bigint;
  v_party bigint := nullif(p->>'party_id', '')::bigint;
  v_mode text := coalesce(nullif(p->>'mode', ''), 'Cash');
  v_note text := nullif(p->>'note', '');
  v_me text := (select full_name from profiles where id = auth.uid());
  b record; v_take numeric; v_pid bigint; v_out jsonb := '[]'; v_due numeric;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_date date := coalesce(nullif(p->>'paid_on', '')::date, v_today);
  v_at timestamptz;
begin
  if v_kind not in ('sale', 'purchase') then raise exception 'kind must be sale or purchase'; end if;
  if v_kind = 'sale' and not public.is_staff() then raise exception 'Not allowed'; end if;
  if v_kind = 'purchase' and not public.is_manager() then raise exception 'Only Admin / Co-admin can pay suppliers'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Amount must be more than 0'; end if;
  if v_mode = 'Credit' then raise exception 'Choose how the money was paid (Cash, UPI…)'; end if;
  if v_bill is null and v_party is null then raise exception 'Choose a bill or a customer / supplier'; end if;
  if v_date > v_today then raise exception 'The payment date can''t be in the future'; end if;
  if v_date < v_today - 3650 then raise exception 'Check the payment date'; end if;
  -- payment dated on the chosen day (time of day = now, so the order of entries is kept)
  v_at := case when v_date = v_today then now()
               else (v_date + (now() at time zone 'Asia/Kolkata')::time) at time zone 'Asia/Kolkata' end;

  if v_kind = 'sale' then
    select coalesce(sum(due_amount), 0) into v_due from sales
      where due_amount > 0 and (id = v_bill or (v_bill is null and customer_id = v_party));
  else
    select coalesce(sum(due_amount), 0) into v_due from purchases
      where due_amount > 0 and (id = v_bill or (v_bill is null and supplier_id = v_party));
  end if;
  if v_due = 0 then raise exception 'Nothing is due'; end if;
  if v_amount > v_due then raise exception 'Amount is more than the balance due (₹%)', v_due; end if;

  v_left := v_amount;
  if v_kind = 'sale' then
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
  else
    for b in select id, supplier_id, supplier as pname, due_amount from purchases
             where due_amount > 0 and (id = v_bill or (v_bill is null and supplier_id = v_party))
             order by created_at, id for update loop
      exit when v_left <= 0;
      v_take := least(v_left, b.due_amount);
      insert into payments (direction, purchase_id, supplier_id, party_name, amount, mode, note, created_by, created_by_name, created_at)
      values ('out', b.id, b.supplier_id, b.pname, v_take, v_mode, v_note, auth.uid(), v_me, v_at) returning id into v_pid;
      v_out := v_out || jsonb_build_object('bill_id', b.id, 'amount', v_take, 'payment_id', v_pid);
      v_left := v_left - v_take;
    end loop;
  end if;
  return v_out;
end $$;
