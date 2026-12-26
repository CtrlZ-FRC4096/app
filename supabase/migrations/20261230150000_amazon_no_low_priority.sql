-- Purchasing: nothing from Amazon is Order Low Priority. Shipping is free
-- there, so there's no reason to hold an item for the next order.
--
-- Amazon items that are Low Priority now become Order. (Nobody is notified:
-- that only happens for Order Placed and Received.)

update public.purchase_items
  set status = 'order'
  where vendor = 'Amazon' and status = 'order_low';

alter table public.purchase_items
  add constraint purchase_items_amazon_no_low_priority
  check (not (vendor = 'Amazon' and status = 'order_low'));
