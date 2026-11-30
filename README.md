# Cadence

A personal workspace for priorities, mood, focused time, daily or one-time activities, and life progress. Cadence is a dependency-free browser application built with static HTML, CSS, and JavaScript. The hosted app opens without a login, and every visitor has a separate workspace stored in their own browser. The source repository can remain private independently of the site's access setting.

[Open Cadence](https://cadence-priority-and-mood.avidpoppy3.chatgpt.site) · [Private source repository](https://github.com/Falling-dust/cadence)

## Run locally

Install Node.js 20 or newer, then run from this folder:

```sh
npm start
```

Open **http://127.0.0.1:4175**. No `npm install` is needed. The preview server listens only on your device. Set the `PORT` environment variable if port 4175 is already occupied. Use the HTTP server instead of opening `index.html` directly; JavaScript modules require a supported origin.

## The five modules

- **Priority map:** choose your mood and current string frequency, capture Business or Matter items, and drag items onto a coordinate map. Urgency increases to the right; importance increases upward. Placed items remain in the library with a dimmed appearance. Their copies on the map remain bright. You can reposition them, edit them, and mark them complete.
- **Mood & strings:** organize Matter items on a musical staff. The lowest level is at the bottom and higher levels appear above it. You define what the levels mean; they are not assigned a psychological or energy meaning. Matter items are shared with the priority module, so edits stay synchronized. Your selected frequency helps identify matching activities.
- **[Focus timer](FOCUS.md):** track and edit time, plan projects and weekly capacity, compare estimates with actuals, and export reports, quotes or a client invoice. The optional browser extension, MCP companion, offline app and file exchange support personal workflows across devices.
- **[Checklist](https://cadence-priority-and-mood.avidpoppy3.chatgpt.site/#checklist):** add a Daily routine or a One-time activity, then click its checkbox or title to mark it done. Click again to reopen it. Each group folds independently and shows how many activities are complete even when closed.
- **Life progress** shows your lifetime in years or the current calendar year in days. Both views use a printable A4 portrait sheet. [Open Life progress](https://cadence-priority-and-mood.avidpoppy3.chatgpt.site/#life)

On the **Priority map**, drag a new or existing card to see its final size, crosshairs, and live urgency and importance (0–100). At an edge the card stays readable; the dot marks the coordinate. Release to place it, press **Esc** to cancel, or choose **Undo** after dropping. For fine adjustments, focus a mapped card and use the arrow keys (2 points) or **Shift + arrow** (10 points). On touchscreens, hold near the top or bottom of the window while dragging to scroll.

On **Mood & strings**, drag a Matter from the collection or the score. The note previews its place among nearby notes, and the level label shows the frequency level and horizontal position (0–100%). Hold near the score’s top or bottom edge to scroll through a long composition. Release to save, press **Esc** to cancel, or choose **Undo** to restore the previous placement. On a focused note, the up and down arrows change its level. The left and right arrows adjust its position by 2 percentage points, or 10 with **Shift**.

The item editor also lets you set the frequency level and score position directly.

## Using the checklist

Choose **New activity**, enter a name, and select **Daily** or **One-time**. The add button inside either group preselects that type. Daily checkmarks clear at midnight in your device’s time zone, including when the tab stays open or wakes from sleep. One-time activities stay checked until you reopen them. The checklist tracks current completion, not a history of every day.

Use the pencil beside an activity to rename it, move it between groups, or delete it after confirmation. Moving an activity preserves whether it currently looks checked. Checklist activities are independent of cards and focus sessions. Your JSON backup includes the activities, checkmarks, and folded groups; older backups open with an empty checklist.

## Using Life progress

In **Life progress**, enter your current age and choose a total lifespan of 1–150 whole years. The lifespan starts at 80. With age-only entry, Cadence adds a year on the anniversary of the day you entered that age. For progress that advances on your birthday, choose the birthday option and type the year, month, and day. For context, the SSA lists U.S. period life expectancies at birth and additional years at age 65. [2026 SSA Trustees Report, Table V.A4](https://www.ssa.gov/oact/tr/2026/lr5a4.html)

Each completed year fills one cell. The outlined cell marks your current year of life. The calendar-year view works without a birthday and marks today among 365 or 366 days. Dates follow your device’s local calendar. For a February 29 birthday, the yearly cell advances on February 28 in a common year. Select a filled year to write or edit a memory. Year 1 spans birth to the first birthday. A marker identifies years with saved memories. Adjusting the age or lifespan keeps memories for years that fall outside the visible grid. Your settings and memories are stored in this browser and included in full workspace backups.

## English and Chinese

Use **English / 简体中文** at the top of any module to switch the interface language. A new browser workspace starts in English. Your choice is remembered on this browser under `cadence.language`, separately from your workspace data, and takes effect immediately without a page reload.

Navigation, forms, help, calendar dates, messages, and snapshot labels follow the selected language. Your item and checklist titles, notes, custom mood text, frequency descriptions, and recorded session titles remain exactly as you entered them. Changing language preserves the current module, filters, draft focus description, and any running timer. JSON backups preserve editable workspace data; importing a backup does not override this browser's language choice.

## Remove a placement without deleting an item

Use **Remove from map** on a map card or in its editor to clear only its priority-map position. The item stays in your collection, becomes bright again, and keeps its notes, custom color, frequency level, and position in the composition. You can also drag a map card back to the collection. Use the immediate **Undo** action to restore the previous map position.

**Delete everywhere** is a separate action with confirmation. It removes the item from the collection and both boards. Recorded focus sessions remain in your history.

## Save a board snapshot

Use **Snapshot** on the priority map or composition board to download a PNG image or an SVG image. Snapshots include the board's current filters, item colors, background opacity, and map card sizes. A composition snapshot includes all active frequency levels, including rows outside the visible scroll area.

Snapshots are images for saving or sharing a view; they do not restore an editable workspace. Use the JSON backup controls in **Your data & preferences** when you want to preserve or move editable items and session history.

## Readability and item colors

Task titles and form controls use larger text, with supporting labels kept readable on desktop and mobile. The layout adapts to narrow screens without reducing task titles to tiny type.

Open an item to choose a preset color, use the native color picker, or enter a six-digit hex color such as `#325e4b`. The chosen color follows the item across the priority map and musical score. Text switches between black and white to remain readable. On the priority map, the library copy remains dimmed after placement. Choose **Automatic** to restore the default colors for that item type.

Each item's **Background opacity** can be set from 0% to 100%. This changes the card background while keeping its text readable. **Map card size** adjusts that item's size from 75% to 150% on the priority map; the collection and composition keep their usual card sizes. The editor preview updates as you adjust the controls, and item changes take effect when you save.

Save a custom color with a name in **My saved colors** to reuse it on other items. You can keep up to 32 saved colors. Saving or removing a palette color takes effect immediately, even if you later cancel editing the item. Removing a saved color does not change cards that already use it. Colors, opacity, map sizes, and the saved palette are included in JSON backups.

## Data and backups

By default, data is saved in this browser's local storage under `cadence.v1`. It is specific to the browser profile and site address. Hosting the application does **not** make your data synchronize automatically. Focus has an optional user-connected file for exchanging Module 3 data. Clearing site data, changing browsers, or moving between the local and hosted URLs will produce a separate workspace.

Open **Your data & preferences → Export and import**. All five modules are selected by default. Choose **Export backup** to download one JSON file containing the complete saved workspace. To share a subset, expand **Modules to export**, check the modules you want, and download the file.

The recipient opens **Import backup**, chooses the JSON file, reviews the modules listed, and confirms. A full import replaces all five modules, including empty ones. It restores the same items, map and score positions, colors, Focus settings and history, checklist, life timeline, and year memories. A running timer keeps its original start. Daily checkmarks and life progress follow the recipient’s local date. Interface language and device permissions stay personal.

A partial import replaces the selected modules. **Priority map** and **Mood & strings** share Matter items, mood, frequency levels, and the saved palette. Importing either board replaces those shared records, removing Matters absent from the file from both boards. A map-only file preserves matching Matters’ existing score positions. A score-only file preserves local Business items and matching Matters’ map placements. If a Business item’s level exceeds the imported scale, it moves to the highest available level. Select both boards to transfer both sets of positions. Standalone Focus exports can also be imported here.

Existing saved workspaces and version-one backups remain compatible. Items created before custom colors were introduced use Automatic colors until you choose one. Older items default to 100% opacity and 100% map size; older backups start with an empty saved palette.

## Source layout

```text
dist/index.html     App shell and metadata
dist/app.js         Navigation, shared item library, priority map, string score
dist/i18n.js        Language preference, translations, and locale helpers
dist/styles.css     Responsive visual design
dist/language.css   Language switch and Chinese typography
dist/colors.js      Item palette and text-contrast calculations
dist/colors.css     Custom color cards and color-picker controls
dist/appearance.css Opacity, map sizing, and saved palette controls
dist/layout.js      Keep resized cards inside map bounds
dist/snapshots.js   Local PNG and SVG board snapshot export
dist/store.js       Shared state, validation, persistence, imports and exports
dist/workspace-transfer.js  Module selection and shared-board import rules
dist/transfer-dialog.js     Backup selection and import preview in Settings
dist/focus.js       Tracking, session calendar and Focus navigation
dist/focus-*.js     Planning, reports, import/export, file sync, and reminders
dist/companions/    Local Node MCP companion and packaged desktop browser extension
companions/browser/ Reviewable browser extension source
dist/sw.js          Offline app shell
dist/focus.css      Focus module styles
dist/checklist.js   Activity editor, collapsible groups, and daily rollover
dist/checklist.css  Checklist layout, checkboxes, and small-screen navigation
dist/life.js        Lifetime and current-year sheets and settings
dist/life-model.js  Calendar calculations and life settings validation
dist/life.css       Responsive A4 sheet and print layout
dist/dates.js       Local calendar dates shared by the checklist and timer
scripts/serve.mjs   Local static server
tests/             State-model tests
```

The priority and string boards share item records. Map coordinates, string level, and score position are separate properties, so organizing an item in one module does not remove it from the other. Timer sessions retain their own titles and timestamps, preserving history when task text changes.

## Verification

```sh
npm test
```

The state tests use Node's built-in test runner. Browser smoke tests additionally use Playwright and a local Chromium-compatible browser; `scripts/browser-test.mjs` documents the optional executable/package overrides. No remote service is required for ordinary app use.

With the local server running, use `npm run test:browser` to exercise dragging, safe map removal and undo, shared items, colors, PNG/SVG snapshots, backups, timers, responsive layout, and readable text sizes. Screenshots and exported snapshot samples are saved in the ignored `artifacts/` folder.

Run `npm run test:map` to verify live placement, Undo, cancellation, and scaled cards with mouse and touch.

Run `npm run test:score` to check live note placement, overlapping notes, cancellation, Undo, and scrolling through a long score.

Run `npm run test:language` against the same local server to verify both languages, saved preferences, unchanged personal data, Chinese forms and exports, timer continuity, and the mobile language switch.

Run `npm run test:appearance` to verify live appearance previews, saved color reuse, opacity and map sizing, legacy backups, snapshot exports, and readable controls on narrow screens.

Run `npm run test:checklist` to exercise checking and reopening activities, local midnight and wake from sleep, folding, edits, backup replacement, keyboard controls, and the bilingual mobile layout.

Run `npm run test:life` to check the A4 sheets, both age-entry methods, year memories, date boundaries, and bilingual mobile layout.

Run `npm run test:transfer` to verify full and selective downloads and restores across isolated browser profiles.

Run `npm run test:focus`, `npm run test:connections`, and `npm run test:portable` for the full planning-to-invoice workflow, calendar feeds and reminders, installation, offline tracking, and file conflict handling. Rebuild the downloadable extension after changes with `python scripts/build-companions.py`.

The `.openai/hosting.json` manifest describes the static Site deployment. The files in `dist/` can also be served by any conventional static web host.
