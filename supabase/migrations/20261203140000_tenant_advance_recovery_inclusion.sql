alter table public.tenant_advance_billing
  add column if not exists recovery_inclusion text not null default 'next'
    check (recovery_inclusion in ('current', 'next', 'none'));

-- Preserve the existing combined choice for flags created before this setting was split.
update public.tenant_advance_billing
set recovery_inclusion = surcharge_inclusion
where recovery_inclusion is distinct from surcharge_inclusion;

create or replace function public.set_kanameter_tenant_advance_options_v2(
  p_asset_id uuid, p_tenant_id uuid, p_billing_month date, p_termination_date date,
  p_meters jsonb, p_enabled boolean, p_surcharge_inclusion text,
  p_recovery_inclusion text, p_surcharge_price_mode text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_recovery_inclusion is null or p_recovery_inclusion not in ('current', 'next', 'none') then
    raise exception '回収不足額への算入月が不正です';
  end if;
  perform public.set_kanameter_tenant_advance_options(
    p_asset_id, p_tenant_id, p_billing_month, p_termination_date,
    p_meters, p_enabled, p_surcharge_inclusion, p_surcharge_price_mode
  );
  if p_enabled then
    update public.tenant_advance_billing
    set recovery_inclusion = p_recovery_inclusion
    where asset_id = p_asset_id and tenant_id = p_tenant_id
      and billing_month = date_trunc('month', p_billing_month)::date;
  end if;
end $$;
revoke all on function public.set_kanameter_tenant_advance_options_v2(uuid,uuid,date,date,jsonb,boolean,text,text,text) from public, anon;
grant execute on function public.set_kanameter_tenant_advance_options_v2(uuid,uuid,date,date,jsonb,boolean,text,text,text) to authenticated;
notify pgrst, 'reload schema';
