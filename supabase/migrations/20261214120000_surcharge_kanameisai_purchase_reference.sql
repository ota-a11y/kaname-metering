-- KANAMEISAI detail values are keyed by the external utility contract and processing month.
create table if not exists public.kanameisai_utility_contract_master (
  external_contract_id text primary key,
  asset_id uuid not null references public.asset_master(asset_id),
  report_category text not null check (report_category in ('electricity', 'water', 'gas')),
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.kanameisai_utility_contract_master enable row level security;
grant select on public.kanameisai_utility_contract_master to authenticated;
create policy kanameisai_utility_contract_active_read on public.kanameisai_utility_contract_master
  for select to authenticated using (public.current_account_is_active());
create table public.kanameisai_utility_detail (
  external_contract_id text not null references public.kanameisai_utility_contract_master(external_contract_id),
  processing_month date not null check (processing_month = date_trunc('month', processing_month)::date),
  purchase_period_start date not null,
  purchase_period_end date not null,
  purchase_usage numeric(18, 4) not null check (purchase_usage >= 0),
  purchase_amount_inclusive numeric(18, 0) not null check (purchase_amount_inclusive >= 0),
  updated_at timestamptz not null default now(),
  primary key (external_contract_id, processing_month),
  check (purchase_period_end >= purchase_period_start)
);
alter table public.kanameisai_utility_detail enable row level security;
grant select on public.kanameisai_utility_detail to authenticated;
grant select, insert, update, delete on public.kanameisai_utility_detail to service_role;
create policy kanameisai_utility_detail_active_read on public.kanameisai_utility_detail
  for select to authenticated using (public.current_account_is_active());

create table public.asset_meter_surcharge_purchase_source (
  asset_meter_surcharge_id uuid primary key references public.asset_meter_surcharge(asset_meter_surcharge_id) on delete cascade,
  input_method text not null default 'manual' check (input_method in ('manual', 'detail')),
  external_contract_id text references public.kanameisai_utility_contract_master(external_contract_id),
  processing_month_offset integer not null default 0 check (processing_month_offset in (-2, -1, 0)),
  updated_at timestamptz not null default now(),
  check (input_method = 'manual' or external_contract_id is not null)
);
alter table public.asset_meter_surcharge_purchase_source enable row level security;
grant select, insert, update on public.asset_meter_surcharge_purchase_source to authenticated;
grant select, insert, update, delete on public.asset_meter_surcharge_purchase_source to service_role;
create policy surcharge_purchase_source_active_read on public.asset_meter_surcharge_purchase_source
  for select to authenticated using (public.current_account_is_active());
create policy surcharge_purchase_source_active_insert on public.asset_meter_surcharge_purchase_source
  for insert to authenticated with check (public.current_account_is_active());
create policy surcharge_purchase_source_active_update on public.asset_meter_surcharge_purchase_source
  for update to authenticated using (public.current_account_is_active()) with check (public.current_account_is_active());
