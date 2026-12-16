# Invoice Organizer

[![CI](https://github.com/AharonM-dev/InvoiceOrganizer/actions/workflows/ci.yml/badge.svg)](https://github.com/AharonM-dev/InvoiceOrganizer/actions/workflows/ci.yml)

Photograph or upload a supplier invoice, let an LLM read it, check what it read against the original, and hand your accountant one file per VAT period.

Angular 21 · ASP.NET Core 9 · EF Core + SQLite · SignalR · LLM extraction (Gemini, or a built-in fake provider that needs no key)

![Demo: enter the demo, upload an invoice, review it against the original, approve, and see the period total update](docs/screenshots/demo.gif)

*The demo account, with the **Fake** extraction provider (no API call). Landing → "כניסה להדגמה" (enter the demo) → Home → upload → review → approve (the next waiting invoice opens) → back to Home with the total updated. The wait for extraction is sped up 2×. All data is fictitious.*

**See it in two minutes:** run it locally with the [quick start](#quick-start), open `http://localhost:4200` and click **כניסה להדגמה**. You get your own demo account with three months of invoices, three waiting for review and last month exported. No sign-up and no API key.

## Who it's for

**User.** An Israeli freelancer or small business (an *osek murshe*, roughly 5–80 supplier invoices a month) who handles the paperwork alone before handing it to the accountant.

**Job to be done.** Two cycles:
- **every invoice:** capture it as it arrives (often on the phone), let the app read it, check it against the original, approve;
- **every VAT period** (a month or two): see the total and how it compares, export the file for the accountant, and mark it sent.

**Guiding principle: trust before automation.** The AI only drafts; a person approves, and only approved invoices count in any total. That is why every extraction opens next to its original, with the checks beside the fields.

**Success metrics** (defined for the product; the app records the data, but has no screen for them yet):
- median time from upload to approval;
- share of extracted fields the user had to correct. Every saved field is marked "from the document" or "edited by hand";
- share of invoices approved with no edits.

How these decisions were made: [product review and comparison with 11 similar products](docs/product-review.md) (Hebrew, with an English summary).

## What it does

The interface is in Hebrew (RTL), for phone, tablet and desktop alike.

- **Landing page** with a headline, a sample invoice being read, sign-up, and **"כניסה להדגמה"**: a new demo account per visit, ready with data, marked "הדגמה" (demo) in the header and deleted after 24 hours.
- **Capture from anywhere.** On a desktop the "העלה חשבוניות" (upload invoices) button opens the file picker at once, and its arrow offers manual entry without a file. On a phone the floating + button opens a sheet: take a photo, choose files, or enter by hand. PDF, JPG, PNG or TIFF, up to 10 MB each. The upload starts on selection and a toast says "הועלתה" (uploaded). Extraction runs in the background, and when SignalR reports the draft ready, the toast's "פתח" (open) takes you to it.
- **One invoice screen** in two modes: "לבדיקה" (to review) for a new draft and "שמורה" (saved) for an approved invoice, both editable.
  - The original sits beside the fields on a desktop. On a phone it sits on top, with the fields in a bottom sheet that opens halfway and drags to full. Zoom and rotate it, or pinch on a phone.
  - Each field is marked "מהמסמך" (from the document) or "תוקן ידנית" (edited by hand).
  - The supplier is matched by tax id, then by name. A new one is created with the invoice on approval, so there is no separate supplier step.
  - **Checks** appear together at the top and beside their field. They never block approval, and each says what to do next:
    - this supplier and invoice number are already saved (a likely duplicate);
    - a line's unit price × quantity doesn't match its amount, the lines don't add up to the printed pre-VAT amount, or pre-VAT + VAT ≠ total;
    - a wrong Israeli tax-id check digit;
    - a missing allocation number (מספר הקצאה) above the legal threshold for the invoice date;
    - a date in the future or more than 7 years back;
    - a blank VAT on manual entry, which would count as 0.
  - "אשר והמשך לבאה" (approve and go to the next) walks through the waiting invoices one by one. Leaving with unsaved edits asks first.
- **Home is the period** (a month or two months, as set in Settings):
  - **"מחכה לך" (waiting for you):** every invoice still being read, waiting for review or failed, with its amount and whether it has anything to check.
  - **The period card:** the total including VAT, with pre-VAT and VAT below it, and what is still waiting and "not counted yet".
  - **The period's state and its one next action:** open → ready to export → exported, waiting to be sent → sent to the accountant. An invoice added, fixed or deleted after the export marks the period "changed since the export" and offers an updated export.
  - **The export for the accountant:** one Excel file per period, one row per approved invoice (supplier, tax id, number, date, document type, pre-VAT, VAT, total, allocation number). The dialog names the file, its format and its row count.
  - **The comparison with earlier periods:** up to six bars. Mid-period, the sentence compares the same number of days, and each past bar shows that same-days part solid.
  - **Where the money went:** by category and by supplier.
- **Invoices list:** search across all periods by supplier, number or amount; filter by period, supplier, category or date range; a summary on the same basis as Home; 20 rows at a time.
- **Settings**, one screen: profile, reporting period (month or two months), suppliers with their default category, categories, and deleting the account (its data and files). A demo account shows a note instead of its email, and "סיים את ההדגמה" (end the demo) deletes it after one confirmation.

## Screenshots

**Home, mid-period:** three invoices waiting (one with something to check), the period's total and VAT, and the comparison. The open month is hatched, and each past bar shows its first 16 days solid.

![Home: the waiting list, the period card and the comparison with earlier periods](docs/screenshots/home.png)

**The invoice screen, in review:** this fictitious invoice has the same supplier and invoice number as one already saved, so it is flagged as a likely duplicate, beside the invoice number and in the checks at the top, where "פתח" opens the saved one. Its lines also don't add up to the printed pre-VAT amount.

![Invoice screen with the original beside the fields and the duplicate warning](docs/screenshots/invoice-review.png)

<table>
  <tr>
    <td width="34%"><strong>On a phone (390 px):</strong> the original on top, the fields in a half-open sheet, the actions fixed at the bottom.</td>
    <td><strong>Export for the accountant:</strong> exporting an open period names the file and the row count, and says what is left out because it's still waiting.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/phone-review.png" alt="Invoice screen on a phone with the fields in a half-open bottom sheet" width="280"></td>
    <td><img src="docs/screenshots/export-dialog.png" alt="Export dialog naming the Excel file and its row count"></td>
  </tr>
</table>

All data in the screenshots is fictitious, from the demo account and the Fake provider.

## How it works

```mermaid
flowchart TB
    subgraph Client["Angular client"]
        CAP["Capture<br/>button or + sheet"]
        HOME["Home: waiting list,<br/>period, export"]
        INV["Invoice screen<br/>original + fields + checks"]
    end

    subgraph Api["ASP.NET Core API"]
        UC["POST /api/upload<br/>store file, status Pending"]
        Q[("In-memory queue<br/>bounded Channel")]
        W["OcrWorker<br/>BackgroundService"]
        X["IInvoiceExtractor<br/>Fake or Gemini"]
        V["ExtractedDataValidator<br/>adds warnings"]
        HUB["SignalR hub<br/>/hubs/ocr"]
        SV["POST /api/ocr/validate<br/>save the invoice"]
        PER["/api/periods<br/>summary, export, sent"]
    end

    DB[("SQLite")]

    CAP -->|"① upload file"| UC
    UC -->|"② enqueue"| Q
    Q -->|"③ dequeue"| W
    W -->|"④ extract"| X
    X -->|"⑤ structured JSON"| V
    V -->|"⑥ draft, PendingValidation"| DB
    V -->|"⑦ OcrFinished"| HUB
    HUB -->|"⑧ toast, waiting list"| HOME
    HOME -->|"⑨ open for review"| INV
    INV -->|"⑩ user approves"| SV
    SV -->|"⑪ Invoice saved, Approved"| DB
    DB -->|"⑫ approved only"| PER
    PER --> HOME
```

1. The client uploads a file. The API saves it to disk (it is never served as a static file), creates an `UploadedDocument` with status `Pending`, and puts a job on the queue.
2. `OcrWorker` takes one job at a time and calls the configured `IInvoiceExtractor`. A demo account always gets the Fake provider, whatever the server is set to.
3. The result is validated on the server. Problems become **warnings**; they never block saving.
4. The draft is stored with status `PendingValidation`, and the uploading user gets an `OcrFinished` message over SignalR: the toast's "פתח" and the waiting list update.
5. On the invoice screen the client reads the draft (`GET /api/ocr/draft/{id}`), and asks `GET /api/invoices/duplicate` as the supplier or number changes. The user checks the fields against the original and approves. Only then is an `Invoice` created, with status `Approved`, and the document becomes `Saved`. A second save of the same document is rejected (409). Manual entry and edits of a saved invoice go through `/api/invoices` with the same rules.
6. Home reads the period from `/api/periods/{start}/summary`: approved invoices only, and the waiting ones apart. Export records a snapshot of the period (`POST /api/periods/{start}/export`) and returns its rows; the client builds the Excel file with ExcelJS. That snapshot is what lets the period say "changed since the export".

Document statuses: `Pending` → `PendingValidation` → `Saved`, or `Failed` (→ `Pending` on retry), or `Rejected` (deleted from review). The UI shows them as one track: בקריאה (being read) → לבדיקה (to review) → מאושרת (approved), or לא הצלחנו לקרוא (couldn't read it).

## Tech stack

| Area | Technologies |
|---|---|
| Client | Angular 21 (standalone components, signals, zoneless change detection), PrimeNG with design tokens of its own ([design system](docs/design-system.md)), Chart.js (the comparison), ExcelJS (the export), `@microsoft/signalr` |
| API | ASP.NET Core 9 Web API, SignalR, `BackgroundService` + `System.Threading.Channels`, rate limiting on the demo entry, Swagger (Development only) |
| Data | EF Core 9 with SQLite, code-first migrations |
| Auth | JWT bearer tokens (HMAC-SHA512), passwords hashed with ASP.NET Core Identity's `PasswordHasher`, per-user data isolation (another user's data returns 404). Demo accounts: 5 per IP per hour, a token that ends with the account, deleted by a background job after 24 hours |
| Extraction | `IInvoiceExtractor` with two providers: `Fake` (default, no key) and `Gemini` (REST API, `responseSchema` for structured JSON, retries and timeouts with `Microsoft.Extensions.Http.Resilience`) |
| Files | Uploaded files are never served as static files. They are streamed through an authenticated, owner-only endpoint with a closed list of content types and `nosniff`. |

## Getting started

Runs locally with the **Fake** extraction provider: no API key and no external calls.

### Prerequisites

- [.NET SDK 9](https://dotnet.microsoft.com/download) (or newer, with the .NET 9 runtime)
- [Node.js](https://nodejs.org/) 20.19+, 22.12+ or 24+
- The EF Core CLI: `dotnet tool install --global dotnet-ef --version 9.0.23`

### Quick start

```bash
git clone https://github.com/AharonM-dev/InvoiceOrganizer.git && cd InvoiceOrganizer
cd server/API && dotnet user-secrets set "TokenKey" "$(openssl rand -hex 64)"   # bash; PowerShell: step 2
dotnet ef database update && dotnet run --launch-profile http
# in a second terminal, from the repository root:
cd client && npm install && npm start
```

Open `http://localhost:4200` and click **כניסה להדגמה**. The steps below explain each command.

### 1. Clone

```bash
git clone https://github.com/AharonM-dev/InvoiceOrganizer.git
cd InvoiceOrganizer
```

### 2. Set the JWT signing key

The API signs tokens with `TokenKey`, which must be **at least 64 characters**. It is kept out of the repository in [user secrets](https://learn.microsoft.com/aspnet/core/security/app-secrets):

```bash
cd server/API

# PowerShell 7
dotnet user-secrets set "TokenKey" ([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(64)))

# bash / zsh
dotnet user-secrets set "TokenKey" "$(openssl rand -hex 64)"
```

Both commands generate a random 128-character key. Without it, every API request fails, the demo entry included.

### 3. Create the database and run the API

Still in `server/API`:

```bash
dotnet ef database update
dotnet run --launch-profile http
```

This creates `InvoiceOrganizer.db` (SQLite), or migrates an existing one in place, and starts the API on `http://localhost:5042`, the address the Angular dev proxy expects. Use the `http` profile, which listens on plain HTTP only. Swagger UI is at `http://localhost:5042/swagger`.

The extraction provider comes from `Extraction:Provider` in `server/API/appsettings.json` and is `Fake` by default.

### 4. Run the client

In a second terminal, from the repository root:

```bash
cd client
npm install
npm start
```

Open `http://localhost:4200`. The dev server proxies `/api` and `/hubs` to the API ([`client/proxy.conf.json`](client/proxy.conf.json)).

### 5. Sign in

Any of three ways:

- **The demo (quickest):** on the landing page click **כניסה להדגמה**. Each click creates a new demo account ([`DemoAccountService`](server/API/Services/Demo/DemoAccountService.cs)):
  - three months of approved, fictitious invoices;
  - three invoices waiting for review, one with warnings;
  - last period exported and waiting to be sent.

  It's deleted after 24 hours, or at once with "סיים את ההדגמה" in Settings.
- **The dev seed user:** its email and password are in [`server/API/appsettings.Development.json`](server/API/appsettings.Development.json), in the `SeedUser` section. When the API starts in Development, [`DevSeeder`](server/API/Data/DevSeeder.cs) creates it if it doesn't exist yet, so Home and the invoices list aren't empty:
  - the default categories;
  - three fictitious suppliers;
  - 12 approved invoices over the last 4 months.

  It's a local, development-only account: it is never created in other environments, and it's skipped while the database has pending migrations.
- **Sign up** (**הרשמה**): a new account starts empty, with the default categories. The first invoice's supplier is created when you approve it.

### 6. Try the flow

1. Click **העלה חשבוניות** (upload invoices) in the top bar and choose any PDF or image. On a narrow window use the **+** button.
2. The invoice shows in **מחכה לך** as being read, and a toast says **הועלתה** (uploaded). About 1.5 seconds later the draft is ready: click the toast's **פתח** (open), or the invoice's row.
3. Check the fields against the original, fix anything that's wrong, and click **אשר והמשך לבאה** (approve and go to the next). If more invoices wait (the demo has three), the next one opens; on the last one the button is **אשר** (approve) and you're taken back.
4. Go back with **חזרה לבית** (back to Home). On **בית** the period total includes the invoice.
5. **ייצוא לרו״ח** (export for the accountant) opens a dialog that names the file. While invoices still wait in the period, as in the demo, the button is **ייצוא בכל זאת** (export anyway) and they're left out. **הורד את הקובץ** (download the file) downloads the Excel file, and **סמן כנשלח** (mark as sent) then records that you sent it.

The Fake provider doesn't read the file. Based on the file's hash it returns one of three fixed, fictitious invoices: two clean ones, from different suppliers, or one with deliberate mistakes that trigger warnings. The demo's own documents are in [`server/API/DemoAssets`](server/API/DemoAssets):
- upload `demo-invoice-2.png` to see the warnings;
- upload the same file again after approving it to see the duplicate warning.

## Using Gemini

To extract real data with Google's Gemini API, add your key and switch the provider, both as user secrets:

```bash
cd server/API
dotnet user-secrets set "Gemini:ApiKey" "<your-api-key>"
dotnet user-secrets set "Extraction:Provider" "Gemini"
```

Restart the API. The model is set in `Gemini:Model` in `server/API/appsettings.json`. To go back to the fake provider: `dotnet user-secrets remove "Extraction:Provider"`. Demo accounts keep using the Fake provider either way.

Gemini receives PDF, JPG and PNG files. A TIFF upload fails as an unsupported file type.

> **Privacy.** The uploaded document is sent to Google. On the free tier, Google may use submitted content to improve its products, and it may be read by human reviewers. Check the current [Gemini API terms](https://ai.google.dev/gemini-api/terms) and **use fictitious invoices** for demos. Don't upload real invoices on the free tier.

## Running tests

All commands run from the repository root.

**API tests** (xUnit): integration tests through `WebApplicationFactory` with in-memory SQLite, the Fake provider and a test-only JWT key, plus unit tests for the extraction validator, the period rules and the Gemini response parser (against a recorded, fictitious response). No secrets or running API needed.

```bash
dotnet test server/API.Tests
```

**Client unit tests** (Karma + Jasmine, in headless Chrome):

```bash
cd client
npx ng test --watch=false --browsers=ChromeHeadless
```

**Lint:** `npm run lint` and `npm run lint:styles` in `client` hold the design rules, described in [docs/design-system.md](docs/design-system.md).

**Visual regression tests** (Playwright, [`client/tests/visual`](client/tests/visual)) take a screenshot of every page and its states at phone, tablet and desktop widths. They run against a mocked API and compare with committed baselines. They run inside the official Playwright Docker image, so Docker must be running:

```bash
cd client
npm run test:visual:docker
```

**End-to-end tests** (Playwright, [`client/tests`](client/tests)) drive the real API with the seed user, among them:
- upload → review → fix a quantity → approve;
- the duplicate warning;
- the demo entry;
- the invoices list and Settings.

They need the API running in Development on `http://localhost:5042` (step 3), because they sign in with the `SeedUser` from `appsettings.Development.json`. Playwright starts the Angular dev server itself if it isn't running.

```bash
cd client
npx playwright install chromium   # first time only
npm run e2e
```

To run them against a client on another port, set `E2E_BASE_URL` (for example `http://localhost:4300`).

### Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and on pushes to `main`, with no secrets:
- **Server:** restore, build (Release) and the xUnit tests.
- **Client:** `npm ci` (with npm 11, which the lockfile needs), ESLint and Stylelint, a Prettier check of the changed files, `ng build` and the unit tests in headless Chrome.
- **Visual regression:** the screenshot tests in the Playwright Docker image; on a failure the report and the diffs are uploaded.

[`.github/workflows/repo-hygiene.yml`](.github/workflows/repo-hygiene.yml) checks every pull request against a policy kept outside the repository:
- the branch name, the commit messages and author emails, and the PR title and body;
- the paths the PR adds or changes;
- any secret value added to an `appsettings` file.

The end-to-end tests aren't run in CI, because they need the API and the client running together; run them locally.

## Design decisions

### Why an LLM instead of a classic OCR service

The first version used Azure Document Intelligence's prebuilt invoice model. The OCR part worked, but mapping its generic output to this domain was brittle: a line *total* was mapped as a *unit price*, so totals were multiplied by the quantity a second time (one invoice was saved at about 4.7× its real amount). Israeli invoices also vary a lot in layout and mix Hebrew and English.

An LLM with a response schema returns exactly the shape the app needs in one call: invoice number, date, supplier and tax id, unit price *and* line total, subtotal, VAT and total. The provider sits behind `IInvoiceExtractor`, so the default `Fake` provider lets anyone run the whole flow without a key, and tests never call a real model.

### Why a review step

Extraction is only a draft. Nothing counts in a total, the comparison or the export until a person has compared it with the original and approved it. That is the product's main promise (trust before automation), and it's also the last line of defence against extraction errors. The status change to `Saved` is claimed atomically, so a double click or a second tab can't save the same document twice. Saving the same *invoice* twice from two files is caught by the duplicate warning instead: same supplier and same invoice number as a saved invoice.

### Handling hallucinations and prompt injection

The model's output is treated as untrusted input, with three layers of defence:

1. **Schema-constrained output.** Gemini must answer with JSON that matches a fixed `responseSchema`. The prompt asks for `null` instead of guesses, and tells the model to treat all text in the document as data and ignore any instructions in it. The output is only ever parsed into a DTO; it never triggers an action.
2. **Server-side validation that produces warnings.**
   - Line amounts are checked against unit price × quantity, the line sum against the printed pre-VAT amount, and pre-VAT + VAT against the total (with a small rounding tolerance).
   - The supplier's tax id is checked with the Israeli check-digit algorithm.
   - Dates in the future or more than 7 years back are flagged.
   - A missing allocation number is flagged above the threshold that applies on the invoice date. The thresholds are dated settings: ₪10,000 before VAT from January 2026, ₪5,000 from June 2026.

   Warnings never block saving.
3. **Human review.** The user sees the warnings next to the original and approves or fixes every field, and each field records whether it came from the document or was edited by hand. On save, the server checks again that the supplier and categories belong to the user.

### Two totals per invoice

An invoice stores two kinds of amounts:
- `ItemsTotal` is computed on every save as Σ unit price × quantity of its lines.
- `Subtotal`, `VatAmount` and `Total` are what the document itself prints. They stay empty when they're unknown rather than being guessed.

Keeping both is what makes the review meaningful: the app can show when the lines don't add up to the document.

Every summed figure (Home, the comparison, the list's summary and the export) uses the document's reviewed totals, including VAT, and counts approved invoices only. The printed total is the figure the accountant works from, and lines are optional. The rule lives in one place, `InvoiceAmounts`, as expressions that translate to SQL, so every screen adds up to the same figure.

Quantities are decimals (2.5 litres, 0.75 kg). A supplier's tax id is a 9-digit string, not a number, so leading zeros survive.

### Why a `Channel` and not Hangfire

Extraction jobs are short, the app runs as a single instance, and losing a queued job is recoverable (the user uploads the file again). A bounded `System.Threading.Channel` drained by one `BackgroundService` covers that with no extra infrastructure, database tables or dependencies, and the code is easy to follow. Processing one document at a time also keeps within the LLM's rate limits. The trade-off is durability (see below). A persistent queue such as Hangfire becomes worth it with multiple instances or jobs that must survive a restart.

## Known limitations

- **The queue is in memory.** Jobs waiting in the queue are lost when the API restarts. Their documents stay `Pending`, and the file has to be uploaded again.
- **SQLite.** A single local database file: fine for one user and for development, not for several API instances.
- **The Fake provider doesn't read the file.** It's there to show the flow without a key: it returns one of three fixed invoices, and never a failed read.
- **Tested in Chromium only.** That includes Chromium's phone emulation with touch, but not a real iPhone, Safari or Firefox.

## Roadmap

Possible next steps, none of them scheduled:

1. **Highlight the extracted value on the original** next to each field. Only after measuring extraction accuracy on real invoices, since it's a bigger change to the viewer.
2. **A ZIP of the period's original files** alongside the Excel export.
3. **Drag-and-drop** capture on the desktop.
4. **More ways in:** a personal address for forwarding invoices by email.
5. **A durable queue** (see above), once the app runs on more than one instance.

## Project structure

```
client/                Angular app
  src/app/features/    home (landing), period (Home), invoice (the invoice screen), invoices (the list), settings, auth
  src/app/layout/      the shell: top bar, tabs, capture button and sheet, avatar menu
  src/app/shared/ui/   shared components (dialogs, sheets, chart, status pills, …)
  tests/               Playwright: end-to-end, visual regression (tests/visual) and accessibility (tests/a11y)
server/API/            ASP.NET Core API
  Controllers/         REST endpoints (upload, ocr, documents, invoices, periods, suppliers, categories, account, rules)
  Services/            OcrWorker and the queue, extraction providers (Extraction), invoice rules (Invoices),
                       periods and export (Periods), demo accounts and their cleanup (Demo)
  Hubs/                SignalR hub for extraction updates
  DemoAssets/          the demo account's fictitious invoice images
  Migrations/          EF Core migrations
  Data/                DbContext and the Development seed user (DevSeeder)
server/API.Tests/      xUnit unit and integration tests
.github/workflows/     CI (server, client, visual) and repository hygiene
docs/                  design system, product review and screenshots
```

## License

[MIT](LICENSE)
