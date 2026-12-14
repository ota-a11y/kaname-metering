create function public.kanameter_choho_electric_contract_options(p_asset_id uuid)
returns table(external_contract_id text, contract_name text, supplier text)
language sql stable security definer set search_path = '' as $$
  select c.id::text, c.contract_name::text, c.supplier::text
  from public.asset_master a
  join choho.buildings b on b.kaname_asset_id = a.asset_id
    or (b.kaname_asset_id is null and b.asset_code = a.asset_code)
  join choho.contracts c on c.building_id = b.id
  where public.current_account_is_active() and a.asset_id = p_asset_id
    and b.is_active and c.is_active and c.utility_type = '電気'
  order by c.sort_order, c.id;
$$;
revoke all on function public.kanameter_choho_electric_contract_options(uuid) from public;
grant execute on function public.kanameter_choho_electric_contract_options(uuid) to authenticated;
