-- Inventory: taking or adding stock is one step, done by the database.
--
-- Before this, the app worked out the new count itself ("there were 5, I
-- took 2, so save 3") and then added the history line. If two people changed
-- the same part at the same moment, both started from 5, and whoever saved
-- last overwrote the other: the count ended up wrong.
--
-- Now the app only says "take 2". This function locks the part, so a second
-- person's change waits a moment for the first to finish, then counts from
-- what's really there. The count and the history line are saved together:
-- if one can't be, neither is.
--
-- It runs with the permissions of the person calling it (it isn't "security
-- definer"), so the rules in ..._inventory_changes.sql still decide who can,
-- and the triggers still fill in who changed the part last. The old way of
-- saving still works, so a tab left open from before keeps working.

create function public.change_inventory_stock(part_id uuid, amount integer, change_note text)
returns public.inventory_items
language plpgsql
set search_path = ''
as $$
declare
  part public.inventory_items;
begin
  if amount is null or amount = 0 then
    raise exception 'Enter how many, 1 or more.';
  end if;

  -- "for update" is the lock. It lasts until this change is saved.
  select * into part from public.inventory_items where id = part_id for update;
  if not found then
    raise exception 'That part isn''t in Inventory any more, or you don''t have permission to change it.';
  end if;
  -- The same messages as checkStockChange() in the app.
  if part.quantity + amount < 0 then
    if part.quantity = 0 then
      raise exception 'There are no % on the shelf.', part.name;
    end if;
    raise exception 'Only % on the shelf, so you can''t take %.', part.quantity, -amount;
  end if;

  update public.inventory_items set quantity = quantity + amount where id = part_id returning * into part;
  insert into public.inventory_changes (item_id, change, note) values (part_id, amount, coalesce(change_note, ''));
  return part;
end;
$$;

-- Signed-in people only.
revoke all on function public.change_inventory_stock(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.change_inventory_stock(uuid, integer, text) to authenticated;
