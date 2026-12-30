-- =====================================================================
-- StockPilot – 027: rename "MD BOXER" to "BOXER"
-- Run in Supabase SQL Editor. Safe to run again.
-- Changes the barcode wizard item, product names (MD BOXER M C50 → BOXER M C50)
-- and the subcategory. Item codes don't change, so old labels keep scanning.
-- It stays in Shorts & Capri.
-- =====================================================================

-- ---- preview (optional): what will be renamed, and any name that would clash ----
-- select id, item_code, name as old_name, regexp_replace(name, '^MD BOXER', 'BOXER', 'i') as new_name,
--        exists (select 1 from products q where lower(q.name) = lower(regexp_replace(p.name, '^MD BOXER', 'BOXER', 'i'))) as clash
-- from products p where name ~* '^MD BOXER\M' order by name;

begin;

-- the barcode wizard item (its aliases follow automatically)
update public.generic_items set style = 'BOXER', label_prefix = 'BOXER'
where label_prefix = 'MD BOXER'
  and not exists (select 1 from public.generic_items where label_prefix = 'BOXER');

-- products
update public.products
set name = regexp_replace(name, '^MD BOXER', 'BOXER', 'i'),
    subcategories = array(select case when upper(s) = 'MD BOXER' then 'BOXER' else s end from unnest(subcategories) s),
    subcategory = case when upper(subcategory) = 'MD BOXER' then 'BOXER' else subcategory end,
    updated_at = now()
where name ~* '^MD BOXER\M'
  and not exists (select 1 from public.products q
                  where lower(q.name) = lower(regexp_replace(products.name, '^MD BOXER', 'BOXER', 'i')));

-- dashboard group, if it was tracked
update public.dashboard_groups set name = 'BOXER'
where upper(name) = 'MD BOXER'
  and not exists (select 1 from public.dashboard_groups where upper(name) = 'BOXER');

commit;

-- anything still called MD BOXER (a clash with an existing BOXER name) shows here:
select id, item_code, name from products where name ~* '^MD BOXER\M';
