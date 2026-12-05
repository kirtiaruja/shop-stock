-- =====================================================================
-- StockPilot – 018: categories, several subcategories per product, dashboard groups
-- Run in Supabase SQL Editor (after 004). Safe to run again.
--
--   Clothing:  category = wizard category (Shirt, Jeans…),  subcategories = style (APPL…) + any you add
--   Innerwear: category = 'Innerwear',                     subcategories = brand (LEHAR) + group (90 Long…) + any you add
--
-- • A product can have several subcategories (product form: add / remove them).
-- • Settings → Dashboard groups: pick the subcategories to track. The dashboard adds up stock of
--   every product that has that subcategory (90 Long = OPEX LONG 90 + LEHAR LONG 90 + …).
-- • Generate barcodes asks for the innerwear group in its last step (Details).
-- • Fresh start + Excel import from Vyapar: an innerwear item's Vyapar category (90 Long…) becomes a
--   subcategory automatically (with its brand), and clothing the wizard knows gets category + style.
-- This file also tidies up a database where an earlier version of it was run.
-- =====================================================================

alter table public.products add column if not exists subcategory text;     -- = first subcategory (kept for old screens)
alter table public.products add column if not exists subcategories text[] not null default '{}';
create index if not exists products_subcategories_idx on public.products using gin (subcategories);
-- (an earlier version added a brand column — not used any more)
drop trigger if exists products_set_brand on public.products;
drop function if exists public.products_set_brand();
alter table public.products drop column if exists brand;

-- Vyapar joins several categories with "<>" (Dollar<> 90 LINING) → separate values
create or replace function public.split_cats(p text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(btrim(x) order by n), '{}')
  from unnest(regexp_split_to_array(coalesce(p, ''), '\s*<>\s*')) with ordinality t(x, n)
  where btrim(x) <> ''
$$;

-- join two lists: trimmed, "<>" split, no empties, no repeats (ignoring capitals), order kept
create or replace function public.subcat_merge(a text[], b text[]) returns text[]
language sql immutable as $$
  select coalesce(array_agg(v order by first), '{}') from (
    select (array_agg(w order by n, m))[1] as v, min(n * 1000 + m) as first
    from unnest(coalesce(a, '{}') || coalesce(b, '{}')) with ordinality as t(v, n),
         unnest(public.split_cats(t.v)) with ordinality as u(w, m)
    group by upper(w)
  ) x
$$;

-- innerwear brand at the start of a product name (or its short name), else null
create or replace function public.innerwear_brand_of(p text) returns text
language sql stable set search_path = public as $$
  select coalesce(
    (select b.brand from innerwear_brands b
      where upper(btrim(p)) = b.brand or upper(btrim(p)) like b.brand || ' %'
      order by length(b.brand) desc limit 1),
    (select a.brand from brand_aliases a where split_part(upper(btrim(p)), ' ', 1) = a.alias limit 1))
$$;

-- an innerwear brand written as a category value (Dollar, ESSA…), else null
create or replace function public.innerwear_brand_word(p text) returns text
language sql stable set search_path = public as $$
  select coalesce((select b.brand from innerwear_brands b where b.brand = upper(btrim(p)) limit 1),
                  (select a.brand from brand_aliases a where a.alias = upper(btrim(p)) limit 1))
$$;

-- a Vyapar category value that is an innerwear group: starts with a size (100 MINI, 90 LINING, 80 RN WH, 85 Long…)
create or replace function public.is_innerwear_group(p text) returns boolean
language sql immutable as $$ select btrim(coalesce(p, '')) ~ '^\d+\s*[A-Za-z]' $$;

-- where a product belongs, from its name + category + subcategories
--   innerwear (brand in the name, or a group / brand in the category) → 'Innerwear' + brand + groups
--   several categories (Shirt<>Formal) → the first is the category, the rest subcategories
create or replace function public.class_of(p_name text, p_cat text, p_subs text[], out category text, out subcategories text[])
language plpgsql stable set search_path = public as $$
declare parts text[] := public.split_cats(p_cat); v_brand text; x text; iw boolean;
begin
  v_brand := public.innerwear_brand_of(p_name);
  if v_brand is null then
    foreach x in array parts loop v_brand := coalesce(v_brand, public.innerwear_brand_word(x)); end loop;
  end if;
  iw := v_brand is not null or p_cat = 'Innerwear'
        or exists (select 1 from unnest(parts) y where public.is_innerwear_group(y));
  if iw then
    category := 'Innerwear';
    subcategories := public.subcat_merge(array[v_brand],
      public.subcat_merge(p_subs, array(select y from unnest(parts) y where y <> 'Innerwear')));
  elsif cardinality(parts) > 1 then
    category := parts[1];
    subcategories := public.subcat_merge(parts[2:], p_subs);
  else
    category := nullif(btrim(p_cat), '');
    subcategories := public.subcat_merge(p_subs, '{}');
  end if;
end $$;

-- subcategories you track on the dashboard (Settings → Dashboard groups)
do $$
begin
  create table if not exists public.dashboard_groups (
    name      text primary key,
    added_at  timestamptz not null default now()
  );
  alter table public.dashboard_groups enable row level security;
  drop policy if exists dashboard_groups_read on public.dashboard_groups;
  create policy dashboard_groups_read on public.dashboard_groups for select to authenticated using (public.is_staff());
end $$;

-- clothing → (category, style); innerwear → ('Innerwear', brand)
drop function if exists public.wizard_class(text);
create or replace function public.wizard_class(p_prefix text, out category text, out subcategory text)
language plpgsql stable security definer set search_path = public as $$
begin
  select g.category, g.style into category, subcategory
  from generic_items g where g.label_prefix = upper(btrim(p_prefix)) order by g.id limit 1;
  if category is null and public.innerwear_brand_of(p_prefix) is not null then
    category := 'Innerwear'; subcategory := public.innerwear_brand_of(p_prefix);
  end if;
end $$;

-- group for an innerwear item without one: the same item in another size, size swapped
-- (OPEX LONG 85 is in "85 Long" → OPEX LONG 90 → "90 Long"), used only if that group exists
create or replace function public.guess_innerwear_group(p_prefix text, p_size text) returns text
language plpgsql stable security definer set search_path = public as $$
declare o record; v_try text; v_found text;
begin
  for o in
    select s, b.size from barcode_options b join products p on p.id = b.id, unnest(p.subcategories) s
    where b.product = upper(btrim(p_prefix)) and b.size <> upper(coalesce(p_size, ''))
    order by p.id desc
  loop
    if position(upper(o.size) in upper(o.s)) > 0 then
      v_try := replace(upper(o.s), upper(o.size), upper(p_size));
      select s into v_found from products, unnest(subcategories) s
      where category = 'Innerwear' and upper(s) = v_try
      group by s order by count(*) desc limit 1;
      if v_found is not null then return v_found; end if;
    end if;
  end loop;
  return null;
end $$;

-- for the wizard's Details step: the group this item + size has (or would get)
create or replace function public.wizard_group_for(p_prefix text, p_size text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if not public.is_manager() then raise exception 'Not allowed'; end if;
  select s into v
  from barcode_options b join products p on p.id = b.id, unnest(p.subcategories) s
  where b.product = upper(btrim(p_prefix)) and b.size = upper(regexp_replace(btrim(p_size), '\s+', '', 'g'))
    and upper(s) <> upper(coalesce(public.innerwear_brand_of(p_prefix), ''))
  order by p.id desc limit 1;
  return coalesce(v, public.guess_innerwear_group(p_prefix, p_size));
end $$;

create or replace function public.wizard_barcode(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_prefix  text := upper(trim(coalesce(p->>'prefix', '')));
  v_size    text := upper(regexp_replace(trim(coalesce(p->>'size', '')), '\s+', '', 'g'));
  v_code    text := upper(regexp_replace(coalesce(p->>'code', ''), '\s+', '', 'g'));
  v_mrp     numeric := round((p->>'mrp')::numeric, 2);
  v_sale    numeric;
  v_cost    numeric := nullif(p->>'purchase_price', '')::numeric;
  v_generic boolean;
  v_pid     bigint;
  v_created boolean := false;
  v_name    text;
  pr        record;
  cls       record;
  v_group   text := nullif(btrim(coalesce(p->>'subcategory', '')), '');
begin
  if not public.is_manager() then raise exception 'Only Admin / Co-admin can make barcodes'; end if;
  if v_prefix = '' or v_size = '' then raise exception 'Product and size are required.'; end if;
  if v_mrp is null or v_mrp <= 0 or v_mrp > 99999 then raise exception 'MRP must be between ₹0.01 and ₹99,999.'; end if;
  if v_code !~ '^([A-K][0-9]{2,3}|Z[0-9]{2})$' then raise exception 'Code must look like D50, A200 or Z60.'; end if;
  v_sale := coalesce(nullif(p->>'sale_price', '')::numeric, code_to_price(v_code));
  if v_sale is not null and v_sale > v_mrp then
    raise exception 'Selling price ₹% is more than the MRP ₹% — check the MRP decimals.', v_sale, v_mrp;
  end if;
  v_generic := exists (select 1 from generic_items g where g.label_prefix = v_prefix);

  -- 1) an existing product for this item + size
  select o.id into v_pid
  from barcode_options o
  left join generic_aliases ga on ga.alias_prefix = o.product
  left join brand_aliases ba on ba.alias = split_part(o.product, ' ', 1)
  where o.size = v_size
    and coalesce(ga.label_prefix,
                 case when ba.alias is not null then ba.brand || substr(o.product, length(ba.alias) + 1)
                      else o.product end) = v_prefix
    and (not v_generic or o.price_code = v_code or o.price_code is null)
  order by (o.price_code is distinct from v_code), o.id desc
  limit 1;

  -- 2) none → new product with a new barcode
  --    (a product with exactly this name but no barcode yet just gets the barcode)
  if v_pid is null then
    v_name := v_prefix || ' ' || v_size || ' ' || v_code;
    select id into v_pid from products where lower(name) = lower(v_name) and item_code is null;
    if v_pid is not null then
      update products set item_code = new_barcode() where id = v_pid;
    else
      if exists (select 1 from products where lower(name) = lower(v_name)) then
        raise exception 'A product named "%" already exists but the wizard can''t read it — check its item code.', v_name;
      end if;
      insert into products (name, item_code, category, mrp, sale_price, purchase_price, online_price, base_unit)
      values (v_name, new_barcode(),
              (select g.category from generic_items g where g.label_prefix = v_prefix),
              v_mrp, coalesce(v_sale, 0), coalesce(v_cost, 0), coalesce(v_sale, 0), 'PIECES')
      returning id into v_pid;
    end if;
    v_created := true;
  end if;

  -- category + subcategories from the wizard (subcategories already on the product are kept)
  select * into cls from public.wizard_class(v_prefix);
  if cls.category = 'Innerwear' then
    -- innerwear: brand + the group picked in Details (else the one it has / guessed from another size)
    v_group := coalesce(v_group,
      (select s from products pp, unnest(pp.subcategories) s where pp.id = v_pid
         and upper(s) <> upper(coalesce(public.innerwear_brand_of(v_prefix), '')) limit 1),
      public.guess_innerwear_group(v_prefix, v_size));
    update products set category = 'Innerwear',
      subcategories = public.subcat_merge(subcategories, array[public.innerwear_brand_of(v_prefix), v_group])
    where id = v_pid;
    -- a new group from the wizard is tracked on the dashboard straight away
    if v_group is not null and not exists (select 1 from dashboard_groups d where upper(d.name) = upper(v_group)) then
      insert into dashboard_groups(name) values (v_group);
    end if;
  elsif cls.category is not null then
    -- clothing: wizard category + style
    update products set category = cls.category, subcategories = public.subcat_merge(subcategories, array[cls.subcategory])
    where id = v_pid;
  end if;

  -- selling price follows the price code; MRP is just the latest one printed
  update products set
    sale_price     = case when v_sale is not null and v_sale > 0 then v_sale else sale_price end,
    online_price   = case when v_sale is not null and v_sale > 0 and online_price = sale_price then v_sale else online_price end,
    purchase_price = case when v_cost is not null and v_cost >= 0 then v_cost else purchase_price end,
    mrp            = v_mrp,
    updated_at     = now()
  where id = v_pid;

  select id, name, item_code, sale_price, purchase_price, stock, mrp into pr from products where id = v_pid;
  return jsonb_build_object(
    'barcode_number', pr.item_code, 'item_name', pr.name, 'created', v_created,
    'mrp', v_mrp, 'code', v_code,
    'product', jsonb_build_object('id', pr.id, 'name', pr.name, 'item_code', pr.item_code,
                                  'sale_price', pr.sale_price, 'purchase_price', pr.purchase_price,
                                  'stock', pr.stock, 'mrp', pr.mrp));
end $$;

-- ---- new products (Excel import after a fresh start, Add product): sort them in automatically
create or replace function public.products_auto_class() returns trigger
language plpgsql security definer set search_path = public as $$
declare g record; c record;
begin
  -- Vyapar: innerwear groups / brands in Category, several categories joined with "<>"
  select * into c from public.class_of(new.name, new.category, new.subcategories);
  new.category := c.category;
  new.subcategories := c.subcategories;
  if new.category is distinct from 'Innerwear' and cardinality(new.subcategories) = 0 and nullif(btrim(new.subcategory), '') is null then
    -- clothing the wizard knows (name starts with a wizard item name)
    select gi.category, gi.style into g from generic_items gi
    where upper(btrim(new.name)) like gi.label_prefix || ' %'
    order by length(gi.label_prefix) desc limit 1;
    if g.category is not null then
      new.category := g.category;
      new.subcategories := public.subcat_merge(array[g.style], '{}');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists products_auto_class on public.products;
create trigger products_auto_class before insert on public.products
  for each row execute function public.products_auto_class();

-- ---- keep subcategory (single, old screens) and subcategories (list) in step
create or replace function public.products_subcats() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.subcategory is distinct from old.subcategory and new.subcategories = old.subcategories then
    -- only the single subcategory was changed → swap it in the list
    new.subcategories := public.subcat_merge(array[new.subcategory],
      array(select s from unnest(old.subcategories) s where upper(s) <> upper(coalesce(old.subcategory, ''))));
  elsif tg_op = 'INSERT' then
    new.subcategories := public.subcat_merge(array[new.subcategory], new.subcategories);
  else
    new.subcategories := public.subcat_merge(new.subcategories, '{}');
  end if;
  new.subcategory := new.subcategories[1];
  return new;
end $$;
drop trigger if exists products_subcats on public.products;
create trigger products_subcats before insert or update of subcategory, subcategories on public.products
  for each row execute function public.products_subcats();

-- ---- tidy up what is there now
-- (a) the old single subcategory goes into the list
update public.products set subcategories = public.subcat_merge(array[subcategory], subcategories)
where nullif(btrim(subcategory), '') is not null and not (subcategory = any(subcategories));
-- (b) sort every product again: "<>" split, innerwear groups/brands out of Category (Vyapar data, earlier versions)
drop table if exists public.stockpilot_moved;
create table public.stockpilot_moved as
  select p.id, c.category, c.subcategories, coalesce(p.category, '') <> 'Innerwear' and c.category = 'Innerwear' as to_iw
  from public.products p, public.class_of(p.name, p.category, p.subcategories) c
  where c.category is distinct from p.category or c.subcategories is distinct from p.subcategories;
update public.products p set category = m.category, subcategories = m.subcategories from public.stockpilot_moved m where m.id = p.id;
-- (d) clothing the wizard knows, still without subcategories
update public.products p set category = o.category, subcategories = public.subcat_merge(array[o.style], '{}')
from public.generic_options o where o.id = p.id and cardinality(p.subcategories) = 0 and o.category is not null;
-- (e) nothing tracked yet: track every innerwear group (its subcategories that are not a brand)
insert into public.dashboard_groups(name)
select min(s) from public.products p, unnest(p.subcategories) s
where not exists (select 1 from public.dashboard_groups)
  and p.category = 'Innerwear' and not p.archived
  and not exists (select 1 from public.innerwear_brands b where b.brand = upper(s))
  and not exists (select 1 from public.brand_aliases a where a.brand = upper(s))
group by upper(s)
on conflict do nothing;

-- (f) tracked names with "<>" → each part (brands left out)
insert into public.dashboard_groups(name)
select x from public.dashboard_groups d, unnest(public.split_cats(d.name)) x
where d.name like '%<>%' and public.innerwear_brand_word(x) is null
on conflict do nothing;
delete from public.dashboard_groups where name like '%<>%';
-- (g) groups of products just moved into Innerwear are tracked too (100 MINI…)
insert into public.dashboard_groups(name)
select min(x) from public.stockpilot_moved m, unnest(m.subcategories) x
where m.to_iw and public.is_innerwear_group(x)
  and not exists (select 1 from public.dashboard_groups d where upper(d.name) = upper(x))
group by upper(x)
on conflict do nothing;
drop table public.stockpilot_moved;

-- salesmen's product list gets the subcategories too
create or replace view public.product_catalog as
  select id, name, item_code, category, mrp, sale_price, discount_type,
         sale_discount, stock, min_stock, is_low, tax_rate, base_unit, subcategories
  from public.products
  where public.is_staff() and not archived;
grant select on public.product_catalog to authenticated;

-- ---- lists for the product form and the wizard: every category with its subcategories
drop function if exists public.product_categories();
create or replace function public.product_categories() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('category', category, 'subcategories', subs) order by category)
    from (
      select category, coalesce(jsonb_agg(sub order by sub) filter (where sub is not null), '[]'::jsonb) as subs
      from (
        select category, min(subcategory) as sub from (
          select g.category, g.style as subcategory from generic_items g
          union all select 'Innerwear', null
          union all select btrim(p.category), btrim(s) from products p left join lateral unnest(p.subcategories) s on true
            where nullif(btrim(p.category), '') is not null and not p.archived
        ) x group by category, upper(subcategory)
      ) y
      group by category
    ) t), '[]'::jsonb);
end $$;

-- ---- Settings → Dashboard groups: every subcategory, how many products, tracked or not
create or replace function public.subcategory_list()
returns table (name text, products int, categories text[], tracked boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  return query
    with s as (
      select upper(btrim(x)) k, min(btrim(x)) n, count(distinct p.id)::int c,
             array_agg(distinct coalesce(nullif(btrim(p.category), ''), '—')) cats
      from products p, unnest(p.subcategories) x where not p.archived group by 1
    )
    select coalesce(d.name, s.n), coalesce(s.c, 0), coalesce(s.cats, '{}'), d.name is not null
    from s full join dashboard_groups d on upper(d.name) = s.k
    order by d.name is null, coalesce(d.name, s.n);
end $$;

create or replace function public.set_dashboard_groups(p_names text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Not allowed'; end if;
  delete from dashboard_groups where not (upper(name) = any(array(select upper(btrim(n)) from unnest(p_names) n)));
  insert into dashboard_groups(name)
    select min(btrim(n)) from unnest(p_names) n where nullif(btrim(n), '') is not null group by upper(btrim(n))
  on conflict do nothing;
end $$;

-- ---- dashboard: stock added up per tracked subcategory
drop function if exists public.innerwear_groups(int);
drop function if exists public.innerwear_group_items(text, int);
create or replace function public.group_stock(p_days int default 30)
returns table (grp text, items int, stock numeric, min_stock numeric, sold numeric, sold_week numeric,
               days_left numeric, out_items int, is_low boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  return query
    with s as (
      select si.product_id, sum(si.qty) as sold,
             coalesce(sum(si.qty) filter (where sa.created_at >= now() - interval '7 days'), 0) as sold_week
      from sale_items si join sales sa on sa.id = si.sale_id
      where sa.created_at >= now() - make_interval(days => p_days) and not sa.is_opening
      group by si.product_id
    ), g as (
      select d.name,
             count(pr.id)::int as items, coalesce(sum(greatest(pr.stock, 0)), 0) as stock,
             coalesce(sum(pr.min_stock), 0) as min_stock,
             coalesce(sum(s.sold), 0) as sold, coalesce(sum(s.sold_week), 0) as sold_week,
             count(pr.id) filter (where pr.stock <= 0)::int as out_items
      from dashboard_groups d
      left join products pr on not pr.archived
        and upper(d.name) = any(array(select upper(x) from unnest(pr.subcategories) x))
      left join s on s.product_id = pr.id
      group by d.name
    )
    select g.name, g.items, g.stock, g.min_stock, g.sold, g.sold_week,
           case when g.sold > 0 then round(g.stock / (g.sold / p_days), 0) end,
           g.out_items,
           (g.min_stock > 0 and g.stock <= g.min_stock) or (g.sold > 0 and g.stock < g.sold / p_days * 7)
    from g
    order by g.sold desc, g.stock asc, g.name;
end $$;

create or replace function public.group_stock_items(p_group text, p_days int default 30)
returns table (id bigint, name text, category text, stock numeric, min_stock numeric, sold numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  return query
    select pr.id, pr.name, pr.category, pr.stock, pr.min_stock,
           coalesce((select sum(si.qty) from sale_items si join sales sa on sa.id = si.sale_id
                     where si.product_id = pr.id and not sa.is_opening
                       and sa.created_at >= now() - make_interval(days => p_days)), 0)
    from products pr
    where not pr.archived and upper(btrim(p_group)) = any(array(select upper(x) from unnest(pr.subcategories) x))
    order by pr.stock asc, pr.name;
end $$;

revoke all on function public.product_categories() from public, anon;
revoke all on function public.subcategory_list() from public, anon;
revoke all on function public.set_dashboard_groups(text[]) from public, anon;
revoke all on function public.group_stock(int) from public, anon;
revoke all on function public.group_stock_items(text, int) from public, anon;
revoke all on function public.wizard_group_for(text, text) from public, anon;
grant execute on function public.product_categories() to authenticated;
grant execute on function public.subcategory_list() to authenticated;
grant execute on function public.set_dashboard_groups(text[]) to authenticated;
grant execute on function public.group_stock(int) to authenticated;
grant execute on function public.group_stock_items(text, int) to authenticated;
grant execute on function public.wizard_group_for(text, text) to authenticated;
