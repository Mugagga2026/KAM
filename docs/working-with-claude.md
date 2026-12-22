# Working with Claude on KAM

## How Arnold works

*(Handed over from Geir on 2026-11-30. These working rules are inherited from Geir and are being reviewed with Arnold; see the decisions table.)*

- One question at a time, with clickable options.
- Every agreed feature gets the question **Build it now** or **Wait – collect it**. Waiting features are listed below and built together when Arnold chooses *Build it now*. Each build-or-wait question lists everything on the waiting list.
- The Getting started tour is updated with every new feature, in the same release (2026-11-28).
- Arnold is the developer, the group's contact and the current admin. Geir built KAM 1.0–1.6 and is no longer the developer. Questions about the group's rules go to Arnold; until the group answers, the app uses a default and makes it a setting.

## Background

- KAM = Kamuli Kwagalana SACCO. Today the group runs on an Excel workbook (analysis: `docs/workbook-analysis.md`).
- One admin per year, always a member; the role rotates every year. Ordinary members don't use the app – they receive updates by email and WhatsApp.
- The app must be both the input and the output: no spreadsheet behind it.

## Decisions

| Date | Decision |
| --- | --- |
| 2026-11-25 | Own repo (first GeirWaaler/KAM, since 2026-11-30 Mugagga2026/KAM), separate from Horizons. Data in a folder separate from the app, as Markdown notes with YAML properties, like Horizons. |
| 2026-11-25 | Email is the main channel (rich text copied into the admin's own mail program, members in BCC), plus a short WhatsApp message for the group chat. |
| 2026-11-27 | Real data goes in a separate zip, never in the repo. |
| 2026-11-27 | Reuse code from Horizons (repo attached read-only); nothing is written back to Horizons. |
| 2026-11-27 | App language: English. |
| 2026-11-27 | The app travels as one HTML file inside the handover zip, next to the data folder. |
| 2026-11-27 | Interest split, until the group decides: each month's fund interest shared by each member's balance at the start of the month, earlier interest included. The workbook's own figure is shown alongside. |
| 2026-11-27 | Code goes in through a branch and pull request. |
| 2026-11-27 | The first build must contain every functionality in the workbook – all numbers, calculations and graphs – before anything new. |
| 2026-11-27 | The real workbook is imported only once the data model is settled: the data model is written up first (`docs/data-model.md`) and the developer approves it before any import. |
| 2026-11-27 | Data model approved after a part-by-part walk-through. Payments: one currency, no method; welfare payouts are expenses. |
| 2026-11-27 | The developer's email address is not written in the repo; it lives in the data folder's settings (`dev_email`). |
| 2026-11-30 | KAM handed over from Geir to Arnold; the repository moved to Mugagga2026/KAM. The admin changes `dev_email` in Settings so comments reach the new developer. |
| 2026-11-30 | Arnold's address is the default developer address in the demo data and in the workbook importer. The app still reads it only from the data folder's settings (`dev_email`); an existing data folder keeps its own value until changed in Settings. |

## Waiting to be built

- **Roles and member login** (asked 2026-11-30, put on hold by Arnold; the Edit buttons were built first as KAM 1.8). Wanted: three roles – *System Admin* (everything, assigned to Arnold), *Database Manager* (data entry and view for payments and receipts, loans, expenses, projects, meetings and plans; assigned to Angela) and *Member* (view only, only their own data) – and member login with the email on their profile plus a code sent by email as a second step.
  Why it is on hold: KAM is one offline file reading a data folder on the admin's computer. It has no server, so it cannot send emails or check a code, and roles inside the file would only guard against mistakes, not against someone opening the folder. Real logins need a hosted online version with a database and an email service – a separate project that moves the group's data online. Still to decide: (1) direction – roles inside the offline app, an online version, or roles offline plus a personal statement by email for each member; (2) if online: who hosts it and pays, where the data is kept, and whether the group agrees to its data being online; (3) how Angela works with the data – her own copy of the folder, or the same live data; (4) member code for Angela; (5) code length – a 2-digit code has only 100 possibilities, so 6 digits is advised.

**Ideas discussed, not yet agreed** (2026-11-27)

- Several interest-sharing rules as a setting, with a side-by-side comparison.
- Dividend and fund forecasts in three scenarios (on target / current pace / no new payments) – check the fund's real return first.
- Loan eligibility rule, guarantor cover, arrears list, automatic penalties, payment reminders.
- Payments in other currencies with exchange rate and reference. (Personal statements by email and WhatsApp: built in 1.9.)
- Rotating pool schedule, if the Investment Plan's two pools go ahead.
- Meeting attendance and decisions; document library; read-only member view.

## Questions for the group (Arnold)

Defaults are used until answered.

| Question | Default |
| --- | --- |
| Are the workbook figures real or test data ("Test1" in the file name)? | Imported as they stand; the app is labelled "draft data" |
| How is fund interest shared? | Start-of-month balance, earlier interest included |
| Is the 5% loan interest charged, and where does it go? | Calculated on the declining balance and shown as due; counts once recorded as paid |
| Do welfare and membership fees stay outside the investment fund? | Yes |
| What happens at year-end – is interest paid out or kept? | Carried forward |
| Will the two-pool Investment Plan go ahead? | Not in version 1 |
| Are K014 and K015 (contact list only) members? | Imported as "prospective" |
| Which email address does each member use? | Empty fields to fill in |
| Does row "UAP Interest" hold only interest? It implies about 4% per month in 2026. | Used as entered |
| The 2026 savings target on the dashboard and in objective OB002 differ by a factor of ten – which is right? | The dashboard figure |
| The secretary in the committee list doesn't match a member name – who is it? | Role left off; listed in the import report |
| The 2024 and 2025 actuals on the dashboard are typed; the app calculates them from the payments | Calculated figures shown |

## Built

- **KAM 1.0** (2026-11-27): everything the workbook does – Home (group dashboard, 3 graphs, member table), Members (contacts, STT statements, committee, 2 graphs, member pages), Receipts (ledger, receipt summary, fund rows, cash at hand, monthly round), Fund & interest (interest split, workbook vs recalculated), Loans (EXP LOAN, plan, printable application), Projects (objectives, projects, tracker timeline), Meetings, Expenses, Plans, Year-end (dividend and share-out, cash count), Updates (email and WhatsApp), Settings (data folder, checks, handover zip), About (analysis, waiting list, what's new), demo data.

- **KAM 1.1** (2026-11-27): AppDev (data model, app structure, comments, Send to the developer, switch in Settings), the Getting started tour (4 chapters on demo data), Follow up on Home, the import report; the real workbook imported into `KAM-data.zip` (sent in the chat, never committed).
- **KAM 1.2** (2026-11-28): the menu on the left with an icon per page, grouped (Money, Group, Reporting, Housekeeping), Narrow/Wide menu remembered per computer, a row on top on phones.
- **KAM 1.3** (2026-11-28): the logo and favicon – rising coin stacks with an upward arrow in the Ugandan flag colours (`app/src/logo.svg`).
- **KAM 1.4** (2026-11-28): how amounts are shown; short names on chart axes; member pills on Members (one member, or side by side); member pills and folding on Receipts; name first, code as a pill; Help (? and F1); Export to Excel and Save as PDF; How KAM is built in About; What's new pop-up with Try list; ▶ Present; one-click data folder updates; History; archive instead of delete; close the month; receipts to members; backup and reminder.
- **KAM 1.5** (2026-11-28): the top bar as in Horizons (version under the logo, data folder chip with ⟳ on the right, demo in the chip); test mode as in Horizons (line after an update, step-by-step panel, ✗ Doesn't → AppDev comment, Settings › Test mode, ticks in About › What's new); "Send to the developer" instead of a name.
- **KAM 1.5.1** (2026-11-28): the favicon works (the `#` in the logo colours must be escaped in the data URI – tested); charts side by side get the same width and so the same height (`chartWidth`, `width:` in `barChart` – tested on Members and Home).
- **KAM 1.6** (2026-11-28): from the spreadsheet to KAM – the tour opens with *Coming from the spreadsheet* and each step has an *In the workbook:* line (`xl` in `TOUR`); `SHEETS` in `extras.js` maps every workbook sheet to its page, shown in Help › Where did my sheet go? (and help search) and About › From the spreadsheet to KAM. Tested: every sheet in the workbook analysis is mapped; every mapped page is in the menu. **Keep `SHEETS` and the tour's `xl` lines current** when pages change.
- **KAM 1.7** (2026-11-30): small fixes after the handover – loan rate shown cleanly, line breaks kept in text properties, a warning for negative savings balances, the calc test builds its own demo data, an HTML-in-names test, and GitHub Actions running both test suites on pull requests.
- **KAM 1.7.1** (2026-11-30): the group's logo (the Kamuli Kwagalana tree, traced from the group's own image) replaces the coin-stack logo in the top bar, on the welcome screen and as the tab icon (`app/src/logo.svg`).
- **KAM 1.8** (2026-11-30): Edit where the figures are – Payments list with Edit and Receipt on Receipts, Edit on each loan row and each loan payment; Expenses and Fund & interest already had it.
- **KAM 1.9** (2026-12-16): personal statements – on Updates, an Email and a WhatsApp button per member with their own figures (balance brought forward, saved this year, total saved, interest, fund value); a Gmail account setting so emails open in the KAM Gmail account; Mark statements as sent. Data folder structure 3 (adds `mail_account`).
- **KAM 1.10** (2026-12-17): Settings › Update KAM (checks `UPDATE_URL` in `features.js` = `dist/KAM.html` on `main`, and saves the new version over the admin's own file after checking it is a KAM file; only on a button press, nothing sent); GitHub Pages (`.github/workflows/pages.yml`) publishes `dist/KAM.html` to https://mugagga2026.github.io/KAM/ on every merge to `main`.
- **KAM 1.11** (2026-12-17): Fund & interest › Upload UAP statement (PDF). `app/src/uap.js` reads text PDFs with no library (Flate, ASCII85, object streams, ToUnicode fonts), guesses each line as deposit / interest / withdrawal (the admin can correct it), totals by month, checks the deposits against the savings recorded, and **Update fund statements** writes the ticked months into the fund notes (so the interest to share is the fund's figure). Tested on made-up statements only. The real UAP layout has not been seen yet – first real upload may need the parser tuned (ask Arnold for a copy with names and amounts blanked).
- **KAM 1.12** (2026-12-18): Statement history (each Email / WhatsApp press on a personal statement is an `update` note with `kind: statement`, `member`, `channel`, `month`; shown on Updates and filtered out of *Sent*). Actual figures hidden behind a View / Hide toggle on Home › Members against target, Members › Statements and the Updates statements table (`view.reveal`, per visit; **not** encryption – decided with Arnold, 2026-12-18: a plain toggle, no PIN; charts and a single member's page still show figures).
- **KAM 1.13** (2026-12-18): Plans and Projects for the year (decided with Arnold, 2026-12-18: two *independent* sections for follow-up, accountability and implementation; a project may optionally link to a plan). Both use the top-bar year, have an owner, a status, milestones (new `milestone` note type, `milestones/` folder, data folder structure 4) and action items (the existing `task` notes, now with `plan` and `status`), a year timeline (`yearGantt` in charts.js), *Who is responsible for what*, and Follow up for late items. Progress is derived from tasks and milestones (`workProgress` in calc.js). Pages in `app/src/plans.js`.
- **KAM 1.14** (2026-12-22): Meeting calendar and Investments (Arnold's request). Meetings › Meeting calendar: a yearly rule (third or last Friday, time, place) set after the start-of-year meeting; moved or cancelled months; the next meeting is added to updates, statements and Follow up, with a reminder to email or WhatsApp (`app/src/calendar.js`). Investments page (`app/src/invest.js`): stocks (online prices for international shares via a free Twelve Data or Alpha Vantage key in settings, pasted or typed prices for Uganda shares), month-by-month changes, land/farms/other assets with income and costs, ROI against a target, a review date, and the standard steps (SOP). Data folder structure 5. Online fetching is tested only with mocked replies; live behaviour (CORS, limits) is unverified. Still waiting: roles and member login.

## Status

- 2026-11-27: workbook analysed (`docs/workbook-analysis.md`).
- 2026-11-27: KAM 1.0 built and tested on made-up demo data. Data model approved (`docs/data-model.md`).
- 2026-11-27: KAM 1.1 built; the workbook imported – every member's savings and membership, the fund's deposits and the loan outstanding match the workbook. The import report lists the points for the group to confirm.

## Importing the workbook again

`python3 tools/import_workbook.py <workbook.xlsx> <out>/KAM-data --dev-email <address>` then `node tools/report_import.mjs <out>/KAM-data`. Only in the cloud workspace; the output is never committed.

## How to build and test

- `python3 build.py` → `dist/KAM.html` (never edit `dist/` by hand).
- `node tests/test_calc.mjs` and `python3 tests/test_app.py --shots` – both must print `ALL PASSED`; look at the screenshots after visual changes.
- Version: `VERSION`/`VERSION_DATE` in `build.py`, plus an entry in `CHANGELOG.md`.
