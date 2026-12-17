alter table public.asset_meter_tag
  add column asset_meter_sub_item_id uuid;

do $$
begin
  if exists (
    select 1 from public.asset_meter_tag tag
    left join public.asset_meter meter on meter.asset_meter_tag_id = tag.asset_meter_tag_id
    group by tag.asset_meter_tag_id
    having count(distinct meter.asset_meter_sub_item_id) <> 1
  ) then
    raise exception 'Each existing meter tag must belong to exactly one sub-item';
  end if;
end;
$$;

update public.asset_meter_tag tag
set asset_meter_sub_item_id = meter.asset_meter_sub_item_id
from (
  select asset_meter_tag_id, min(asset_meter_sub_item_id::text)::uuid as asset_meter_sub_item_id
  from public.asset_meter
  where asset_meter_tag_id is not null
  group by asset_meter_tag_id
) meter
where tag.asset_meter_tag_id = meter.asset_meter_tag_id;

alter table public.asset_meter_tag
  alter column asset_meter_sub_item_id set not null,
  add constraint asset_meter_tag_sub_item_fkey
    foreign key (asset_meter_sub_item_id) references public.asset_meter_sub_item(asset_meter_sub_item_id) on delete cascade;

create index asset_meter_tag_sub_item_idx on public.asset_meter_tag(asset_meter_sub_item_id);

create function public.validate_asset_meter_tag_sub_item()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if new.asset_meter_tag_id is not null and not exists (
    select 1 from public.asset_meter_tag tag
    where tag.asset_meter_tag_id = new.asset_meter_tag_id
      and tag.asset_meter_sub_item_id = new.asset_meter_sub_item_id
  ) then
    raise exception 'Meter tag belongs to another sub-item';
  end if;
  return new;
end;
$$;

create trigger validate_asset_meter_tag_sub_item_trigger
before insert or update of asset_meter_tag_id, asset_meter_sub_item_id on public.asset_meter
for each row execute function public.validate_asset_meter_tag_sub_item();

create function public.prevent_meter_tag_sub_item_change()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
begin
  if new.asset_meter_sub_item_id is distinct from old.asset_meter_sub_item_id then
    raise exception 'Meter tag sub-item cannot be changed';
  end if;
  return new;
end;
$$;

create trigger prevent_meter_tag_sub_item_change_trigger
before update of asset_meter_sub_item_id on public.asset_meter_tag
for each row execute function public.prevent_meter_tag_sub_item_change();
