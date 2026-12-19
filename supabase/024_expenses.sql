-- =====================================================================
-- StockPilot – 024: Daily expenses
-- Run once in Supabase SQL Editor (after 023). Safe to run again.
--
-- * expenses: shop costs (rent, tea, salary, bags…). Salesmen can add them and see
--   their own; Admin / Co-admin see all of them.
-- * recurring_expenses: "repeat every month" rules (rent, salary). apply_recurring_expenses()
--   adds this month's copy once, on its day; the Expenses page calls it when it opens.
-- * expense_summary(from, to): sales, profit on bills (current purchase price),
--   expenses and net profit for a date range — Admin / Co-admin only.
-- =====================================================================

create table if not exists public.recurring_expenses (
  id              bigint generated always as identity primary key,
  category        text not null,
  amount          numeric(12,2) not null check (amount > 0),
  paid_by         text not null default 'Cash',
  note            text,
  day_of_month    int not null default 1 check (day_of_month between 1 and 28),
  starts_on       date not null default (now() at time zone 'Asia/Kolkata')::date,
  active          boolean not null default true,
  created_by      uuid references auth.users default auth.uid(),
  created_at      timestamptz not null default now()
);

create table if not exists public.expenses (
  id              bigint generated always as identity primary key,
  spent_on        date not null default (now() at time zone 'Asia/Kolkata')::date,
  category        text not null,
  amount          numeric(12,2) not null check (amount > 0),
  paid_by         text not null default 'Cash',
  note            text,
  recurring_id    bigint references public.recurring_expenses on delete set null,
  created_by      uuid references auth.users default auth.uid(),
  created_at      timestamptz not null default now()
);
create index if not exists expenses_spent_on_idx on public.expenses (spent_on desc);
-- one copy of a monthly rule per month
create unique index if not exists expenses_recurring_month_idx
  on public.expenses (recurring_id, (date_trunc('month', spent_on::timestamp)))
  where recurring_id is not null;

alter table public.expenses enable row level security;
alter table public.recurring_expenses enable row level security;

drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses for select to authenticated
  using (public.is_manager() or (public.is_staff() and created_by = auth.uid()));
drop policy if exists expenses_add on public.expenses;
create policy expenses_add on public.expenses for insert to authenticated
  with check (public.is_staff() and created_by = auth.uid());
-- managers can fix any entry; salesmen only their own from today
drop policy if exists expenses_update on public.expenses;
create policy expenses_update on public.expenses for update to authenticated
  using (public.is_manager() or (public.is_staff() and created_by = auth.uid() and spent_on = (now() at time zone 'Asia/Kolkata')::date));
drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses for delete to authenticated
  using (public.is_manager() or (public.is_staff() and created_by = auth.uid() and spent_on = (now() at time zone 'Asia/Kolkata')::date));
grant select, insert, update, delete on public.expenses to authenticated;

drop policy if exists recurring_read on public.recurring_expenses;
create policy recurring_read on public.recurring_expenses for select to authenticated using (public.is_manager());
drop policy if exists recurring_update on public.recurring_expenses;
create policy recurring_update on public.recurring_expenses for update to authenticated using (public.is_manager());
drop policy if exists recurring_delete on public.recurring_expenses;
create policy recurring_delete on public.recurring_expenses for delete to authenticated using (public.is_manager());
grant select, update, delete on public.recurring_expenses to authenticated;

-- Add an expense; with p.repeat = true (managers only) it also becomes a monthly rule.
create or replace function public.add_expense(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_on date := coalesce(nullif(p->>'spent_on', '')::date, (now() at time zone 'Asia/Kolkata')::date);
  v_amount numeric := round((p->>'amount')::numeric, 2);
  v_cat text := nullif(trim(p->>'category'), '');
  v_rule bigint;
  v_id bigint;
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter an amount above 0'; end if;
  if v_cat is null then raise exception 'Pick a category'; end if;
  if not public.is_manager() and v_on <> (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Salesmen can add expenses for today only';
  end if;
  if coalesce((p->>'repeat')::boolean, false) then
    if not public.is_manager() then raise exception 'Only Admin / Co-admin can set monthly expenses'; end if;
    insert into recurring_expenses (category, amount, paid_by, note, day_of_month, starts_on)
    values (v_cat, v_amount, coalesce(nullif(p->>'paid_by', ''), 'Cash'), nullif(trim(p->>'note'), ''),
            least(extract(day from v_on)::int, 28), v_on)
    returning id into v_rule;
  end if;
  insert into expenses (spent_on, category, amount, paid_by, note, recurring_id)
  values (v_on, v_cat, v_amount, coalesce(nullif(p->>'paid_by', ''), 'Cash'), nullif(trim(p->>'note'), ''), v_rule)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.add_expense(jsonb) from public, anon;
grant execute on function public.add_expense(jsonb) to authenticated;

-- Add this month's copy of each monthly rule once its day has come. Returns how many were added.
create or replace function public.apply_recurring_expenses() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_month date := date_trunc('month', v_today)::date;
  v_n int;
begin
  if not public.is_manager() then return 0; end if;
  insert into expenses (spent_on, category, amount, paid_by, note, recurring_id, created_by)
  select v_month + (r.day_of_month - 1), r.category, r.amount, r.paid_by, r.note, r.id, r.created_by
  from recurring_expenses r
  where r.active
    and v_month + (r.day_of_month - 1) <= v_today
    and v_month + (r.day_of_month - 1) >= r.starts_on
    and not exists (select 1 from expenses e
                    where e.recurring_id = r.id and date_trunc('month', e.spent_on::timestamp) = v_month::timestamp)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.apply_recurring_expenses() from public, anon;
grant execute on function public.apply_recurring_expenses() to authenticated;

-- Sales, profit on bills, expenses and net profit between two dates (Indian time, both included).
create or replace function public.expense_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_start timestamptz := p_from::timestamp at time zone 'Asia/Kolkata';
  v_end   timestamptz := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
  v_sales numeric; v_bills int; v_discount numeric; v_items numeric; v_cost numeric; v_exp numeric;
begin
  if not public.is_manager() then raise exception 'Only Admin / Co-admin can see profit'; end if;
  select coalesce(sum(total), 0), count(*), coalesce(sum(discount), 0)
    into v_sales, v_bills, v_discount
    from sales where created_at >= v_start and created_at < v_end;
  select coalesce(sum(si.line_total), 0), coalesce(sum(si.qty * coalesce(pr.purchase_price, 0)), 0)
    into v_items, v_cost
    from sale_items si join sales s on s.id = si.sale_id
    left join products pr on pr.id = si.product_id
    where s.created_at >= v_start and s.created_at < v_end;
  select coalesce(sum(amount), 0) into v_exp from expenses where spent_on between p_from and p_to;
  return jsonb_build_object(
    'sales', v_sales,
    'bills', v_bills,
    'profit', round(v_items - v_discount - v_cost, 2),
    'expenses', v_exp,
    'net', round(v_items - v_discount - v_cost - v_exp, 2)
  );
end $$;
revoke all on function public.expense_summary(date, date) from public, anon;
grant execute on function public.expense_summary(date, date) to authenticated;
