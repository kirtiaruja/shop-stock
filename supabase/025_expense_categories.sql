-- =====================================================================
-- StockPilot – 025: Expense categories saved in the database
-- Run once in Supabase SQL Editor (after 024). Safe to run again.
--
-- * expense_categories: the list shown on every add-expense form (page and top bar).
--   Everyone can add one; Admin / Co-admin can rename or delete.
-- * rename_expense_category(): renames it and every expense / monthly rule using it.
-- * Deleting a category keeps old expenses as they are (they keep the name).
-- =====================================================================

create table if not exists public.expense_categories (
  id          bigint generated always as identity primary key,
  name        text not null,
  sort        int not null default 100,
  created_by  uuid references auth.users default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index if not exists expense_categories_name_idx on public.expense_categories (lower(name));

-- the usual ones, then any names already used on expenses
insert into public.expense_categories (name, sort)
select v.name, v.sort from (values
  ('Tea & snacks', 1), ('Rent', 2), ('Staff salary', 3), ('Electricity', 4),
  ('Carry bags', 5), ('Transport', 6), ('Repairs', 7)) v(name, sort)
on conflict do nothing;
insert into public.expense_categories (name)
select distinct trim(category) from public.expenses where trim(category) <> ''
on conflict do nothing;

alter table public.expense_categories enable row level security;
drop policy if exists expense_categories_read on public.expense_categories;
create policy expense_categories_read on public.expense_categories for select to authenticated using (public.is_staff());
drop policy if exists expense_categories_add on public.expense_categories;
create policy expense_categories_add on public.expense_categories for insert to authenticated with check (public.is_staff());
drop policy if exists expense_categories_delete on public.expense_categories;
create policy expense_categories_delete on public.expense_categories for delete to authenticated using (public.is_manager());
grant select, insert, delete on public.expense_categories to authenticated;

create or replace function public.rename_expense_category(p_id bigint, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old text;
  v_new text := nullif(trim(p_name), '');
begin
  if not public.is_manager() then raise exception 'Only Admin / Co-admin can rename categories'; end if;
  if v_new is null then raise exception 'Enter a name'; end if;
  select name into v_old from expense_categories where id = p_id;
  if v_old is null then raise exception 'Category not found'; end if;
  if exists (select 1 from expense_categories where lower(name) = lower(v_new) and id <> p_id) then
    raise exception 'A category named "%" already exists', v_new;
  end if;
  update expense_categories set name = v_new where id = p_id;
  update expenses set category = v_new where category = v_old;
  update recurring_expenses set category = v_new where category = v_old;
end $$;
revoke all on function public.rename_expense_category(bigint, text) from public, anon;
grant execute on function public.rename_expense_category(bigint, text) to authenticated;
