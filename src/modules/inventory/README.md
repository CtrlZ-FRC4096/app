# Inventory

Parts, where they live, and how many are left, with a record of who took or added stock.

**So far:** the `inventory_items` table with example parts, a page that lists them, and a low-stock flag and filter that also show on the home page. Anyone can add a part; mentors and admins have an **Edit** button on each part to change its quantity and location, or delete it.

**Product links** (#193): each part can have a link to its product page, the vendor's page for it. Anyone can fill it in when adding a part, and mentors change it with **Edit**. A part with one shows **Product page ↗** under its details, which opens in a new tab. It's optional; when there is one, it must be a whole `https://` link of at most 2000 characters (`checkLink()` in `data.ts`, with the same message as Purchasing's link). The column is added by `supabase/migrations/20261113140000_inventory_items_link.sql`. Who can change it is tested in `supabase/tests/inventory-changes.test.ts`: the trigger that stops students changing anything but the quantity already covers new columns.

**From Purchasing:** when a Purchasing item is put in the shop, its **Add to Inventory** tick adds what arrived to a matching part, or adds a new part. That lives in Purchasing's `data.ts` (see its README); this module's `addItem()` and `changeStock()` do the saving.

**Order more** (#194): every part has an **Order more** button, next to **Take / add**, for anyone on the team. It opens Purchasing's **Add new item** form filled in from the part: its name, vendor, part number and product link, with 1 needed. Nothing is saved until they press Save, so they can change anything first, like the priority and number needed. Purchasing builds the form with `requestFromInventoryItem()` in its own `data.ts`, from the address `#/purchasing/from-inventory/<part id>`. A vendor Purchasing doesn't list (like "MK Battery") is left for them to pick, with Inventory's name for it in the notes.

**Search** (#224): a **Search** box at the top of the list, next to **Low stock only**, narrows it as you type to the parts whose name, vendor, part number or location contain every word typed, ignoring capitals, so "bin e2 bolt" finds the bolts in Bin E2. It works with **Low stock only**: search "bearing" with it ticked to see the bearings running low. When nothing matches, the page says so, with a **Clear the search** button. The matching is `searchItems()` in `data.ts`, which works like Purchasing's.

**Bin labels:** the **Bin labels** button prints a label for each bin, with its name and a QR code. Scanning it with a phone's camera, or the app's own Scan button at the top, opens `#/inventory/bin/Bin%20E2`, which shows only the parts in that bin, with **Take / add** and the rest. (People sign in the first time, then land on the bin.) Tapping a part's location in the list opens the same page. A bin isn't saved anywhere of its own: it's every part with the same location, ignoring capitals and extra spaces (`binsOf()`, `itemsInBin()`), so a renamed bin needs a new label, and a bin with nothing in it has none to print. The codes always open the team site (`binLink()`), wherever they're printed from. They're made by Scouting's `qr.ts`, so there's no package to add. The labels fit Avery 5163 sheets (2" × 4", 10 to a page), laid out by `src/core/LabelSheets.tsx`, which Batteries uses too.

**Last updated:** under each part's details, the list says who changed it last and when, like "Updated Nov 14 at 3:40 PM by Alex Rivera" (`lastUpdatedText()` in `data.ts`). Taking or adding stock, a mentor's **Edit**, and **Add to Inventory** from Purchasing all count; adding a part starts it. The `updated_at` and `updated_by` columns are filled in by a trigger in `supabase/migrations/20261201120000_inventory_items_last_updated.sql`, whatever the app sends, so nobody can put someone else's name on a change. Parts that existed before it start from their newest stock history line, or from when they were added. Tested in `supabase/tests/inventory-changes.test.ts`.

**On a phone,** the list has three columns: each part's location, vendor, part number and product link sit under its name, and the buttons wrap onto a second line, so nothing scrolls sideways.

**Taking and adding stock:** everyone has a **Take / add** button on each part. `changeStock()` in `data.ts` changes the quantity and adds a line to the part's history (the `inventory_changes` table): who, how many, when, and an optional note. On the team site, the app only says "take 2", and the database does both at once with `change_inventory_stock()` (`supabase/migrations/20261231191500_inventory_change_stock.sql`), so when two people change the same part at the same moment, both count. It refuses to take more than are on the shelf. A mentor's Edit that changes the count adds a "Count corrected" line, so the history always adds up. Nobody can edit or delete history lines.

## What it needs to do

- A list of parts with location, quantity and a low-stock level
- Take and add stock, recording who did it and when
- A low-stock flag, and a filter to show only low parts
- ~~Search by name, bin or vendor~~ (done, #224)
- ~~A QR label for each bin that opens it in the app~~ (done)
- Copy the list as CSV, so the data can always leave the app

## Rules

- Anyone signed in can add parts, and take or add stock. Only mentors and admins change a part's name, location, product link or low-stock level, or delete it. The database enforces this with a trigger in `supabase/migrations/..._inventory_changes.sql`, since a column grant would stop mentors too.
- Never save a new quantity worked out in the app: it would overwrite anyone changing the same part at that moment. Use `changeStock()`, which sends the difference. A mentor's Edit does the same with a new count.
- Other modules will read stock levels from this module's `data.ts` (the BOM needs them), so keep its functions simple and tested.

## Where to start

1. ~~Create `data.ts` with an `Item` type and example parts.~~ Done.
2. ~~Show the parts in a table on the page.~~ Done.
3. ~~Add `changeStock()` with tests: it should refuse to take more than are on the shelf.~~ Done.
4. ~~Add the low-stock flag and filter.~~ Done.
5. ~~Add a search box, with `searchItems()` and its test.~~ Done.

Copy the pattern from the [Example module](../example/README.md): a table
and rules in `data.ts`, tests in `data.test.ts`, and the page calling
`data.ts`. Each table also needs a migration in `supabase/migrations/` that
makes it in the team database, with its permission rules and tests; see
[Adding a module](../../../docs/adding-a-module.md). Keep each pull request to
one step.

**Works with:** BOM (reads stock levels), Robot status (shows the low-stock count).
