-- Inventory: who changed each part last, and when, so the list can say
-- "Updated Nov 14 at 3:40 PM by Alex".
--
--   updated_at   when the part was added or last changed: taking or adding
--                stock, or a mentor's Edit.
--   updated_by   who did it. Empty if their member row is deleted, or if it was
--                changed from the Supabase dashboard (no one is signed in).
--
-- The trigger below fills both in on every change, whatever the app sends,
-- so nobody can put someone else's name on a change.

alter table public.inventory_items
  add column updated_at timestamptz not null default now(),
  add column updated_by uuid references public.members (id) on delete set null;

-- Existing parts: the newest line in their stock history, or when they were
-- added if they have none. A mentor's location or link change before today
-- wasn't recorded anywhere, so it can't be counted.
update public.inventory_items
set updated_at = created_at, updated_by = created_by;

update public.inventory_items i
set updated_at = last.created_at, updated_by = last.created_by
from (
  select distinct on (item_id) item_id, created_at, created_by
  from public.inventory_changes
  order by item_id, created_at desc
) last
where last.item_id = i.id;

create function private.inventory_items_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.updated_at := new.created_at;
    new.updated_by := new.created_by;
  else
    new.updated_at := now();
    new.updated_by := auth.uid();
  end if;
  return new;
end;
$$;

revoke all on function private.inventory_items_touch() from public;

create trigger inventory_items_touch
  before insert or update on public.inventory_items
  for each row execute function private.inventory_items_touch();

-- Students may only change a part's quantity (..._inventory_changes.sql).
-- The trigger above changes these two columns on every update, and the app
-- sends them too (so demo mode shows the change straight away), so leave
-- them out of that check. Everything else stays the same.
create or replace function private.only_mentors_change_parts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
    and not private.is_mentor()
    and (to_jsonb(new) - 'quantity' - 'updated_at' - 'updated_by')
      is distinct from (to_jsonb(old) - 'quantity' - 'updated_at' - 'updated_by')
  then
    raise exception 'Only mentors and admins can change a part''s name, location or low-stock level. You can take or add stock.';
  end if;
  return new;
end;
$$;
