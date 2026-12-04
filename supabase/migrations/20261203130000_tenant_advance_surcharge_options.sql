alter table public.tenant_advance_billing
  add column if not exists surcharge_inclusion text not null default 'next'
    check (surcharge_inclusion in ('current', 'next', 'none')),
  add column if not exists surcharge_price_mode text not null default 'current'
    check (surcharge_price_mode in ('current', 'next', 'none'));

create or replace function public.set_kanameter_tenant_advance_options(
  p_asset_id uuid, p_tenant_id uuid, p_billing_month date, p_termination_date date,
  p_meters jsonb, p_enabled boolean, p_surcharge_inclusion text, p_surcharge_price_mode text
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_surcharge_inclusion not in ('current', 'next', 'none') or p_surcharge_inclusion is null
    or p_surcharge_price_mode not in ('current', 'next', 'none') or p_surcharge_price_mode is null then
    raise exception '増額分の前倒し設定が不正です';
  end if;
  perform public.set_kanameter_tenant_advance(
    p_asset_id, p_tenant_id, p_billing_month, p_termination_date, p_meters, p_enabled
  );
  if p_enabled then
    update public.tenant_advance_billing
    set surcharge_inclusion = p_surcharge_inclusion, surcharge_price_mode = p_surcharge_price_mode
    where asset_id = p_asset_id and tenant_id = p_tenant_id
      and billing_month = date_trunc('month', p_billing_month)::date;
  end if;
end $$;
revoke all on function public.set_kanameter_tenant_advance_options(uuid,uuid,date,date,jsonb,boolean,text,text) from public, anon;
grant execute on function public.set_kanameter_tenant_advance_options(uuid,uuid,date,date,jsonb,boolean,text,text) to authenticated;
notify pgrst, 'reload schema';
