-- Restore one electric sub-item per building. The tag split is reverted as a
-- new migration so the applied migration history remains accurate.
begin;

create temporary table electric_tag_revert (
  asset_id uuid not null,
  old_id uuid not null,
  tag_id uuid not null,
  new_id uuid not null,
  expected_name text not null,
  expected_meters integer not null
) on commit drop;

insert into electric_tag_revert values
  ('3c910e06-3dee-4af4-af2e-342b9da1744f', 'c508da14-49ce-4c51-81ab-53b866aa5734', 'c3496b36-5fad-40b0-8b04-74eb0edd1d29', '4be943b9-c69e-4de8-a109-928b0c1f6d3d', '電気（Ｏ Ａ）', 38),
  ('3c910e06-3dee-4af4-af2e-342b9da1744f', 'c508da14-49ce-4c51-81ab-53b866aa5734', '07c2c6f3-dd4c-474f-b1d7-3e59f1652fc2', 'a05865ad-da8a-4937-9836-b1a581f35527', '電気（屋外機）', 36),
  ('995ec473-209a-4ec3-a1d2-a69653acde1d', 'b544fe3b-6a19-4dd3-b447-8821c5219362', '18f1f9ed-f459-4140-8ca5-c384e1b0e3df', 'be9268ff-2325-442b-bed1-7f5eb8e97373', '電気（検針）', 46);

do $$
begin
  if (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = 'c508da14-49ce-4c51-81ab-53b866aa5734') <> 42
     or (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = 'b544fe3b-6a19-4dd3-b447-8821c5219362') <> 49
     or exists (
       select 1 from electric_tag_revert p
       join public.asset_meter_sub_item n on n.asset_meter_sub_item_id = p.new_id
       join public.asset_meter_sub_item o on o.asset_meter_sub_item_id = p.old_id
       where n.asset_id is distinct from p.asset_id
          or n.sub_item_name is distinct from p.expected_name
          or (to_jsonb(n)-'asset_meter_sub_item_id'-'sub_item_name'-'sort_order'-'created_at'-'updated_at')
             is distinct from (to_jsonb(o)-'asset_meter_sub_item_id'-'sub_item_name'-'sort_order'-'created_at'-'updated_at')
          or (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = p.new_id and m.asset_meter_tag_id = p.tag_id) <> p.expected_meters
          or (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = p.new_id) <> p.expected_meters
          or exists (select 1 from public.meter_reading_month_sub_item x where x.asset_meter_sub_item_id=p.new_id)
          or exists (select 1 from public.meter_reading_month_allocation x where x.asset_meter_sub_item_id=p.new_id)
          or exists (select 1 from public.meter_reading_month_fixed_charge x where x.asset_meter_sub_item_id=p.new_id)
          or exists (select 1 from public.asset_meter_special_calculation x where x.asset_meter_sub_item_id=p.new_id)
          or exists (select 1 from public.meter_reading_confirmed_amount x where x.source_id=p.new_id)
          or (select count(*) from public.lease_contract_unit_meter_term x where x.asset_meter_sub_item_id=p.new_id)
             <> (select count(*) from public.lease_contract_unit_meter_term x where x.asset_meter_sub_item_id=p.old_id)
          or (select count(*) from public.lease_contract_billing_unit_meter_term x where x.asset_meter_sub_item_id=p.new_id)
             <> (select count(*) from public.lease_contract_billing_unit_meter_term x where x.asset_meter_sub_item_id=p.old_id)
          or (select count(*) from public.meter_reading_contract_item x where x.asset_meter_sub_item_id=p.new_id)
             <> (select count(*) from public.meter_reading_contract_item x where x.asset_meter_sub_item_id=p.old_id)
          or exists (
            select 1 from public.lease_contract_unit_meter_term nterm
            left join public.lease_contract_unit_meter_term oterm on oterm.lease_contract_unit_id=nterm.lease_contract_unit_id and oterm.asset_meter_sub_item_id=p.old_id
            where nterm.asset_meter_sub_item_id=p.new_id and (oterm.lease_contract_unit_id is null
              or (nterm.price_mode,nterm.tax_mode,nterm.show_unit_price_on_invoice,nterm.show_usage_on_invoice)
                 is distinct from (oterm.price_mode,oterm.tax_mode,oterm.show_unit_price_on_invoice,oterm.show_usage_on_invoice))
          )
          or exists (
            select 1 from public.lease_contract_billing_unit_meter_term nterm
            left join public.lease_contract_billing_unit_meter_term oterm on oterm.lease_contract_billing_unit_id=nterm.lease_contract_billing_unit_id and oterm.asset_meter_sub_item_id=p.old_id
            where nterm.asset_meter_sub_item_id=p.new_id and (oterm.lease_contract_billing_unit_id is null
              or (nterm.price_mode,nterm.tax_mode,nterm.show_unit_price_on_invoice,nterm.show_usage_on_invoice)
                 is distinct from (oterm.price_mode,oterm.tax_mode,oterm.show_unit_price_on_invoice,oterm.show_usage_on_invoice))
          )
          or exists (
            select 1 from public.meter_reading_contract_item nitem
            left join public.meter_reading_contract_item oitem on oitem.meter_reading_contract_id=nitem.meter_reading_contract_id and oitem.asset_meter_sub_item_id=p.old_id
            where nitem.asset_meter_sub_item_id=p.new_id and (oitem.meter_reading_contract_id is null
              or (nitem.is_billable,nitem.unit_price,nitem.fixed_amount) is distinct from (oitem.is_billable,oitem.unit_price,oitem.fixed_amount))
          )
     )
     or (select count(*) from public.asset_meter_sub_item s where s.asset_meter_sub_item_id in (select new_id from electric_tag_revert)) <> 3
  then raise exception 'Electric tag revert preflight failed; no changes applied';
  end if;
end $$;

update public.asset_meter m
set asset_meter_sub_item_id = p.old_id
from electric_tag_revert p
where m.asset_id = p.asset_id and m.asset_meter_sub_item_id = p.new_id and m.asset_meter_tag_id = p.tag_id;

-- The dependent rows were copied during the split and are removed by the
-- sub-item foreign keys. The preflight above rejects newly entered data.
delete from public.asset_meter_sub_item s
using electric_tag_revert p
where s.asset_meter_sub_item_id = p.new_id;

update public.asset_meter_sub_item
set sub_item_name = '電気'
where asset_meter_sub_item_id in ('c508da14-49ce-4c51-81ab-53b866aa5734', 'b544fe3b-6a19-4dd3-b447-8821c5219362');

update public.asset_meter_sub_item
set sort_order = 3
where asset_meter_sub_item_id = 'e41b5675-fdd2-4ae8-b618-798248e1779a';

do $$
begin
  if (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = 'c508da14-49ce-4c51-81ab-53b866aa5734') <> 116
     or (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = 'b544fe3b-6a19-4dd3-b447-8821c5219362') <> 95
     or exists (select 1 from public.asset_meter_sub_item s where s.asset_meter_sub_item_id in (select new_id from electric_tag_revert))
  then raise exception 'Electric tag revert postflight failed; rolling back';
  end if;
end $$;

commit;
