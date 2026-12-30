-- =====================================================================
-- StockPilot – 028: Generate barcodes doesn't offer sizes of removed products
-- Run in Supabase SQL Editor. Safe to run again.
-- Before this, a removed product (e.g. BOXER 150) still added its size to the wizard's list.
-- =====================================================================

create or replace function public.wizard_sizes(p_prefix text) returns text[]
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Not allowed'; end if;
  return wizard_sort_sizes(array(
    select o.size from generic_options o join products p on p.id = o.id
    where o.label_prefix = p_prefix and not p.archived));
end $$;

create or replace function public.wizard_brand_sizes(p_brand text, p_style text) returns text[]
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Not allowed'; end if;
  return wizard_sort_sizes(array(
    select o.size from innerwear_options o join products p on p.id = o.id
    where o.brand = p_brand and coalesce(o.style, '') = coalesce(p_style, '') and not p.archived));
end $$;
