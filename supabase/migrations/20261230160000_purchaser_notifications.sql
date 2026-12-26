-- Purchasing: tell the people who place orders when there's something to
-- order, in the app and on their phones.
--
-- When: an item is added as Order or Order High Priority, or its priority
-- is raised to one of those. Not for Wait to Order or Low Priority, not when
-- the priority goes down, and not when an order is moved back to Order.
--
-- Who, unless they made the change themselves or their access is off:
--   - purchasers, unless they switched off Purchasing -> "Items to order"
--     on the Notifications page.
--   - mentors and admins, only if they switched it on. They have their own
--     key, because a switch has one default for everyone who sees it.
-- The defaults here must match `on` in src/modules/purchasing/index.ts.

create function private.notify_purchasers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (member_id, title, body, url, topic)
  select
    m.id,
    left(case new.status when 'order_high' then 'High priority to order: ' else 'To order: ' end || new.name, 100),
    -- Like "2 from Amazon · Riley Park", with who asked for it.
    left(concat_ws(' · ', new.quantity || ' from ' || new.vendor, (select r.name from public.members r where r.id = new.requested_by)), 500),
    './#/purchasing/item/' || new.id,
    'purchasing.to_order'
  from public.members m
  where m.active
    -- (The SQL editor has no auth.uid(), so its changes still send one.)
    and m.id is distinct from auth.uid()
    and case
      when m.role in ('mentor', 'admin') then private.wants_notification(m.id, 'purchasing.to_order_mentors', false)
      else exists (select 1 from public.purchasing_buyers b where b.member_id = m.id)
        and private.wants_notification(m.id, 'purchasing.to_order', true)
    end;
  return null;
end;
$$;

revoke all on function private.notify_purchasers() from public, anon, authenticated;

create trigger notify_purchasers_of_new_item
  after insert on public.purchase_items
  for each row
  when (new.status in ('order', 'order_high'))
  execute function private.notify_purchasers();

create trigger notify_purchasers_of_raised_item
  after update of status on public.purchase_items
  for each row
  when (
    (new.status in ('order', 'order_high') and old.status in ('wait', 'order_low'))
    or (new.status = 'order_high' and old.status = 'order')
  )
  execute function private.notify_purchasers();

create trigger send_to_order_push
  after insert on public.notifications
  for each row
  when (new.topic = 'purchasing.to_order')
  execute function private.send_purchase_notification_push();
