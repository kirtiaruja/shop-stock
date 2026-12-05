-- =====================================================================
-- StockPilot – 017: "running low" lists on the dashboard, best sellers first
-- Run once in Supabase SQL Editor. Safe to run again.
--
-- An item is running low when
--   • its stock is at or below its minimum stock (when a minimum is set), or
--   • it sold in the last 30 days and has less than about a week of sales left.
-- Sorted by quantity sold in the last 30 days (from the bills), most first.
-- Innerwear = the product name starts with an innerwear brand or its short name
-- (the same brand list the barcode wizard uses).
-- =====================================================================

create or replace function public.is_innerwear_name(p text) returns boolean
language sql stable set search_path = public as $$
  select exists (select 1 from innerwear_brands b where upper(b.brand) = upper(split_part(btrim(p), ' ', 1)))
      or exists (select 1 from brand_aliases a where upper(a.alias) = upper(split_part(btrim(p), ' ', 1)))
$$;

create or replace function public.low_stock_board(p_innerwear boolean, p_days int default 30)
returns table (id bigint, name text, item_code text, stock numeric, min_stock numeric,
               sold numeric, sold_week numeric, days_left numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Not allowed'; end if;
  return query
    with s as (
      select si.product_id,
             sum(si.qty) as sold,
             coalesce(sum(si.qty) filter (where sa.created_at >= now() - interval '7 days'), 0) as sold_week
      from sale_items si join sales sa on sa.id = si.sale_id
      where sa.created_at >= now() - make_interval(days => p_days) and not sa.is_opening
      group by si.product_id
    )
    select p.id, p.name, p.item_code, p.stock, p.min_stock,
           coalesce(s.sold, 0), coalesce(s.sold_week, 0),
           case when coalesce(s.sold, 0) > 0 then greatest(round(p.stock / (s.sold / p_days), 0), 0) end
    from products p left join s on s.product_id = p.id
    where not p.archived
      and public.is_innerwear_name(p.name) = p_innerwear
      and ((p.min_stock > 0 and p.stock <= p.min_stock)
           or (coalesce(s.sold, 0) > 0 and p.stock < s.sold / p_days * 7))
    order by coalesce(s.sold, 0) desc, p.stock asc, p.name
    limit 300;
end $$;

revoke all on function public.low_stock_board(boolean, int) from public, anon;
grant execute on function public.low_stock_board(boolean, int) to authenticated;
grant execute on function public.is_innerwear_name(text) to authenticated;
