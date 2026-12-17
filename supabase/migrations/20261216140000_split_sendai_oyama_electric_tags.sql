-- Split the existing electric sub-items by meter tag while retaining the same
-- billing line item. Keep the original IDs for one tag in each building so
-- historical references remain valid.
begin;

create temporary table electric_tag_split (
  asset_id uuid not null,
  old_id uuid not null,
  tag_id uuid not null,
  new_id uuid not null,
  new_name text not null,
  new_sort_order integer not null,
  expected_meters integer not null
) on commit drop;

insert into electric_tag_split values
  ('3c910e06-3dee-4af4-af2e-342b9da1744f', 'c508da14-49ce-4c51-81ab-53b866aa5734', 'c3496b36-5fad-40b0-8b04-74eb0edd1d29', '4be943b9-c69e-4de8-a109-928b0c1f6d3d', '電気（Ｏ Ａ）', 3, 38),
  ('3c910e06-3dee-4af4-af2e-342b9da1744f', 'c508da14-49ce-4c51-81ab-53b866aa5734', '07c2c6f3-dd4c-474f-b1d7-3e59f1652fc2', 'a05865ad-da8a-4937-9836-b1a581f35527', '電気（屋外機）', 4, 36),
  ('995ec473-209a-4ec3-a1d2-a69653acde1d', 'b544fe3b-6a19-4dd3-b447-8821c5219362', '18f1f9ed-f459-4140-8ca5-c384e1b0e3df', 'be9268ff-2325-442b-bed1-7f5eb8e97373', '電気（検針）', 1, 46);

do $$
begin
  if (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = 'c508da14-49ce-4c51-81ab-53b866aa5734') <> 116
     or (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = 'b544fe3b-6a19-4dd3-b447-8821c5219362') <> 95
     or exists (
       select 1 from electric_tag_split p
       left join public.asset_meter_sub_item s on s.asset_meter_sub_item_id = p.old_id
       left join public.asset_meter_tag t on t.asset_meter_tag_id = p.tag_id
       where s.asset_id is distinct from p.asset_id or s.sub_item_name is distinct from '電気'
          or t.asset_id is distinct from p.asset_id
          or (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = p.old_id and m.asset_meter_tag_id = p.tag_id) <> p.expected_meters
          or exists (select 1 from public.asset_meter_sub_item x where x.asset_meter_sub_item_id = p.new_id or (x.asset_id = p.asset_id and x.category = 'electric' and x.sub_item_name = p.new_name))
     )
  then raise exception 'Electric tag split preflight failed; no changes applied';
  end if;
end $$;

-- Existing Sendai "antenna" follows the newly created electric sub-items.
update public.asset_meter_sub_item
set sort_order = 5
where asset_meter_sub_item_id = 'e41b5675-fdd2-4ae8-b618-798248e1779a';

insert into public.asset_meter_sub_item
select (jsonb_populate_record(null::public.asset_meter_sub_item,
  to_jsonb(s) || jsonb_build_object(
    'asset_meter_sub_item_id', p.new_id,
    'sub_item_name', p.new_name,
    'sort_order', p.new_sort_order,
    'created_at', now(),
    'updated_at', now()
  ))).*
from electric_tag_split p
join public.asset_meter_sub_item s on s.asset_meter_sub_item_id = p.old_id;

insert into public.lease_contract_unit_meter_term
  (lease_contract_unit_id, asset_meter_sub_item_id, price_mode, tax_mode, show_unit_price_on_invoice, show_usage_on_invoice)
select t.lease_contract_unit_id, p.new_id, t.price_mode, t.tax_mode, t.show_unit_price_on_invoice, t.show_usage_on_invoice
from electric_tag_split p
join public.lease_contract_unit_meter_term t on t.asset_meter_sub_item_id = p.old_id;

insert into public.lease_contract_billing_unit_meter_term
  (lease_contract_billing_unit_id, asset_meter_sub_item_id, price_mode, tax_mode, show_unit_price_on_invoice, show_usage_on_invoice)
select t.lease_contract_billing_unit_id, p.new_id, t.price_mode, t.tax_mode, t.show_unit_price_on_invoice, t.show_usage_on_invoice
from electric_tag_split p
join public.lease_contract_billing_unit_meter_term t on t.asset_meter_sub_item_id = p.old_id;

insert into public.meter_reading_contract_item
  (meter_reading_contract_id, asset_meter_sub_item_id, is_billable, unit_price, fixed_amount)
select t.meter_reading_contract_id, p.new_id, t.is_billable, t.unit_price, t.fixed_amount
from electric_tag_split p
join public.meter_reading_contract_item t on t.asset_meter_sub_item_id = p.old_id;

update public.asset_meter m
set asset_meter_sub_item_id = p.new_id
from electric_tag_split p
where m.asset_id = p.asset_id and m.asset_meter_sub_item_id = p.old_id and m.asset_meter_tag_id = p.tag_id;

update public.asset_meter_sub_item
set sub_item_name = case asset_meter_sub_item_id
  when 'c508da14-49ce-4c51-81ab-53b866aa5734' then '電気（電灯）'
  when 'b544fe3b-6a19-4dd3-b447-8821c5219362' then '電気（按分）'
end
where asset_meter_sub_item_id in ('c508da14-49ce-4c51-81ab-53b866aa5734', 'b544fe3b-6a19-4dd3-b447-8821c5219362');

update public.asset_meter_category_setting
set separate_invoice_lines = false
where (asset_id, category) in (('3c910e06-3dee-4af4-af2e-342b9da1744f', 'electric'), ('995ec473-209a-4ec3-a1d2-a69653acde1d', 'electric'));

do $$
begin
  if exists (select 1 from electric_tag_split p where (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = p.new_id) <> p.expected_meters)
     or (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = 'c508da14-49ce-4c51-81ab-53b866aa5734') <> 42
     or (select count(*) from public.asset_meter m where m.asset_meter_sub_item_id = 'b544fe3b-6a19-4dd3-b447-8821c5219362') <> 49
  then raise exception 'Electric tag split postflight failed; rolling back';
  end if;
end $$;

commit;
