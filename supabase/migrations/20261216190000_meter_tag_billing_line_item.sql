alter table public.asset_meter_tag
  add column if not exists asset_billing_line_item_id uuid
  references public.asset_billing_line_item(asset_billing_line_item_id) on delete set null;

alter table public.asset_meter
  add column if not exists use_tag_billing_line_item boolean not null default false;
