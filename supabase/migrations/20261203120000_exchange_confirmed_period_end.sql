-- A billing month can close before its calendar month. Compare the exchange
-- date with the actual confirmed service-period end for this meter instead.
create or replace function public.exchange_kanameter_meter(
  p_asset_meter_id uuid, p_exchange_date date, p_new_meter_name text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_meter public.asset_meter%rowtype;
  v_confirmed record;
  v_base date;
  v_end date;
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

  for v_confirmed in
    select month.billing_month, month.meter_date, month.meter_date_electric, month.meter_date_water,
      month.meter_date_gas, sub_item.category, pattern.end_month_offset, pattern.end_day_type,
      pattern.end_meter_day_offset, extra_date.meter_date as additional_meter_date
    from public.meter_reading_month month
    join public.asset_meter_sub_item sub_item on sub_item.asset_meter_sub_item_id = v_meter.asset_meter_sub_item_id
    left join public.asset_billing_period_pattern pattern
      on pattern.billing_period_pattern_id = sub_item.billing_period_pattern_id
    left join public.meter_reading_month_date extra_date
      on extra_date.asset_id = month.asset_id and extra_date.billing_month = month.billing_month
      and extra_date.asset_meter_date_setting_id = sub_item.asset_meter_date_setting_id
    where month.asset_id = v_meter.asset_id and month.status = 'confirmed'
  loop
    v_base := (date_trunc('month', v_confirmed.billing_month)
      + make_interval(months => coalesce(v_confirmed.end_month_offset, 0)))::date;
    if v_confirmed.end_day_type = 'meter' then
      v_end := coalesce(v_confirmed.additional_meter_date,
        case v_confirmed.category
          when 'electric' then v_confirmed.meter_date_electric
          when 'water' then v_confirmed.meter_date_water
          when 'gas' then v_confirmed.meter_date_gas
        end, v_confirmed.meter_date);
      if v_end is not null then v_end := v_end + coalesce(v_confirmed.end_meter_day_offset, 0); end if;
    elsif v_confirmed.end_day_type = 'first' then
      v_end := v_base;
    elsif v_confirmed.end_day_type = 'last' then
      v_end := (v_base + interval '1 month - 1 day')::date;
    elsif v_confirmed.end_day_type ~ '^day_[0-9]+$' then
      v_end := v_base + least(substring(v_confirmed.end_day_type from 5)::integer,
        extract(day from (v_base + interval '1 month - 1 day'))::integer) - 1;
    else
      v_end := null;
    end if;
    -- Missing historical period settings must not permit changes to a
    -- confirmed month; use the calendar month end as a conservative fallback.
    v_end := coalesce(v_end, (date_trunc('month', v_confirmed.billing_month) + interval '1 month - 1 day')::date);
    if v_end >= p_exchange_date then
      raise exception '確定済みの対象期間にかかる交換は登録できません';
    end if;
  end loop;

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
notify pgrst, 'reload schema';
