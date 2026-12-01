create table if not exists public.asset_hotel_utility_allocation_setting (
  asset_id uuid not null references public.asset_master(asset_id) on delete cascade,
  category text not null check (category in ('electric', 'water', 'gas')),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  meter_group jsonb not null default '{}'::jsonb check (jsonb_typeof(meter_group) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (asset_id, category)
);

create table if not exists public.meter_reading_month_hotel_allocation (
  asset_id uuid not null references public.asset_master(asset_id) on delete cascade,
  category text not null check (category in ('electric', 'water', 'gas')),
  billing_month date not null check (extract(day from billing_month) = 1),
  draft jsonb not null default '{}'::jsonb check (jsonb_typeof(draft) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (asset_id, category, billing_month)
);

alter table public.asset_hotel_utility_allocation_setting enable row level security;
alter table public.meter_reading_month_hotel_allocation enable row level security;

create policy "active users manage hotel allocation settings"
  on public.asset_hotel_utility_allocation_setting for all to authenticated
  using (public.current_account_is_active()) with check (public.current_account_is_active());
create policy "active users manage monthly hotel allocations"
  on public.meter_reading_month_hotel_allocation for all to authenticated
  using (public.current_account_is_active()) with check (public.current_account_is_active());

grant select, insert, update on public.asset_hotel_utility_allocation_setting to authenticated;
grant select, insert, update on public.meter_reading_month_hotel_allocation to authenticated;
