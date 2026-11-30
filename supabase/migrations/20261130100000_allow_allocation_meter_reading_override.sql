CREATE OR REPLACE FUNCTION public.save_kanameter_reading(p_asset_id uuid, p_billing_month date, p_asset_meter_id uuid, p_value numeric)
 RETURNS TABLE(usage_amount numeric, previous_reading numeric, current_reading numeric, month_status text, saved_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_month date := date_trunc('month', p_billing_month)::date;
  v_input_mode text;
  v_previous numeric;
  v_usage numeric;
  v_saved_at timestamptz := now();
begin
  if auth.uid() is null or not public.current_account_is_active() then
    raise exception 'KANAMETERを利用する権限がありません';
  end if;
  if p_value is null or p_value < 0 then
    raise exception '検針値は0以上で入力してください';
  end if;

  select case
    when meter.use_reading_input or sub_item.input_mode = 'reading' then 'reading'
    else 'usage'
  end into v_input_mode
  from public.asset_meter meter
  join public.asset_meter_sub_item sub_item on sub_item.asset_meter_sub_item_id = meter.asset_meter_sub_item_id
  where meter.asset_meter_id = p_asset_meter_id
    and meter.asset_id = p_asset_id
    and meter.is_active;
  if v_input_mode is null then
    raise exception '対象のメーターが見つかりません';
  end if;

  if exists (
    select 1 from public.meter_reading_month
    where asset_id = p_asset_id and billing_month = v_month and status = 'confirmed'
  ) then
    raise exception '確定済みの検針データは変更できません';
  end if;

  insert into public.meter_reading_month (asset_id, billing_month, status)
  values (p_asset_id, v_month, 'draft')
  on conflict (asset_id, billing_month) do nothing;

  if v_input_mode = 'reading' then
    select entry.current_reading into v_previous
    from public.meter_reading_entry entry
    where entry.asset_meter_id = p_asset_meter_id
      and entry.billing_month < v_month
      and entry.current_reading is not null
    order by entry.billing_month desc
    limit 1;
    v_previous := coalesce(v_previous, 0);
    if p_value < v_previous then
      raise exception '今回指針は前回指針（%）以上で入力してください', v_previous;
    end if;
    v_usage := p_value - v_previous;
  else
    v_previous := null;
    v_usage := p_value;
  end if;

  insert into public.meter_reading_entry (
    asset_id, billing_month, asset_meter_id, usage_amount,
    previous_reading, current_reading, previous_reading_manual, updated_at
  ) values (
    p_asset_id, v_month, p_asset_meter_id, v_usage,
    v_previous, case when v_input_mode = 'reading' then p_value else null end, false, v_saved_at
  )
  on conflict (asset_id, billing_month, asset_meter_id) do update set
    usage_amount = excluded.usage_amount,
    previous_reading = excluded.previous_reading,
    current_reading = excluded.current_reading,
    previous_reading_manual = excluded.previous_reading_manual,
    updated_at = excluded.updated_at;

  return query select v_usage, v_previous,
    case when v_input_mode = 'reading' then p_value else null end,
    'draft'::text, v_saved_at;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_kanameter_reading_rollover(p_asset_id uuid, p_billing_month date, p_asset_meter_id uuid, p_value numeric, p_rollover_digits integer)
 RETURNS TABLE(usage_amount numeric, previous_reading numeric, current_reading numeric, month_status text, saved_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_month date := date_trunc('month', p_billing_month)::date;
  v_previous numeric;
  v_normalized_previous numeric;
  v_rollover numeric;
  v_usage numeric;
  v_saved_at timestamptz := now();
begin
  if auth.uid() is null or not public.current_account_is_active() then raise exception 'KANAMETERを利用する権限がありません'; end if;
  if p_value is null or p_value < 0 then raise exception '検針値は0以上で入力してください'; end if;
  if p_rollover_digits is null or p_rollover_digits < 1 or p_rollover_digits > 12 then raise exception '一周する桁数が正しくありません'; end if;
  if not exists (
    select 1 from public.asset_meter meter
    join public.asset_meter_sub_item sub_item on sub_item.asset_meter_sub_item_id = meter.asset_meter_sub_item_id
    where meter.asset_meter_id = p_asset_meter_id and meter.asset_id = p_asset_id and meter.is_active
      and (sub_item.input_mode = 'reading' or meter.use_reading_input)
  ) then raise exception '対象の読取値入力メーターが見つかりません'; end if;
  if exists (select 1 from public.meter_reading_month where asset_id = p_asset_id and billing_month = v_month and status = 'confirmed') then raise exception '確定済みの検針データは変更できません'; end if;

  select entry.current_reading into v_previous from public.meter_reading_entry entry
  where entry.asset_meter_id = p_asset_meter_id and entry.billing_month < v_month and entry.current_reading is not null
  order by entry.billing_month desc limit 1;
  v_previous := coalesce(v_previous, 0);
  v_rollover := power(10::numeric, p_rollover_digits);
  v_normalized_previous := mod(v_previous, v_rollover);
  v_usage := case
    when p_value >= v_normalized_previous then p_value - v_normalized_previous
    else v_rollover - v_normalized_previous + p_value
  end;

  insert into public.meter_reading_month (asset_id, billing_month, status)
  values (p_asset_id, v_month, 'draft') on conflict (asset_id, billing_month) do nothing;
  insert into public.meter_reading_entry (asset_id, billing_month, asset_meter_id, usage_amount, previous_reading, current_reading, previous_reading_manual, updated_at)
  values (p_asset_id, v_month, p_asset_meter_id, v_usage, v_previous, p_value, false, v_saved_at)
  on conflict (asset_id, billing_month, asset_meter_id) do update set
    usage_amount = excluded.usage_amount,
    previous_reading = excluded.previous_reading,
    current_reading = excluded.current_reading,
    previous_reading_manual = excluded.previous_reading_manual,
    updated_at = excluded.updated_at;

  update public.asset_meter set rollover_digits = p_rollover_digits, updated_at = v_saved_at
  where asset_meter_id = p_asset_meter_id and asset_id = p_asset_id;

  return query select v_usage, v_previous, p_value, 'draft'::text, v_saved_at;
end;
$function$;
