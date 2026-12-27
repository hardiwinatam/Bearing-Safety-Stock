# MCCI Electrical Bearing Management System

A browser-based workspace for the Electrical Section to manage equipment, bearing identification, inventory, maintenance planning, and spare motor records. The company data is published with the site in one encrypted file. Each device asks for the team password, and asks again after 12 hours without use.

Never commit company workbooks, decrypted data or the password. Excel workbooks are excluded by `.gitignore`.

## Requirements

- Node.js 20.19+ or 22.12+
- npm

## Built-in data

`public/built-in-data.json` holds the data, compressed and encrypted with AES-256-GCM. The key comes from the team password through PBKDF2-SHA-256 with 600,000 rounds. Only the publish time can be read without the password. The file is public, so anyone can try passwords against it: use a long random password.

To publish new data:

```bash
npm run data -- "stock.xlsm" "motor database.xlsx" "LONG TERM PM MOTOR OVERHAUL.xlsx"
npm run data -- "MCCI_Bearing_Database.xlsx"   # or one workbook exported from the app
```

The command asks for the team password (or reads `MCCI_DATA_PASSWORD`), then rewrites the file. Commit it and deploy. Add `--new-password` to change the password; every device then asks for the new one.

On each device:

- The opened data and the key are kept in the browser's local storage. The password is asked again after 12 hours without use, after **Lock this device**, and after the password changes. Locking removes the key and the published data. Changes made on the device stay in its local storage, unencrypted, behind the password screen.
- A device without changes of its own takes newly published data by itself. A device with its own changes keeps them and offers a button to load the newer data.
- Edits stay on the device where they were made. To give them to everyone, export the workbook, run `npm run data` with it, and deploy.
- Changing the password does not remove data that a device has already opened.

## Local development

```bash
npm install
npm run dev
```

The application opens with the built-in data after the team password is entered. Without `public/built-in-data.json` it opens with empty registers.

## Excel workflow

1. Download the blank `MCCI_Bearing_Database_Template.xlsx` from the application, or use the current company workbook.
2. If starting from the template, populate its 12 required sheets with approved company records.
3. Use **Import Excel** to load the workbook. The app checks every required sheet and column before replacing the current workspace.
4. Search or edit records in the relevant registers. The workspace is saved in this browser's local storage and is available to other tabs on the same browser profile and computer. It is not uploaded to a server or OneDrive.
5. Use **Export Excel** to download `MCCI_Bearing_Database.xlsx`, then manually upload it to the company OneDrive. If local browser storage is unavailable or full, the app displays an error and the workbook should be exported.

The importer preserves required and additional worksheets, their row data, and additional columns when exporting. It does not preserve Excel formatting, formulas, macros, or workbook-level features; keep a copy of the source workbook and validate exports before operational use. The blank template contains column headings only. Actual equipment, bearing mappings, stock levels, supplier details, and maintenance history must come from approved company records; do not infer or fabricate them.

The three MCCI source workbooks can also be selected together with **Import Excel**. The app reads them locally in the browser. `ALL MOTOR rev EDMS sept 2020` is the sole source for the equipment register; technical motor details and Motor Grade are stored directly on each equipment record, duplicate tags are consolidated, and overhaul-only tags are not added as equipment. Its unique-tag count is a register total, not a confirmed active-motor count, because the source has no consistent active/in-service flag. Equipment types remain distinct: induction motors, Cyclo gearboxes, and Biere combinations are not collapsed into one motor category. `Overhaul Motor (rev.final)` supplies the overhaul tracker; tag punctuation differences are reconciled only when the normalized tag has one unambiguous motor match, and other unmatched tags remain unlinked. The grade rule assigns A (including 1A/2A) to SDM and B/C/D (including numbered variants) to Daily; unsupported, mixed, or missing grades stay marked `Grade review` and do not produce committed demand. This explicitly treats numbered variants as the base letter grade. The tracker's original `Daily/SDM` label is retained in `Source Overhaul Class` for audit, and disagreements are reported as import warnings. `Maintenance Strategy`, `Last Execute`, `Next Execute`, and yearly SDM/Daily tracker columns are preserved. The columns headed by a year alone (2005, 2006, …) record finished overhauls with an `O` (sometimes `V`); each mark becomes one year-only overhaul history event. The current year is kept as history but is not compared with full years. The `SDM 2024`/`Daily 2024`-style columns are the plan for that year and are read only when the year columns are missing. Motors marked as demolished get a cancelled schedule, so they create no demand. `Last Execute` is retained as a fallback history record but is not treated as a covered tracker year for statistical demand. `Laporan Stok` supplies bearing inventory, stock-code count, on-hand unit total, and source safety-stock values. `MOTOR SPARE 2021.rev1` supplies spare motors. Bearing-code matches that are missing or ambiguous remain marked for review; labels such as “No at name plate” are tracked as unidentified instead of being added as bearing codes. Unrecognized spare-motor availability values are kept as source labels rather than interpreted. Year-only schedule/history values stay year-only; no exact dates, bearing replacement quantities, supplier lead times, or reorder thresholds are invented. The imported workspace persists only in the browser's local storage until exported.

## Business rules

- An overhaul whose planned date has passed stays in the stocking target until it is completed or cancelled, or the tracker shows a later overhaul. Overhauls planned before last year are listed for checking and are not in the target.
- A work order adds demand only if it is an overhaul inside the 12-month window. SDM work orders wait for a planned shutdown, like SDM schedules. A work order and its schedule count once, and so do bearings reserved for that work order.
- Stock In is taken off the open order quantity first. Use a Stock Adjustment for returned stock.
- A blank on-hand quantity is unknown, not zero, and shows "Review data".
- A motor bearing is linked to a stock item only when the code is the same. A joined suffix (22222E and 22222EK) or a different clearance (C3) is left for review.

- DE/NDE and Load Side/Fan Side are distinct position labels. Load Side and Fan Side are preserved exactly from source data and are not converted to DE/NDE.
- Overhaul bearing demand is generated only for equipment whose type is Induction Motor. A mapping linked to a real stock code is included even while verification is pending, and is flagged for review; unidentified OBS labels and rejected mappings are excluded. Cyclo and Biere are not treated as induction motors.
- Motors in area PET are not managed here. The import leaves them out (`excludedAreas` in `src/lib/companyImport.ts`); bearings in stock and spare motors from that area stay.
- Equipment and bearing-position assignments use Equipment ID; Bearing Specification displays those assignments together with the reusable bearing master catalog. Each bearing master code is stored once and may be linked to many equipment records.
- Gearbox demand is not automatically included in the motor overhaul replacement policy.
- Unidentified bearing positions remain registered and are excluded from demand until a stock-code match is established.
- Every mapped bearing position contributes its configured quantity to each overhaul event because bearings are replaced at overhaul. Load Side and Fan Side remain separate labels from DE and NDE.
- Daily overhaul schedules contribute mapped demand by the source's next execution year/date. For imported schedules, class is derived from Motor Grade: A variants are SDM and B/C/D variants are Daily; tracker class conflicts are preserved for review. SDM demand remains conditional until a plant shutdown year/date is entered in `Planned Shutdown`; missing or unsupported grades are shown for review and excluded from committed demand.
- Inventory position is on hand + on order − reserved. Stock-out and reservation transactions cannot create negative stock; a signed Stock Adjustment requires an authorizing name.
- Spare motor compatibility is a separate assessment; approval requires every listed electrical/mechanical check to pass, a suitable operational assessment, and an approver. Only approved, available, compatible motors are recommended.
- Forecast recommendations depend on the imported company records. Validate demand history, lead time, policy settings, and recommendations with the responsible engineer before operational use.

The Safety Stock page derives annual bearing demand by joining year-based overhaul events to each induction motor's bearing-position mappings. The annual model uses only years explicitly covered by the tracker columns; `Last Execute` fallback years are not treated as zero-demand observations. The model buffer is `ceil(Z × sample standard deviation of annual overhaul demand)` across those tracked years. The recommended buffer is the higher of that model and the source safety-stock value. The stocking target adds mapped Daily demand and SDM demand with a planned shutdown in the planning window. Exact dates use a rolling 12-month horizon; year-only schedules are included by their current/next calendar year without an assumed date. SDM without a shutdown year/date remains visible as conditional demand. The source workbooks do not provide supplier lead times, so the annual buffer is not represented as a lead-time reorder point. When annual tracker data is unavailable, the existing dated monthly model still requires sufficient history and a positive supplier lead time; sparse history is flagged for review, not assumed to be zero.

On the Safety Stock page, expand a bearing code to see a compact list of its mapped induction motors. Select a motor to reveal its specifications, bearing positions, mapping verification status, individual overhaul history events (year, maintenance class, source, and remarks), and next schedule. The history event count is therefore traceable back to the equipment and source tracker rows that contribute demand for that bearing.

Create a Work Order by selecting an induction motor (shown by tag and ID), maintenance category, and planned date. The work order number fills in as `WO-2612-KN-001`: year and month, the ID of the account in use (or typed initials), and a number that restarts every month. An official MCCI number can be typed over it. The form starts with the bearings from that motor's Bearing Mapping. Remove a bearing that is not needed, change a quantity, or add another stock bearing, in the form, later with **Edit**, or in the completion window. A blank `Bearing List` follows the motor mapping; an edited one is stored as `BRG60 x2; BRG28 x1`, and `None` means no bearings. An inspection, repair or replacement starts with no bearings; add the ones it needs.

Stock follows the work order (`syncOrderStock` in `src/lib/workOrders.ts`): saving it takes its bearings out of stock, each with a Stock Out record; editing the list, the motor or the number adjusts them; cancelling or deleting it puts them back. When there is not enough stock, the app takes what is there, shows what is missing, keeps the rest on the buy list, and offers **Take from stock** on the order. The same button appears on open orders from before this rule, whose bearings were not taken yet. A Stock Out entered by hand with the same Work Order ID counts as taken. **Complete** adds the maintenance history and closes the matching overhaul schedule without taking the bearings again; it is blocked while bearings are missing from stock. An optional spare motor can be issued at completion only if it is available and approved as compatible.

Forms pick bearings, spare motors and equipment by name in a search field (`src/components/ItemPicker.tsx`, `src/lib/items.ts`); IDs stay in the data and in exports. **Add new** in the search results saves a new bearing (with its stock record) or spare motor and chooses it. Labels that exist only in the motor data (`OBS-BRG-*`) are not offered as stock.

**Maintenance history** and **Stock transactions** show the newest record first. Only the five latest imported records are on the page, with everything added in the app; the others are left out (`src/lib/recentRows.ts`) but stay in the data and the Excel export, because safety stock counts them.

**Purchase list** (`src/lib/purchasing.ts`) prints the bearings to buy. **Ordered** adds them to `Quantity On Order`, which takes them off the buy list; **Receive order** makes a Stock In record and takes the delivery off the order, also when only a part arrives.

Beside the area filter, pages and Dashboard lists have a **Daily/SDM** filter (`src/lib/overhaulClasses.ts`, combined in `src/lib/listFilter.ts`). For motors it follows the motor grade, then the tracker; for work orders and history the maintenance category; for bearings the scheduled demand, as on the Safety stock page. Unclear motors are under *Grade review*.

Pages and Dashboard lists have an area filter with the number of records per area (`src/lib/areas.ts`). The area comes from the motor database; the Overhaul forecast uses the tracker's `Source Area`. Bearings have no area of their own, so there the filter means "used by motors in this area". Spare motors have no usable area.

Each page remembers its search and filters while the browser tab is open (`src/lib/usePageState.ts`), with a notice and a clear button while a search is on.

**Accounts**: people sign in with the team password, a dot and their ID, such as `password.bdw` (`src/lib/accounts.ts`; add a colleague there). `hiddenPages` leaves pages out for one account: BDW has no Overhaul forecast, while its schedules still count in safety stock. The password alone also works; that person types their initials instead. Everyone uses the same team password, so the account says who did something but does not protect anything. The account menu at the top right switches to someone else, and locking the device forgets the account.

The **Dashboard** has two overhaul lists (`src/lib/upcomingOverhauls.ts`). *Project overhaul hari ini* has the open overhaul work orders planned for today or earlier. *Overhaul mendatang* is worked out from the maintenance history: the tracker's next year, or the last overhaul plus the tracker cycle once the motor was overhauled again. It starts at 2027 (`firstListedYear`), as the section asked; earlier due years are only in the Overhaul forecast. Motors without a cycle are left out. A motor with a later work order is first and links to it.

**Clock history** lists every change made on the device with its date, time and the account ID (`src/lib/changeLog.ts`; the last 1,000 are kept in the browser and stay after an undo, a lock or loading newer data). New stock transactions and maintenance records also get a `Recorded At` time and a `Recorded By` ID (work orders only the ID), which go along in the Excel export; older records have none.

**Undo completion** opens a completed work order again: its history is removed, its schedule is restored (the earlier values are kept in the `Before Completion` column) and its spare motor returns to stock. Its bearings stay out, as for every open order. The **Undo** button at the top turns back the last 20 changes on the device, newest first, also after the page is closed. An Excel import and loading newer team data start a new list.

Safety Stock filters can search by bearing code or motor tag/name/ID, narrow by stock condition, equipment area, or Daily/SDM/grade-review demand, and reset to the full stock-code list. The summary cards, notes, result count, and table all reflect the selected filter; each bearing's calculation method remains unchanged.

The Dashboard is centered on bearing stock health. It flags a bearing for procurement when its net stock position is below the calculated stocking target, distinguishes zero/negative net stock from other reorder gaps, and shows the suggested quantity to procure. The notification bell links to the affected bearing analysis; it does not create purchase orders. Equipment counts are secondary context only.

## Build and lint

```bash
npm run lint
npm run build
```

## GitHub Pages deployment

The included GitHub Actions workflow builds the static site and deploys it to GitHub Pages after pushes to `main`. Enable **Settings → Pages → Build and deployment → GitHub Actions** in the repository. The app uses hash-based routes and relative asset paths to work under a repository subpath.

## Workbook sheets

`Equipment_Master`, `Bearing_Master`, `Bearing_Mapping`, `Identification_Log`, `Inventory`, `Stock_Transactions`, `Maintenance_History`, `Overhaul_Schedule`, `Work_Orders`, `Spare_Motor`, `Spare_Compatibility`, and `Safety_Stock_Analysis`. `Bearing_Master` and `Bearing_Mapping` remain separate normalized workbook tables, managed together from the single **Bearing Specification** menu. Older workbooks with `Component_Master` and component-linked records are migrated to Equipment ID during import.
