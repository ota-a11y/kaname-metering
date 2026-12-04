create table if not exists public.asset_meter_exchange (
  asset_meter_exchange_id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.asset_master(asset_id) on delete cascade,
  asset_meter_id uuid not null references public.asset_meter(asset_meter_id) on delete cascade,
  exchange_date date not null,
  old_meter_name text not null,
  new_meter_name text not null,
  created_at timestamptz not null default now(),
  unique (asset_meter_id, exchange_date)
);

create index if not exists asset_meter_exchange_asset_date_idx on public.asset_meter_exchange(asset_id, exchange_date);
alter table public.asset_meter_exchange enable row level security;
drop policy if exists "active users manage meter exchanges" on public.asset_meter_exchange;
create policy "active users manage meter exchanges" on public.asset_meter_exchange
  for all to authenticated using (public.current_account_is_active()) with check (public.current_account_is_active());
grant select, insert, update, delete on public.asset_meter_exchange to authenticated;

create or replace function public.exchange_kanameter_meter(
  p_asset_meter_id uuid, p_exchange_date date, p_new_meter_name text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_meter public.asset_meter%rowtype;
  v_id uuid;
begin
  if not public.current_account_is_active() then raise exception '利用権限がありません'; end if;
  if p_exchange_date is null or nullif(trim(p_new_meter_name), '') is null then
    raise exception '交換日と交換後のメーター名を入力してください';
  end if;
  select * into v_meter from public.asset_meter where asset_meter_id = p_asset_meter_id and is_active for update;
  if not found then raise exception '対象メーターが見つかりません'; end if;
  if v_meter.is_rate_source or v_meter.fixed_value_mode is not null or v_meter.parent_asset_meter_id is not null
    or exists (select 1 from public.asset_meter_child_meter where parent_asset_meter_id = p_asset_meter_id or child_asset_meter_id = p_asset_meter_id) then
    raise exception '大元・固定値・親子メーターの交換は対応していません';
  end if;
  if exists (select 1 from public.meter_reading_month
    where asset_id = v_meter.asset_id and status = 'confirmed'
      and billing_month >= (date_trunc('month', p_exchange_date) - interval '1 month')::date) then
    raise exception '確定済みの月にかかる交換は登録できません';
  end if;
  if exists (select 1 from public.asset_meter_exchange where asset_meter_id = p_asset_meter_id and exchange_date = p_exchange_date) then
    raise exception '同じ交換日の登録が既にあります';
  end if;
  insert into public.asset_meter_exchange(asset_id, asset_meter_id, exchange_date, old_meter_name, new_meter_name)
    values(v_meter.asset_id, p_asset_meter_id, p_exchange_date, v_meter.meter_code, trim(p_new_meter_name))
    returning asset_meter_exchange_id into v_id;
  if v_meter.meter_code <> trim(p_new_meter_name) then
    update public.asset_meter set meter_code = trim(p_new_meter_name), updated_at = now()
    where asset_meter_id = p_asset_meter_id;
  end if;
  return v_id;
end $$;
revoke all on function public.exchange_kanameter_meter(uuid,date,text) from public, anon;
grant execute on function public.exchange_kanameter_meter(uuid,date,text) to authenticated;

create table if not exists public.meter_advance_billing (
  asset_id uuid not null references public.asset_master(asset_id) on delete cascade,
  asset_meter_id uuid not null references public.asset_meter(asset_meter_id) on delete cascade,
  lease_contract_unit_id uuid not null references public.lease_contract_unit(lease_contract_unit_id) on delete cascade,
  billing_month date not null,
  regular_period_end date not null,
  advance_period_end date not null,
  created_at timestamptz not null default now(),
  primary key (asset_meter_id, billing_month),
  check (advance_period_end > regular_period_end)
);
alter table public.meter_advance_billing enable row level security;
drop policy if exists "active users manage advance billing" on public.meter_advance_billing;
create policy "active users manage advance billing" on public.meter_advance_billing
  for all to authenticated using (public.current_account_is_active()) with check (public.current_account_is_active());
grant select, insert, update, delete on public.meter_advance_billing to authenticated;
notify pgrst, 'reload schema';
