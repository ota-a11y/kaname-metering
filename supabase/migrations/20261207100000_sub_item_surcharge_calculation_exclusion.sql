alter table public.asset_meter_sub_item
  add column if not exists surcharge_calculation_excluded boolean not null default false;
