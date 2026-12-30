-- =====================================================================
-- StockPilot – 026: Joggers → Trousers, and Cargo sizes 28/S, 30/M, 32/L, 34/XL, 36/XXL
-- Run in Supabase SQL Editor. Safe to run again.
--
-- STEP 1 (optional): run only the two SELECTs below first to see what will change.
-- STEP 2: run everything from "begin;" to "commit;".
-- Barcodes / item codes do not change, so labels already printed keep scanning.
-- =====================================================================

-- ---- preview ------------------------------------------------------------
-- select id, item_code, name, category from products
-- where name ~* '\mJOGGERS?\M' order by name;
--
-- select id, item_code, name as old_name,
--        regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(name,
--          '(^|\s)28(?=\s|$)', '\128/S'), '(^|\s)30(?=\s|$)', '\130/M'), '(^|\s)32(?=\s|$)', '\132/L'),
--          '(^|\s)34(?=\s|$)', '\134/XL'), '(^|\s)36(?=\s|$)', '\136/XXL') as new_name
-- from products where name ~* '\mCARGO\M' order by name;

begin;

-- 1) Joggers: Night & Track → Trousers
-- the barcode wizard menu
update public.generic_items set category = 'Trousers', sort_order = 7
where label_prefix = 'JOGGERS';
-- new products named JOGGER… are put in Trousers (this rule is checked before Night & Track's)
insert into public.category_rules (category, pattern, priority)
select 'Trousers', '\mJOGGERS?\M', 25
where not exists (select 1 from public.category_rules where pattern = '\mJOGGERS?\M');
-- products already saved
update public.products set category = 'Trousers', updated_at = now()
where name ~* '\mJOGGERS?\M' and category is distinct from 'Trousers';

-- 2) Cargo sizes: 28 → 28/S, 30 → 30/M, 32 → 32/L, 34 → 34/XL, 36 → 36/XXL
-- (only a size standing on its own in the name; "28/S" already done is left alone)
update public.products
set name = regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(name,
             '(^|\s)28(?=\s|$)', '\128/S'), '(^|\s)30(?=\s|$)', '\130/M'), '(^|\s)32(?=\s|$)', '\132/L'),
             '(^|\s)34(?=\s|$)', '\134/XL'), '(^|\s)36(?=\s|$)', '\136/XXL'),
    updated_at = now()
where name ~* '\mCARGO\M'
  and name ~ '(^|\s)(28|30|32|34|36)(?=\s|$)';

commit;
