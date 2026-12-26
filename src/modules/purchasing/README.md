# Purchasing

What the team needs to buy, from asking for it to it being in the shop. It replaces the **BOM List** in Slack's build parts channel ([#66](https://github.com/CtrlZ-FRC4096/app/issues/66)).

This list is typed in by hand. It's **separate from the BOM**, which comes from Onshape: anything the team needs to order goes here, whether or not it's in a robot's CAD.

## Built so far

- **The Slack list's columns:** name, status, vendor, type, link, part/item number, number needed, price, requested by and notes.
- **Its 10 statuses, in order:** Wait to Order, Order Low Priority, Order, Order High Priority, Order Placed, Out of Stock, Backordered, Received, In Shop, Cancel Item.
- **Its views:** **Current** (what's in progress, newest first under "In progress", with each item's status shown; it includes Backordered), **All**, **By status** and **By vendor**.
- **Search** (#75): narrows every view to items whose name, vendor, type, part number or notes contain every word typed.
- **Adding a new item:** the **Add new item** button at the top, next to Search. You pick its priority (Wait to Order, or one of the three "Order" statuses).
- **No Low Priority on Amazon:** shipping is free there, so nothing waits for the next order. The form leaves Order Low Priority out for Amazon, and picking Amazon turns it into Order (`allowsLowPriority()`, `pickVendor()`). The database refuses it too (`supabase/migrations/..._amazon_no_low_priority.sql`).
- **Duplicate** (#76) on an item opens **Add new item** filled in from it, to buy it again.
- **Changing an item:** tap it to open it. Delete takes two presses.
- **Share** on an item copies a link to it (`itemLink()`), to send to someone on the team. Opening the link (after signing in, if they need to) opens that item, through the `#/purchasing/item/<item id>` address.
- **Who can do what** (#78): anyone on the team asks for things, and changes anything about a request, including its priority. Once an item is ordered (Order Placed or after), only mentors and purchasers change anything about it: everyone else sees it as text, with Close instead of Save. Only mentors, admins and **purchasers** place an order (Order Placed) or move it on (Out of Stock, Backordered, Received, In Shop, Cancel Item), fill in the order details, and delete an order. Students can still delete a request. Mentors and admins choose the purchasers with the **Purchaser** tick on the Members page (#144), using `setBuyer()`, `canChooseBuyers()` and `canBeBuyer()` from `data.ts`.
- **Mark as received and Put in shop:** student leaders can say an order has arrived and put it away. When they open an order that's on its way (Order Placed, Out of Stock or Backordered), they see it as text like other students do, with a **Mark as received** button (`receiveItem()`); once it's Received, a **Put in shop** button (`shelveItem()`). `canReceive()` says who. Each moves the order one step and changes nothing else, and whoever asked for it gets the usual notification. They can't skip a step, move it back, or change anything else: mentors and purchasers do that, and use the Status box as before. The database rule is in `supabase/migrations/20261120120000_purchase_items_leaders_receive.sql`, tested in `supabase/tests/purchasing-orders.test.ts`.
- **Add to Inventory:** when an item moves to In Shop (a leader's Put in shop, or a mentor or purchaser picking In Shop), the form shows an **Add to Inventory** tick. It finds the Inventory parts it might be (`matchParts()`), strongest first: the same vendor and part number (Inventory's "AndyMark" is Andy Mark), the same part number from any vendor, the same product link, then the same name. Part numbers ignore capitals, spaces and dashes; links ignore "www." and a trailing slash. With a match, it starts ticked on the best one; with none, unticked, since one-off parts don't go on a shelf (`planFor()`). People can pick another part, or **A new part** with its name, vendor, part number and where it lives. **How many single parts go on the shelf** starts as the number needed, and is counted in single parts: a pack of 100 is 100. Saving adds that many to the part's stock with an "Arrived (from Purchasing)" history line, or adds the new part, through Inventory's `data.ts`. `checkPlan()` checks it first, so nothing is saved if it can't be done. Anyone on the team can add parts and stock, so there's no new database rule for this.
- **Order details**, at the bottom of an item's form: **Ordered by** (filled in with whoever moves an item to Order Placed, as soon as they pick it in the form (`pickStatus()`), and by the database when it's saved, unless they pick someone else), **Date ordered** (filled in with today's date when they pick Order Placed, by `pickStatus()` too, and it can be changed), **Shipped to**, **Estimated arrival** and **Tracking number** (up to 200 characters, empty if there isn't one), set by whoever places the order. The form only shows them once the status is Order Placed or later (`orderFieldsShown()`), unless one is already filled in. Only mentors and purchasers fill these in; everyone else sees them as text.
- **Order these** (ordering a vendor's items together): in the **By vendor** view, mentors and purchasers see **Order these** on each vendor that has items waiting (Order High Priority, Order or Order Low Priority; not Wait to Order). It lists that vendor's waiting items, all ticked, highest priority first (`waitingByVendor()`), with the number needed, price and a total (`orderTotalText()`). **Copy as CSV for the cart** copies the ticked items' part numbers and quantities, to paste into the vendor's quick order page (`cartCsv()`; items with no part number are left out, and it says how many). Each item with a link has **Product page ↗**. Amazon has nowhere to paste a list, so there (`takesCartCsv()`) the cart CSV is left out and each item has **Open on Amazon ↗** instead, to add to the cart one at a time. **Copy full CSV** copies name, part number, quantity, price, link and who asked, for records (`orderCsv()`). After ordering on the vendor's site, **Mark as ordered** moves every ticked item to Order Placed with the same Ordered by, Date ordered, Shipped to, Estimated arrival and Tracking number (`markOrdered()`). Nothing is saved unless every ticked item is still waiting; after that, if one can't be saved, the message says which, and which were already saved. Each requester gets the usual notification. There's no new table or database rule: the database already refuses anyone else placing an order. A mentor and the purchasers still need to agree whether this is enough, or whether orders should be their own table.
- **Arrives and Late:** an order on its way shows "Arrives Nov 12", and a **Late** tag once that date has passed and it still isn't received. The BOM shows the same.
- **Ordered and tracking:** an item with a date ordered shows "Ordered Nov 10" in the list (`orderedText()`), next to "Arrives Nov 14". If it has a tracking number, its **Copy tracking** button copies it, for anyone on the team. When the number looks like a UPS, USPS or FedEx one, there's also a **Track on UPS ↗** (or USPS, FedEx) link to the carrier's own tracking page, in the list and in the item's form (#225, step 1). `carrierFor()` works out the carrier from the number's shape (UPS: `1Z` and 16 more; USPS: 20 to 22 digits starting with 9, or 2 letters, 9 digits and `US`; FedEx: 12, 15 or 20 digits), ignoring spaces and dashes, and `trackingLink()` makes the link. Any other number just has Copy tracking. No keys are involved: live status from the carriers (#225, steps 2 to 4) needs a mentor and a server function.
- **From the BOM** (#80): a COTS part's **Purchase** button opens **Add new item** filled in from the part (name, vendor, product page link, vendor part number, quantity, and its system as the type), linked to the part. The BOM then shows the request's status, with a link to it here. The BOM's vendor names are matched to the list in `vendorFor()`.
- **From Inventory** (#194): a part's **Order more** button opens **Add new item** filled in from it (`requestFromInventoryItem()`): name, product link, vendor part number, and 1 needed. Its vendor is matched to the list with `vendorFor()`, so "AndyMark" becomes Andy Mark; a vendor that isn't on the list is left to pick, with Inventory's name for it in the notes. The page reads the part through Inventory's `data.ts`. If the part isn't found, Purchasing opens as normal.
- **Prices:** Price each is what one costs, and it can be left empty. The list and the form work out the line's total from it and Number needed, like "$12.50 each · $50.00 total" (`priceText()`), so the two can't disagree. Everyone on the team sees prices. Anyone can fill one in or change it while an item is being asked for; once it's ordered, only mentors and purchasers can change it, like everything else about an order. Shipping, tax and a total for a whole order aren't built yet.
- **Requested by** is always whoever filled in the form (everyone signs in with Slack). Nobody can pick someone else or change it later, not even a mentor. Importing the Slack list (step 3) will need a mentors-only way to keep its names.
- **Notifications** (#93): when a request is ordered (Order Placed) or arrives (Received), whoever asked for it gets a notification in the bell, which opens the item, and on each device where they turned on phone notifications. Nobody gets one for their own change. People can switch these off with **My requests** under "What to notify me about" on the Notifications page (#155); it's listed in `index.ts`. The database adds them (`supabase/migrations/..._purchase_notifications.sql`, and `..._notification_settings.sql` for the switch, tested in `supabase/tests/purchase-notifications.test.ts`), so demo mode doesn't show them. Phone delivery uses the saved notification row, so people who switched off **My requests** get no phone push either.
- **Receipts** (#79): once an item is ordered (#168), mentors and purchasers can open it to add a PDF or photo of its receipt, or several. **Add receipt** appears as soon as they pick Order Placed or a later status in the form, along with the other order fields. Existing receipts stay visible if the status goes back to asking; they can still be opened and deleted. On a phone, **Add receipt** offers the camera as well as files. Up to 10 MB each. See [Receipts](#receipts).
- The home page tile shows "3 to order now (1 high priority)".
- **Needs attention** on the home page (`purchasingNotices()`) has a line for High Priority items waiting to be ordered, and one for orders past their estimated arrival. Everyone sees them.

The statuses, vendors and types are lists at the top of `data.ts`, so they're easy to change. Vendors and types can change freely. A new status also needs a migration, because the database checks them.

| File | What it does |
|:--|:--|
| `index.ts` | Tells the app about the module: it's in the Build menu, with the home page tile's status, its Needs attention lines and its one kind of notification (My requests). |
| `data.ts` | The lists, the `purchase_items` table and its example rows, the views, the checks, adding, changing and deleting items, and receipts. |
| `data.test.ts` | Tests for `data.ts`. |
| `PurchasingPage.tsx` | The view switch and search, the items under each heading, and item forms. Its address can open a request from a BOM part (`#/purchasing/from-bom/<part id>`) or an Inventory part (`#/purchasing/from-inventory/<part id>`), or an item (`#/purchasing/item/<item id>`). |
| `receipt-image.ts` | Browser image resizing and encoding. Its settings are 2560px on the longest edge and WebP at 0.85 quality; it never crops, stretches or upscales. |
| `receipt-image.test.ts` | Tests for the resizing and output-type behavior. |
| `VendorOrder.tsx` | **Order these**: one vendor's waiting items to tick, open or copy as CSV, and mark as ordered together. |
| `Receipts.tsx` | Receipt rows, the file picker, and the local preview before adding a photo. Uploads go through the data functions, not directly from the page. |

The tables are made by `supabase/migrations/20261102180000_purchase_items.sql`, `..._purchasing_orders.sql` (purchasers, Ordered by, Shipped to and who changes orders), `..._purchase_items_bom_part.sql` (the link to a BOM part), `..._purchase_items_estimated_arrival.sql`, `..._purchase_items_price.sql`, `..._purchase_items_ordered_tracking.sql` (Date ordered and Tracking number) and `..._purchase_items_leaders_receive.sql` (student leaders marking orders Received). The database's check on orders names each column, so a new order detail has to be added to it in a new migration, as `..._purchase_items_ordered_tracking.sql` does. Their permission rules are tested in `supabase/tests/purchase-items.test.ts` and `purchasing-orders.test.ts`. Receipts have their own migration and tests: see [Receipts](#receipts).

## Receipts

Receipts can show card digits, addresses and names, so:

| Who | See that an item has one | Add | Open | Delete |
|:--|:--|:--|:--|:--|
| Anyone on the team | Yes | | | |
| Purchasers | Yes | Yes | Yes | Yes |
| Mentors and admins | Yes | Yes | Yes | Yes |

- The files are in the **private** `purchase-receipts` storage bucket, made by `supabase/migrations/20261106120000_purchase_receipts.sql` with its rules, and `20261107120000_purchasers_manage_receipts.sql` lets purchasers open and delete. Those rules are tested in `supabase/tests/purchase-receipts.test.ts`.
- **Opening** one makes a signed link that stops working after 60 seconds. Anyone who has that link can use it until then, so don't paste it anywhere.
- **Only exact file types** are allowed (PDF, JPEG, PNG, WebP, HEIC), never all of `image/*`: SVG images can run code when they're opened.
- `purchase_receipts` has a row for each file, which is how students can see an item has a receipt. It never holds the file's own name, which can have personal details in it.
- **An item with a receipt can't be deleted** until a mentor or purchaser deletes the receipt. It's a record of what was spent. Cancel the item instead.
- Demo mode has no file storage: adding a receipt saves only the row, and Open says so.

### Photo compression (#190)

- A supported photo is resized proportionally to at most **2560px** on its longest edge and encoded as **WebP at 0.85 quality**, using the browser's built-in image tools. Crop, stretch and upscaling are never done. Camera orientation is preserved, and the generated filename comes from the encoded type, not the original filename.
- `prepareReceipt()` in `data.ts` checks the raw type and size before decoding. It offers the compressed image only if it is genuinely smaller and is still an allowed type and size. Otherwise it preserves the original. PDFs never go through image compression.
- If the photo changed, nothing uploads until the person inspects the compressed preview, including **Open full-size preview** for close inspection, and chooses **Use compressed photo**, **Keep original** or **Cancel**. Check dates, amounts and small print: a smaller file is not automatically an acceptable receipt. If the browser cannot decode or preview a format such as HEIC, the unchanged original can be used within the same rules.
- Choosing **Keep original** uploads the original without lossy re-encoding. Cancel uploads nothing. An upload failure leaves the selection available for retry. Temporary local preview URLs are revoked when no longer needed.
- The actual chosen file goes through the existing `addReceipt()` path into the same private **`purchase-receipts`** bucket, with matching path extension, MIME type and byte count. There is no new provider, database migration or secret key for this feature.

**Capacity and backups:** if more Storage is needed later, a mentor can evaluate upgrading Supabase rather than migrating providers. Its daily **database** backups do not include objects uploaded through Storage, so bucket files need a separate backup and restore plan ([documentation](https://supabase.com/docs/guides/platform/backups)).

## Still to do (#66)

2. **Ordering details:** totals for a whole order, with shipping and tax, and receipts added once for a whole order. These would need orders to be their own table (`purchase_orders`) that items belong to. (Ordered by, Date ordered, Shipped to, Estimated arrival, Tracking number, prices, and Order these with Copy as CSV for one vendor's items are done.)
3. **Import from Slack:** a mentors-only import of the BOM List's JSON export. Don't commit the real export.
4. **Receipts from the Slack list:** the export only has Slack file ids, so old receipts can't come across automatically. Decide whether to download them by hand or leave them in Slack (#79). The Slack list's other files aren't built yet.
5. **The BOM:** asking for the parts #17 finds short, taking away what's already on the shelf. (The Purchase button and status are done.)

## Rules

- Prices are a column here because a mentor decided the whole team can see them: they're public on vendors' sites. If that ever changes, they'd need their own table that only mentors can read, because the database's rules work on whole rows.
- Example data is made up. Never commit the real Slack export: it has Slack user IDs, prices and receipts, and this repo is public.

Copy the pattern from the [Example module](../example/README.md). Keep each pull request to one step.
