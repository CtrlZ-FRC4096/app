# 3D printing

The print board: a queue for the team's 3D printer, so any student can see what to print next and how, and run it without asking a mentor.

**Built so far:**

- **Print next.** What's waiting, soonest due first (for a robot part, the due date on its 3D printer stage in the BOM), then whichever was added first. Each shows how many, the filament, the settings, and **Download STL** and **View 3D**.
- **Things that aren't in the BOM,** like jigs and pit tools. **Add something to print → Something else** asks what it is, and optionally for a link to its file and when it's needed. The board shows **Open the file** instead of Download STL.
- **On the printer.** What's printing now and who started it. There can be more than one, for parts printed together.
- **It's finished** asks how many came out good, how many failed and what went wrong. For a BOM part, good ones count through its 3D printer stage in the BOM. If more are needed, the job goes back to Print next.
- **Printed lately.** The last two weeks, with what failed and why. **Not printed** undoes a mistake.
- **How to run a print**, folded away at the top: the steps for someone new.

| File | What it does |
|:--|:--|
| `index.ts` | Tells the app about the module. It's in the Build menu, with "Printer free · 3 waiting" on its home page tile. |
| `data.ts` | The `printing_jobs` table, the order of the queue, and the functions that add jobs and move them along. |
| `data.test.ts` | Tests for them. |
| `PrintingPage.tsx` | The page. `#/printing/add/<part id>` opens it with that part picked. |

## How it works with the BOM

- Of the parts in the BOM, only custom ones with a **3D printer** stage can be added. In the BOM, those parts show **Add to print queue**.
- A part is on the board once at a time. To print more, change how many.
- Something that isn't in the BOM never changes it. In `printing_jobs` it has a `name` and no `part_id`; a BOM part is the other way round, and the database checks that.
- `countMade()` in the BOM's `data.ts` moves the stage along. It never lowers a count, so **Not printed** leaves the BOM alone: fix it there by hand.
- Adding a part again fills in the filament and settings from last time.

## Who can do what

The table is made by `supabase/migrations/20261230140000_printing_jobs.sql` (and `20261231143700_printing_jobs_not_in_bom.sql`, for things that aren't in the BOM), and its rules are tested in `supabase/tests/printing-jobs.test.ts`. Everyone on the team can add, start, finish and change jobs. Student leaders and mentors can take any job off the board; everyone else only jobs they added. The database fills in who did what, and when.

## Still to do

- Which printer a job is on, if the team gets another.
- Filament: how much is left on each spool.

**Works with:** BOM (parts, stages and STL files).
