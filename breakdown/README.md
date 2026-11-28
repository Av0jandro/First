# Script Breakdown

Turns a screenplay into a production breakdown, a shooting schedule, a Day out
of Days and a budget, all in the browser. Nothing is uploaded anywhere.

## Getting started

1. Open `breakdown/index.html` in Chrome, Edge or Firefox. There is nothing to install.
2. **Import script**, or ⋯ → *Paste script text*, or *Try the sample script*.
3. Go through the scenes on the **Breakdown** tab and correct what the app found.
4. Check the **Schedule**, then read the **Budget**. **Export Excel** gives you everything as a workbook.

## What it reads

| Format | Notes |
|--------|-------|
| PDF | Must have selectable text (not a scan). Scene numbers in the margins, page numbers, `(MORE)` and `CONTINUED` are recognised. Scene lengths are measured from the real page positions. |
| Final Draft `.fdx` | Uses Final Draft's scene numbers, lengths and summaries when the file has them. |
| Fountain / `.txt` | Standard [Fountain](https://fountain.io) rules: headings start with `INT.`/`EXT.`, character names in capitals on their own line. |
| Word `.docx` | Uses screenplay paragraph styles (Scene Heading, Character, Dialogue...) or indentation when there are no styles. |

Scene headings in Serbian (`ЕКСТ. УЛИЦА - НОЋ`, `INT. STAN - DAN`) are understood too.

## The breakdown

Every scene gets a breakdown sheet with the standard categories, colour-coded
like a marked-up script:

Cast · Background · Stunts · Picture vehicles · Props · Weapons · Special effects ·
Visual effects · Wardrobe · Makeup/hair · Animals · Music · Sound · Set dressing ·
Greenery · Special equipment · Security · Additional labor · Miscellaneous · Notes

What is found automatically:

- **Cast**: every speaking character, numbered by how many scenes they are in
  (1 = lead). Characters seen but not speaking are found by name in the action,
  and new ones introduced with an age, e.g. `OLD FISHERMAN (70s)`.
  Characters who are only heard (`V.O.`, phone) are marked as not on set.
- **Words in CAPITALS** in the action (the screenwriter's convention for things
  that matter): props, or sound cues when they are sounds (`the phone RINGS`).
- **Keywords**: vehicles, animals, weapons, stunts (fights, falls, crashes),
  weather and effects (rain, smoke, explosions, gunfire, breaking glass),
  wardrobe, makeup (blood, bruises, tattoos), music, background (crowds,
  patrons, `two waiters` → 2 people).

It is a first pass, not the final word: review every scene.

- **Select words in the script** and pick a category to tag them.
- Add elements by name under the boxes; remove them with ×.
- Set how many people each background group is.
- The **Elements** tab lists everything across the script: rename, change
  category, merge duplicates ("Van" into "Delivery van"), renumber cast and set
  a cast member's pay tier.

## Schedule and Day out of Days

**Auto-schedule** groups scenes by location and day/night, aiming for the pages
per day you set (default 4), with at most N locations per day, and never mixing
day and night work. Scenes longer than a day are split over several days. Drag
strips between days to change it; strips are coloured the usual way (white
INT day, yellow EXT day, blue INT night, green EXT night).

The **Day out of Days** shows each actor's work (SW, W, WF, SWF), holds (H),
and drop/pick-ups (PW) when the gap is longer than the "drop after" setting.

## Budget

The budget follows the breakdown and the schedule:

- **Cast**: each actor's paid days from the Day out of Days (holds included
  unless you turn that off) times the rate for their tier (lead, supporting,
  day player, voice).
- **Breakdown elements**: background by person-days, vehicles, animals,
  stunts, effects and special equipment by the days they are used, VFX by
  scene, props, wardrobe, makeup and music as allowances.
- **Crew, equipment, locations, transport, catering, office, post**: from a
  standard chart of accounts, driven by shoot days, shoot weeks, prep/wrap/post
  weeks, number of locations and sets, and meals per person-day.
- **Fringes** on labor lines and **contingency** on top.

The rates are examples for a low-budget independent feature. Change them under
*Rates by category* and *Assumptions*, or type over any line's amount, units or
rate (↺ puts the calculated value back). *exclude* leaves a line out; *+ Add
line* adds your own. Set the currency symbol under *Assumptions*.

## Exports

- **Export Excel**: Scenes, Breakdown (one row per scene, one column per
  category), Elements, Locations, Schedule (stripboard), Day out of Days,
  Budget Top Sheet and Budget Detail. The budget sheets use formulas, so you can
  keep working on them in Excel.
- ⋯ → **Print breakdown sheets**: one page per scene.
- ⋯ → **Print this view**: the current tab (schedule, DOOD, budget).
- ⋯ → **Download project file** / **Open project file**: save your work or move
  it to another computer. The project is also kept in this browser.

## Development

Plain HTML, CSS and JavaScript, no build step. Uses the SheetJS and pdf.js
copies in `../vendor/`.

```
js/script.js    screenplay parsing (Fountain, FDX, PDF positions, DOCX) and page eighths
js/elements.js  breakdown categories and automatic element detection
js/schedule.js  auto-schedule, day stats, element usage, Day out of Days, dates
js/budget.js    chart of accounts and budget calculation
js/app.js       the user interface, import, Excel export, printing
js/sample.js    the sample script (same text as samples/night-shift.fountain)
```

Tests (Node 18+), from the repository root: `npm test`.

### claude.ai artifact version

The same app runs as a claude.ai artifact. `node breakdown/tools/build-artifact.js <dir>`
builds the files to publish (page with the stylesheet inlined, `js/`, `vendor/`).
Inside an artifact, files are saved through the artifact's download capability,
printing is hidden (artifacts can't print), and confirmations use the page's own dialog.
