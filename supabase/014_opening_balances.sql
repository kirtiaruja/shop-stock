-- =====================================================================
-- StockPilot – 014: opening balances (dues carried over from Vyapar)
-- Run after 012. Safe to run again.
--
-- An opening balance is a special entry on the party's account:
--   supplier (you have to pay)  → a purchase marked "Opening balance", no items
--   customer (has to pay you)   → a sale bill marked "Opening balance", no items
-- It changes no stock, is dated at the start of the "as of" day (so payments
-- clear it first) and is left out of the dashboard's sales / purchase totals.
-- Importing again updates the amount instead of adding a second entry.
-- =====================================================================

alter table public.purchases add column if not exists is_opening boolean not null default false;
alter table public.sales     add column if not exists is_opening boolean not null default false;
create unique index if not exists purchases_one_opening on public.purchases (supplier_id) where is_opening;
create unique index if not exists sales_one_opening     on public.sales (customer_id) where is_opening;

-- rows: [{ "name": "...", "phone": "...", "receivable": 0, "payable": 322913 }, ...]
create or replace function public.import_opening_balances(p_rows jsonb, p_as_of date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_name text; v_phone text; v_pay numeric; v_rec numeric;
  v_sup bigint; v_cust bigint; v_id bigint; v_paid numeric;
  v_at timestamptz;
  v_me text := (select full_name from profiles where id = auth.uid());
  n_sup_new int := 0; n_cust_new int := 0; n_pay int := 0; n_rec int := 0; n_upd int := 0;
  t_pay numeric := 0; t_rec numeric := 0;
begin
  perform set_config('stockpilot.src', 'bill', true);
  if not public.is_admin() then raise exception 'Only Admin can import opening balances'; end if;
  if p_as_of is null or p_as_of > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Check the "as of" date'; end if;
  v_at := p_as_of::timestamp at time zone 'Asia/Kolkata';   -- start of that day

  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]')) loop
    v_name  := nullif(btrim(r->>'name'), '');
    continue when v_name is null;
    v_phone := nullif(regexp_replace(coalesce(r->>'phone', ''), '[^0-9+]', '', 'g'), '');
    v_pay := round(coalesce(nullif(r->>'payable', '')::numeric, 0), 2);
    v_rec := round(coalesce(nullif(r->>'receivable', '')::numeric, 0), 2);
    if v_pay < 0 or v_rec < 0 then raise exception 'Negative balance for %', v_name; end if;

    -- ---- supplier: you have to pay
    if v_pay > 0 then
      select id into v_sup from suppliers where lower(btrim(name)) = lower(v_name) order by id limit 1;
      if v_sup is null then
        insert into suppliers (name, contact) values (v_name, v_phone) returning id into v_sup;
        n_sup_new := n_sup_new + 1;
      elsif v_phone is not null then
        update suppliers set contact = coalesce(contact, v_phone) where id = v_sup;
      end if;

      select id, paid_amount into v_id, v_paid from purchases where supplier_id = v_sup and is_opening;
      if v_id is null then
        insert into purchases (supplier_id, supplier, invoice_no, note, payment_mode, created_by, created_by_name,
                               bill_date, created_at, entered_at, subtotal, items_total, total, is_opening)
        values (v_sup, v_name, 'OPENING', 'Opening balance as of ' || to_char(p_as_of, 'DD-Mon-YYYY'), 'Credit',
                auth.uid(), v_me, p_as_of, v_at, now(), v_pay, v_pay, v_pay, true);
      else
        if v_pay < v_paid then
          raise exception '% already paid ₹% against the opening balance — more than the new amount ₹%', v_name, v_paid, v_pay;
        end if;
        update purchases set total = v_pay, subtotal = v_pay, items_total = v_pay, bill_date = p_as_of, created_at = v_at,
          note = 'Opening balance as of ' || to_char(p_as_of, 'DD-Mon-YYYY'), edited_at = now(), edited_by_name = v_me
        where id = v_id;
        n_upd := n_upd + 1;
      end if;
      n_pay := n_pay + 1; t_pay := t_pay + v_pay;
      v_sup := null; v_id := null;
    end if;

    -- ---- customer: has to pay you
    if v_rec > 0 then
      select id into v_cust from customers where lower(btrim(name)) = lower(v_name) order by id limit 1;
      if v_cust is null then
        insert into customers (name, contact) values (v_name, v_phone) returning id into v_cust;
        n_cust_new := n_cust_new + 1;
      elsif v_phone is not null then
        update customers set contact = coalesce(contact, v_phone) where id = v_cust;
      end if;

      select id, paid_amount into v_id, v_paid from sales where customer_id = v_cust and is_opening;
      if v_id is null then
        insert into sales (customer_id, customer_name, discount, payment_mode, note, created_by, created_by_name,
                           created_at, subtotal, total, is_opening)
        values (v_cust, v_name, 0, 'Credit', 'Opening balance as of ' || to_char(p_as_of, 'DD-Mon-YYYY'),
                auth.uid(), v_me, v_at, v_rec, v_rec, true);
      else
        if v_rec < v_paid then
          raise exception '% already paid ₹% against the opening balance — more than the new amount ₹%', v_name, v_paid, v_rec;
        end if;
        update sales set total = v_rec, subtotal = v_rec, created_at = v_at,
          note = 'Opening balance as of ' || to_char(p_as_of, 'DD-Mon-YYYY'), edited_at = now(), edited_by_name = v_me
        where id = v_id;
        n_upd := n_upd + 1;
      end if;
      n_rec := n_rec + 1; t_rec := t_rec + v_rec;
      v_cust := null; v_id := null;
    end if;
  end loop;

  return jsonb_build_object('suppliers', n_pay, 'customers', n_rec, 'to_pay', t_pay, 'to_receive', t_rec,
                            'new_suppliers', n_sup_new, 'new_customers', n_cust_new, 'updated', n_upd);
end $$;
revoke all on function public.import_opening_balances(jsonb, date) from public, anon;
grant execute on function public.import_opening_balances(jsonb, date) to authenticated;

-- an opening balance has no items: adding items to one (e.g. by editing it as a bill) is refused
create or replace function public.no_items_on_opening() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'purchase_items' then
    if exists (select 1 from purchases where id = new.purchase_id and is_opening) then
      raise exception 'This is an opening balance — change it with Import opening balances (Dues page)';
    end if;
  elsif exists (select 1 from sales where id = new.sale_id and is_opening) then
    raise exception 'This is an opening balance — change it with Import opening balances (Dues page)';
  end if;
  return new;
end $$;
drop trigger if exists no_items_on_opening on public.purchase_items;
create trigger no_items_on_opening before insert on public.purchase_items for each row execute function public.no_items_on_opening();
drop trigger if exists no_items_on_opening on public.sale_items;
create trigger no_items_on_opening before insert on public.sale_items for each row execute function public.no_items_on_opening();

-- dashboard: opening balances are dues, not today's / this month's sales or purchases
create or replace function public.dashboard_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  mgr boolean := public.is_manager(); res jsonb;
  d0 timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  m0 timestamptz := date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  select jsonb_build_object(
    'today_total', coalesce(sum(total) filter (where created_at >= d0), 0),
    'today_bills', count(*) filter (where created_at >= d0),
    'month_total', coalesce(sum(total) filter (where created_at >= m0), 0)
  ) into res
  from sales where (mgr or created_by = auth.uid()) and not is_opening;

  res := res || jsonb_build_object(
    'products', (select count(*) from products where not archived),
    'low_stock', (select count(*) from products where is_low and not archived),
    'receivable', (select coalesce(sum(due_amount), 0) from sales where due_amount > 0),
    'month_purchase', case when mgr then (select coalesce(sum(total), 0) from purchases where created_at >= m0 and not is_opening) end,
    'payable', case when mgr then (select coalesce(sum(due_amount), 0) from purchases where due_amount > 0) end,
    'today_in', case when mgr then (select coalesce(sum(amount), 0) from payments where direction = 'in' and created_at >= d0) end,
    'today_out', case when mgr then (select coalesce(sum(amount), 0) from payments where direction = 'out' and created_at >= d0) end
  );
  return res;
end $$;

-- open bills list: show "Opening balance" as the reference
create or replace function public.open_bills(p_kind text, p_party bigint)
returns table (bill_id bigint, created_at timestamptz, total numeric, paid numeric, due numeric, ref text)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_kind = 'sale' then
    if not public.is_staff() then raise exception 'Not allowed'; end if;
    return query select s.id, s.created_at, s.total, s.paid_amount, s.due_amount,
                        case when s.is_opening then 'Opening balance' end
      from sales s where s.customer_id = p_party and s.due_amount > 0 order by s.created_at, s.id;
  else
    if not public.is_manager() then raise exception 'Not allowed'; end if;
    return query select pu.id, pu.created_at, pu.total, pu.paid_amount, pu.due_amount,
                        case when pu.is_opening then 'Opening balance' else pu.invoice_no end
      from purchases pu where pu.supplier_id = p_party and pu.due_amount > 0 order by pu.created_at, pu.id;
  end if;
end $$;
