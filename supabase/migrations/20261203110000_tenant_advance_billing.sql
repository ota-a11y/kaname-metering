create table if not exists public.tenant_advance_billing (
  asset_id uuid not null references public.asset_master(asset_id) on delete cascade,
  tenant_id uuid not null references public.tenant_master(tenant_id) on delete cascade,
  billing_month date not null check (extract(day from billing_month) = 1),
  termination_date date not null,
  created_at timestamptz not null default now(),
  primary key (asset_id, tenant_id, billing_month)
);
alter table public.tenant_advance_billing enable row level security;
drop policy if exists "active users manage tenant advance billing" on public.tenant_advance_billing;
create policy "active users manage tenant advance billing" on public.tenant_advance_billing
  for all to authenticated using (public.current_account_is_active()) with check (public.current_account_is_active());
grant select, insert, update, delete on public.tenant_advance_billing to authenticated;

create or replace function public.set_kanameter_tenant_advance(
  p_asset_id uuid, p_tenant_id uuid, p_billing_month date, p_termination_date date,
  p_meters jsonb, p_enabled boolean
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_month date := date_trunc('month', p_billing_month)::date;
  v_meter record;
  v_existing record;
begin
  if not public.current_account_is_active() then raise exception '利用権限がありません'; end if;
  if jsonb_typeof(coalesce(p_meters, '[]'::jsonb)) <> 'array' then raise exception 'メーター一覧が不正です'; end if;
  if exists (select 1 from public.meter_reading_month where asset_id = p_asset_id and billing_month = v_month and status = 'confirmed') then
    raise exception '確定済みの月は前倒し設定を変更できません';
  end if;
  if p_enabled then
    if p_termination_date is null then raise exception '解約日がありません'; end if;
    for v_meter in select * from jsonb_to_recordset(p_meters) as x(meter_id uuid, contract_unit_id uuid, regular_end date) loop
      if not exists (select 1 from public.asset_meter where asset_meter_id = v_meter.meter_id and asset_id = p_asset_id) then
        raise exception '対象外のメーターが含まれています';
      end if;
      if not exists (select 1 from public.lease_contract_unit u join public.lease_contract c on c.lease_contract_id = u.lease_contract_id
        where u.lease_contract_unit_id = v_meter.contract_unit_id and c.tenant_id = p_tenant_id) then
        raise exception '対象外の契約区画が含まれています';
      end if;
      if v_meter.regular_end >= p_termination_date then continue; end if;
      insert into public.meter_advance_billing(asset_id, asset_meter_id, lease_contract_unit_id, billing_month, regular_period_end, advance_period_end)
        values(p_asset_id, v_meter.meter_id, v_meter.contract_unit_id, v_month, v_meter.regular_end, p_termination_date)
        on conflict (asset_meter_id, billing_month) do update set lease_contract_unit_id = excluded.lease_contract_unit_id,
          regular_period_end = excluded.regular_period_end, advance_period_end = excluded.advance_period_end;
    end loop;
    insert into public.tenant_advance_billing(asset_id, tenant_id, billing_month, termination_date)
      values(p_asset_id, p_tenant_id, v_month, p_termination_date)
      on conflict (asset_id, tenant_id, billing_month) do update set termination_date = excluded.termination_date;
  else
    for v_existing in select a.asset_meter_id, a.regular_period_end from public.meter_advance_billing a
      join public.lease_contract_unit u on u.lease_contract_unit_id = a.lease_contract_unit_id
      join public.lease_contract c on c.lease_contract_id = u.lease_contract_id
      where a.asset_id = p_asset_id and a.billing_month = v_month and c.tenant_id = p_tenant_id loop
      delete from public.meter_reading_entry where asset_id = p_asset_id and billing_month = v_month and asset_meter_id = v_existing.asset_meter_id;
      delete from public.meter_reading_break where asset_id = p_asset_id and billing_month = v_month
        and asset_meter_id = v_existing.asset_meter_id and break_date = v_existing.regular_period_end;
      delete from public.meter_advance_billing where asset_meter_id = v_existing.asset_meter_id and billing_month = v_month;
    end loop;
    delete from public.tenant_advance_billing where asset_id = p_asset_id and tenant_id = p_tenant_id and billing_month = v_month;
  end if;
end $$;
revoke all on function public.set_kanameter_tenant_advance(uuid,uuid,date,date,jsonb,boolean) from public, anon;
grant execute on function public.set_kanameter_tenant_advance(uuid,uuid,date,date,jsonb,boolean) to authenticated;
notify pgrst, 'reload schema';
