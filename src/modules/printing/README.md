# 3D printing

The print board: a queue for the team's 3D printer, so any student can see what to print next and how, and run it without asking a mentor.

**Built so far:**

- **Print next.** Parts waiting, soonest due first (the due date on the part's 3D printer stage in the BOM), then whichever was added first. Each shows how many, the filament, the settings, and **Download STL** and **View 3D**.
- **On the printer.** What's printing now and who started it. There can be more than one, for parts printed together.
- **It's finished** asks how many came out good, how many failed and what went wrong. Good ones count through the part's 3D printer stage in the BOM. If more are needed, the job goes back to Print next.
- **Printed lately.** The last two weeks, with what failed and why. **Not printed** undoes a mistake.
- **How to run a print**, folded away at the top: the steps for someone new.

| File | What it does |
|:--|:--|
| `index.ts` | Tells the app about the module. It's in the Build menu, with "Printer free · 3 waiting" on its home page tile. |
| `data.ts` | The `printing_jobs` table, the order of the queue, and the functions that add jobs and move them along. |
| `data.test.ts` | Tests for them. |
| `PrintingPage.tsx` | The page. `#/printing/add/<part id>` opens it with that part picked. |

## How it works with the BOM

- Only custom parts with a **3D printer** stage can be added. In the BOM, those parts show **Add to print queue**.
- A part is on the board once at a time. To print more, change how many.
- `countMade()` in the BOM's `data.ts` moves the stage along. It never lowers a count, so **Not printed** leaves the BOM alone: fix it there by hand.
- Adding a part again fills in the filament and settings from last time.

## Who can do what

The table is made by `supabase/migrations/20261230140000_printing_jobs.sql`, and its rules are tested in `supabase/tests/printing-jobs.test.ts`. Everyone on the team can add, start, finish and change jobs. Student leaders and mentors can take any job off the board; everyone else only jobs they added. The database fills in who did what, and when.

## Still to do

- Things that aren't in the BOM, like jigs and pit tools. They can't be added yet.
- Which printer a job is on, if the team gets another.
- Filament: how much is left on each spool.
- A sign-off for the printer in Training, so a mentor checks someone before they run it alone.

**Works with:** BOM (parts, stages and STL files).
