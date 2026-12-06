-- 021: Co-admin can also delete bills, purchases and payments (before: Admin only).
-- Safe to run again. Choose "Run without RLS" if asked (no new tables).

create or replace function public.delete_sale(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('stockpilot.src', 'bill', true);
  if not public.is_manager() then raise exception 'Only Admin or Co-admin can delete bills'; end if;
  update products pr set stock = pr.stock + si.qty, updated_at = now()
    from sale_items si where si.sale_id = p_id and si.product_id = pr.id;
  delete from sales where id = p_id;
end $$;

create or replace function public.delete_purchase(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('stockpilot.src', 'bill', true);
  if not public.is_manager() then raise exception 'Only Admin or Co-admin can delete purchases'; end if;
  update products pr set stock = pr.stock - pi.qty, updated_at = now()
    from purchase_items pi where pi.purchase_id = p_id and pi.product_id = pr.id;
  delete from purchases where id = p_id;
end $$;

create or replace function public.delete_payment(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then raise exception 'Only Admin or Co-admin can delete payments'; end if;
  delete from payments where id = p_id;
end $$;
