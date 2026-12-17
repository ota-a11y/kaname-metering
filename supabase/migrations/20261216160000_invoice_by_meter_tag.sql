alter table public.asset_meter_sub_item add column if not exists invoice_by_meter_tag boolean not null default false;

alter table public.meter_reading_confirmed_amount add column if not exists invoice_tag_id uuid, add column if not exists invoice_tag_name varchar(100);

CREATE OR REPLACE FUNCTION public.confirm_kanameter_month_with_amounts(p_asset_id uuid, p_billing_month date, p_amounts jsonb)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_month date := date_trunc('month', p_billing_month)::date;
  v_confirmed_at timestamptz := now();
begin
  if auth.uid() is null or not public.current_account_is_active() then raise exception 'KANAMETER access denied'; end if;
  if jsonb_typeof(coalesce(p_amounts, '[]'::jsonb)) <> 'array' then raise exception 'Invalid confirmed amount format'; end if;
  if not exists (select 1 from public.meter_reading_entry where asset_id=p_asset_id and billing_month=v_month) then
    raise exception 'No meter readings to confirm';
  end if;
  delete from public.meter_reading_confirmed_amount where asset_id=p_asset_id and billing_month=v_month;
  insert into public.meter_reading_confirmed_amount (
    asset_id,billing_month,meter_reading_contract_id,settlement_lease_contract_unit_id,tenant_id,tenant_name,
    row_no,invoice_number,category,source_kind,source_id,source_name,
    asset_billing_line_item_id,line_item_name,usage_amount,usage_unit,unit_price,
    show_unit_price_on_invoice,show_usage_on_invoice,amount,amount_rounding_mode,
    usage_rounding_digits,usage_rounding_mode,tax_mode,tax_rate,service_month,source_meter_id,invoice_tag_id,invoice_tag_name,line_sequence
  )
  select p_asset_id,v_month,amount.meter_reading_contract_id,amount.settlement_lease_contract_unit_id,
    amount.tenant_id,amount.tenant_name,amount.row_no,amount.invoice_number,amount.category,
    amount.source_kind,amount.source_id,amount.source_name,amount.asset_billing_line_item_id,
    amount.line_item_name,amount.usage_amount,amount.usage_unit,amount.unit_price,
    coalesce(amount.show_unit_price_on_invoice,true),coalesce(amount.show_usage_on_invoice,true),
    amount.amount,amount.amount_rounding_mode,amount.usage_rounding_digits,
    amount.usage_rounding_mode,amount.tax_mode,amount.tax_rate,amount.service_month,
    amount.source_meter_id,amount.invoice_tag_id,amount.invoice_tag_name,coalesce(amount.line_sequence,1)
  from jsonb_to_recordset(coalesce(p_amounts,'[]'::jsonb)) as amount(
    meter_reading_contract_id uuid,settlement_lease_contract_unit_id uuid,tenant_id uuid,tenant_name varchar(200),
    row_no smallint,invoice_number smallint,category varchar(10),source_kind varchar(10),
    source_id uuid,source_name varchar(100),asset_billing_line_item_id uuid,line_item_name varchar(200),
    usage_amount numeric(14,3),usage_unit varchar(10),unit_price numeric(12,4),
    show_unit_price_on_invoice boolean,show_usage_on_invoice boolean,amount numeric(12,0),
    amount_rounding_mode varchar(10),usage_rounding_digits smallint,usage_rounding_mode varchar(10),
    tax_mode varchar(10),tax_rate numeric(5,4),service_month date,source_meter_id uuid,invoice_tag_id uuid,invoice_tag_name varchar(100),line_sequence smallint
  );
  update public.meter_reading_month set status='confirmed',confirmed_at=v_confirmed_at,updated_at=v_confirmed_at
   where asset_id=p_asset_id and billing_month=v_month;
  return v_confirmed_at;
end;
$function$;
