alter table public.asset_meter_category_setting
  add column if not exists separate_invoice_lines boolean not null default false;

update public.asset_meter_category_setting as category
set separate_invoice_lines = true
where exists (
  select 1 from public.asset_meter_sub_item as item
  where item.asset_id = category.asset_id
    and item.category = category.category
    and item.separate_invoice_line = true
);
