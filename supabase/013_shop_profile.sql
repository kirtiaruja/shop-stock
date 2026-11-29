-- =====================================================================
-- StockPilot – 013: shop details printed on bills (name, address, logo, signature, terms)
-- Run once in Supabase SQL Editor. Safe to run again.
-- Everyone signed in can read it (for printing); only Admin can change it.
-- Logo and signature are kept as small images (the app shrinks them before saving).
-- =====================================================================

create table if not exists public.shop_profile (
  id            int primary key default 1 check (id = 1),   -- only one row
  name          text not null default 'My Shop',
  phone         text,
  email         text,
  business_type text,
  category      text,
  state         text,
  pincode       text,
  address       text,
  logo          text,      -- image (data URL)
  signature     text,      -- image (data URL)
  terms         text,      -- terms & conditions printed on bills
  updated_at    timestamptz not null default now()
);
insert into public.shop_profile (id) values (1) on conflict (id) do nothing;

alter table public.shop_profile enable row level security;
drop policy if exists shop_profile_read on public.shop_profile;
create policy shop_profile_read on public.shop_profile for select using (public.is_staff());
drop policy if exists shop_profile_write on public.shop_profile;
create policy shop_profile_write on public.shop_profile for update using (public.is_admin()) with check (public.is_admin());

-- keep the images small (about 300 KB each at most)
alter table public.shop_profile drop constraint if exists shop_profile_img_size;
alter table public.shop_profile add constraint shop_profile_img_size
  check (coalesce(length(logo), 0) < 400000 and coalesce(length(signature), 0) < 400000);

create or replace function public.touch_shop_profile() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists shop_profile_touch on public.shop_profile;
create trigger shop_profile_touch before update on public.shop_profile for each row execute function public.touch_shop_profile();

grant select, update on public.shop_profile to authenticated;
