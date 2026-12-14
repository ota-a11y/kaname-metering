-- KANAMEISAI and KANAMETER share asset_code; the optional UUID link is not populated for older buildings.
create or replace function public.kanameter_choho_electric_contracts(p_asset_id uuid)
returns table(external_contract_id text, contract_name text)
language sql stable security definer set search_path = '' as $$
  select c.id::text, c.contract_name::text
  from public.asset_master a
  join choho.buildings b on b.kaname_asset_id = a.asset_id
    or (b.kaname_asset_id is null and b.asset_code = a.asset_code)
  join choho.contracts c on c.building_id = b.id
  where public.current_account_is_active() and a.asset_id = p_asset_id
    and b.is_active and c.is_active and c.utility_type = '電気'
  order by c.sort_order, c.id;
$$;

create or replace function public.kanameter_choho_electric_purchase(
  p_asset_id uuid, p_external_contract_id text, p_processing_month date
)
returns table(external_contract_id text, processing_month date, purchase_period_start date,
  purchase_period_end date, purchase_usage numeric, purchase_amount_inclusive numeric, entry_count bigint)
language sql stable security definer set search_path = '' as $$
  select c.id::text, p_processing_month, min(e.period_start), max(e.period_end),
    sum(e.usage_amount), sum(e.amount)::numeric, count(*)
  from public.asset_master a
  join choho.buildings b on b.kaname_asset_id = a.asset_id
    or (b.kaname_asset_id is null and b.asset_code = a.asset_code)
  join choho.contracts c on c.building_id = b.id
  join choho.journal_entries e on e.contract_id = c.id
  join choho.processing_logs p on p.id = e.processing_log_id and p.contract_id = c.id
  where public.current_account_is_active() and a.asset_id = p_asset_id
    and b.is_active and c.is_active and c.utility_type = '電気'
    and c.id::text = p_external_contract_id
    and p.year = extract(year from p_processing_month)::integer
    and p.month = extract(month from p_processing_month)::integer
    and not e.is_deleted
  group by c.id;
$$;
