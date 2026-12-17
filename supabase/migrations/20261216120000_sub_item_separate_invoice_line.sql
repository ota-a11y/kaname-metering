alter table public.asset_meter_sub_item
  add column if not exists separate_invoice_line boolean not null default false;
