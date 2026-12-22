# MCCI Electrical Bearing Management System

A static, browser-based workspace for the Electrical Section to manage equipment, bearing identification, inventory, maintenance planning, and spare motor records using an Excel workbook. There is no login, backend, or automatic OneDrive connection. Workbook files are read and written in the browser; technicians manually upload the exported workbook to OneDrive.

No company workbook or operational data is included. The application opens with empty registers; import the approved company workbook to see real records. Do not commit operational data to this repository. Excel workbooks are excluded by `.gitignore`.

## Requirements

- Node.js 20.19+ or 22.12+
- npm

## Local development

```bash
npm install
npm run dev
```

The application opens directly to the dashboard and saves its workspace in this browser's local storage. Each technician's browser profile and device have separate data; use **Export Excel** and **Import Excel** to transfer a workbook between them.

## Excel workflow

1. Download the blank `MCCI_Bearing_Database_Template.xlsx` from the application, or use the current company workbook.
2. If starting from the template, populate its 12 required sheets with approved company records.
3. Use **Import Excel** to load the workbook. The app checks every required sheet and column before replacing the current workspace.
4. Search or edit records in the relevant registers. The workspace is saved in this browser's local storage and is available to other tabs on the same browser profile and computer. It is not uploaded to a server or OneDrive.
5. Use **Export Excel** to download `MCCI_Bearing_Database.xlsx`, then manually upload it to the company OneDrive. If local browser storage is unavailable or full, the app displays an error and the workbook should be exported.

The importer preserves required and additional worksheets, their row data, and additional columns when exporting. It does not preserve Excel formatting, formulas, macros, or workbook-level features; keep a copy of the source workbook and validate exports before operational use. The blank template contains column headings only. Actual equipment, bearing mappings, stock levels, supplier details, and maintenance history must come from approved company records; do not infer or fabricate them.

The three MCCI source workbooks can also be selected together with **Import Excel**. The app reads them locally in the browser. `ALL MOTOR rev EDMS sept 2020` is the sole source for the equipment register; technical motor details and Motor Grade are stored directly on each equipment record, duplicate tags are consolidated, and overhaul-only tags are not added as equipment. Its unique-tag count is a register total, not a confirmed active-motor count, because the source has no consistent active/in-service flag. Equipment types remain distinct: induction motors, Cyclo gearboxes, and Biere combinations are not collapsed into one motor category. `Overhaul Motor (rev.final)` supplies the overhaul tracker; tag punctuation differences are reconciled only when the normalized tag has one unambiguous motor match, and other unmatched tags remain unlinked. The grade rule assigns A (including 1A/2A) to SDM and B/C/D (including numbered variants) to Daily; unsupported, mixed, or missing grades stay marked `Grade review` and do not produce committed demand. This explicitly treats numbered variants as the base letter grade. The tracker's original `Daily/SDM` label is retained in `Source Overhaul Class` for audit, and disagreements are reported as import warnings. `Maintenance Strategy`, `Last Execute`, `Next Execute`, and yearly SDM/Daily tracker columns are preserved. A `v`-style yearly marker becomes one year-only overhaul history event; repeated markers such as `vv` are counted once because the source does not define them as multiple events. `Last Execute` is retained as a fallback history record but is not treated as a covered tracker year for statistical demand. `Laporan Stok` supplies bearing inventory, stock-code count, on-hand unit total, and source safety-stock values. `MOTOR SPARE 2021.rev1` supplies spare motors. Bearing-code matches that are missing or ambiguous remain marked for review; labels such as “No at name plate” are tracked as unidentified instead of being added as bearing codes. Unrecognized spare-motor availability values are kept as source labels rather than interpreted. Year-only schedule/history values stay year-only; no exact dates, bearing replacement quantities, supplier lead times, or reorder thresholds are invented. The imported workspace persists only in the browser's local storage until exported.

## Business rules

- DE/NDE and Load Side/Fan Side are distinct position labels. Load Side and Fan Side are preserved exactly from source data and are not converted to DE/NDE.
- Overhaul bearing demand is generated only for equipment whose type is Induction Motor. A mapping linked to a real stock code is included even while verification is pending, and is flagged for review; unidentified OBS labels and rejected mappings are excluded. Cyclo and Biere are not treated as induction motors.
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

For an overhaul, create a Work Order by selecting an induction motor (shown by tag and ID), maintenance category, and planned date. The form previews the bearing codes and quantities from that motor's Bearing Mapping; bearings are not selected manually because the motor mapping determines which stock is consumed. When the overhaul is complete, use **Complete & issue** once: the app creates linked Maintenance History entries and Stock Out transactions, reduces on-hand bearing stock, and marks the matching overhaul schedule complete. An optional spare motor can be selected at completion only if it is available and approved as compatible; its quantity is deducted and its Stock Out is recorded in the same transaction ledger. The completion is saved across all affected sheets together and is blocked if a mapped bearing lacks inventory, stock is insufficient, mappings are unresolved, or linked records already exist. Work orders without an overhaul type stay manual.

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
