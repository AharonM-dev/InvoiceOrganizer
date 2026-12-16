# Invoice Organizer

[![CI](https://github.com/AharonM-dev/InvoiceOrganizer/actions/workflows/ci.yml/badge.svg)](https://github.com/AharonM-dev/InvoiceOrganizer/actions/workflows/ci.yml)

Capture supplier invoices, check what was extracted against the original document, and keep everything organized for your accountant.

Angular 21 · ASP.NET Core 9 · EF Core + SQLite · SignalR · LLM extraction (Gemini, or a built-in fake provider that needs no key)

## Who it's for

**User.** An Israeli freelancer or small business (an *osek murshe*, roughly 5–80 supplier invoices a month) who handles the paperwork alone before handing it to the accountant.

**Job to be done.** Capture every supplier invoice as it arrives, make sure the numbers match the source document, and hand the accountant an organized set at the end of the month without chasing paper.

**Guiding principle: trust before automation.** The numbers must be correct and easy to check against the original before any new automation is added. That is why every extraction is a draft that a person reviews next to the document.

**Success metrics** (defined for the product; measuring them in the app is on the [roadmap](#roadmap)):
- median time from upload to approval;
- share of extracted fields the user had to correct (a measure of extraction quality);
- share of invoices approved with no edits.

How these decisions were made: [product review and comparison with 11 similar products](docs/product-review.md) (Hebrew, with an English summary).

## What it does

- **Upload** PDF, JPG, PNG or TIFF files (up to 10 MB each, several at once). Extraction runs in the background, and the page updates live over SignalR when each file is ready.
- **Review** each invoice with the original document side by side: zoom and rotate, edit the invoice number, date and line items, add or remove lines, and see a live total compared with the subtotal, VAT and total printed on the document. Server-side checks show warnings next to the relevant field.
- **Suppliers** are matched automatically by tax id, then by name. If there is no match, the "new supplier" form opens pre-filled with what was extracted.
- **Pending queue**: documents waiting for review or that failed, with review, retry and reject actions.
- **Invoices list** with search, the original file in a side drawer, edit and delete.
- **Invoice form** for entering an invoice by hand, without a file, and for editing a saved one next to its original document: document type, the subtotal, VAT and total as printed, currency, allocation number, due date, paid, and a default category for lines without their own.
- **Dashboard**: this month's spend, invoice and supplier counts, a budget alert (% of the monthly budget, warning from 80%, overspend amount above 100%), a 6-month trend and a category breakdown.
- **Reports** by day, week, month or year over any date range: monthly average, remaining budget, categories, top suppliers, and Excel export.
- **Settings**: profile, monthly budget, categories, suppliers, theme, and account deletion (removes the user's data and files).

The interface is in Hebrew (RTL).

## Screenshots

**Review:** the uploaded document next to the editable fields. This fictitious invoice has a wrong tax-id check digit and a line sum that doesn't match the printed subtotal, so both are flagged.

![Review screen with the document side by side](docs/screenshots/review-side-by-side.png)

**Dashboard:** with the monthly budget set to ₪1,200, December spend is 128% of it, so the card shows the overspend.

![Dashboard with the budget alert](docs/screenshots/dashboard-budget-alert.png)

**Demo:** a fictitious invoice extracted by the real Gemini API, then reviewed, categorized and saved. The wait for Gemini is sped up 4×.

![Upload, review with Gemini-extracted fields, save, dashboard](docs/screenshots/demo.gif)

All data in the screenshots is fictitious.

## How it works

```mermaid
flowchart TB
    subgraph Client["Angular client"]
        UP["Upload page"]
        RV["Review screen<br/>document + editable fields"]
    end

    subgraph Api["ASP.NET Core API"]
        UC["POST /api/upload<br/>store file, status Pending"]
        Q[("In-memory queue<br/>bounded Channel")]
        W["OcrWorker<br/>BackgroundService"]
        X["IInvoiceExtractor<br/>Fake or Gemini"]
        V["Server validation<br/>adds warnings"]
        HUB["SignalR hub<br/>/hubs/ocr"]
        SV["POST /api/ocr/validate<br/>save the invoice"]
    end

    DB[("SQLite")]

    UP -->|"① upload file"| UC
    UC -->|"② enqueue"| Q
    Q -->|"③ dequeue"| W
    W -->|"④ extract"| X
    X -->|"⑤ structured JSON"| V
    V -->|"⑥ draft, PendingValidation"| DB
    V -->|"⑦ OcrFinished"| HUB
    HUB -->|"⑧ live update"| UP
    UP -->|"⑨ open for review"| RV
    RV -->|"⑩ user approves"| SV
    SV -->|"⑪ Invoice saved"| DB
```

1. The client uploads a file. The API saves it to disk (it is never served as a static file), creates an `UploadedDocument` with status `Pending`, and puts a job on the queue.
2. `OcrWorker` takes one job at a time and calls the configured `IInvoiceExtractor`.
3. The result is validated on the server. Problems become **warnings**; they never block saving.
4. The draft is stored with status `PendingValidation`, and the uploading user gets an `OcrFinished` message over SignalR.
5. On the review screen the user checks the fields against the document, fixes what's wrong, and approves. Only then is an `Invoice` created, with status `Approved`, and the document's status becomes `Saved`. A second save of the same document is rejected (409). The invoice keeps a link to its uploaded document, the sum of its lines, and the subtotal, VAT and total printed on the document.

Document statuses: `Pending` → `PendingValidation` → `Saved`, or `Failed` (→ `Pending` on retry), or `Rejected`.

## Tech stack

| Area | Technologies |
|---|---|
| Client | Angular 21 (standalone components, signals, zoneless change detection), PrimeNG, Chart.js, ExcelJS, `@microsoft/signalr` |
| API | ASP.NET Core 9 Web API, SignalR, `BackgroundService` + `System.Threading.Channels`, Swagger (Development only) |
| Data | EF Core 9 with SQLite, code-first migrations |
| Auth | JWT bearer tokens (HMAC-SHA512), passwords hashed with ASP.NET Core Identity's `PasswordHasher`, per-user data isolation (another user's data returns 404) |
| Extraction | `IInvoiceExtractor` with two providers: `Fake` (default, no key) and `Gemini` (REST API, `responseSchema` for structured JSON, retries and timeouts with `Microsoft.Extensions.Http.Resilience`) |
| Files | Uploaded files are never served as static files. They are streamed through an authenticated, owner-only endpoint with a closed list of content types and `nosniff`. |

## Getting started

Runs locally with the **Fake** extraction provider: no API key and no external calls.

### Prerequisites

- [.NET SDK 9](https://dotnet.microsoft.com/download) (or newer, with the .NET 9 runtime)
- [Node.js](https://nodejs.org/) 20.19+, 22.12+ or 24+
- The EF Core CLI: `dotnet tool install --global dotnet-ef --version 9.0.23`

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

Both commands generate a random 128-character key. Without it, login fails.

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

### 5. Log in

Log in with the demo user. Its email and password are in [`server/API/appsettings.Development.json`](server/API/appsettings.Development.json), in the `SeedUser` section.

When the API starts in Development, it creates this user if it doesn't exist yet ([`DevSeeder`](server/API/Data/DevSeeder.cs)), with the default categories, a ₪3,000 monthly budget, three fictitious suppliers and 12 demo invoices over the last 4 months, so the dashboard and reports aren't empty. It's a local, development-only account: it is never created in other environments, and it's skipped while the database has pending migrations.

You can also register a new account: sign-up creates 7 default categories, so you can save your first invoice right away.

### 6. Try the flow

1. Go to **העלאת חשבוניות** (Upload invoices), choose any PDF or image, and click **העלה** (Upload).
2. After about 1.5 seconds the row is ready. Click **פתח לסקירה** (Open for review).
3. Check the fields, pick a category for each line, and click **אשר ושמור** (Approve and save). If the supplier doesn't exist yet, a pre-filled "new supplier" form opens: click **שמור ספק** (Save supplier) and the invoice is saved.
4. You land on the invoices list. The invoice also shows on the dashboard and in the reports.

The Fake provider doesn't read the file. Based on the file's hash it returns one of two fixed, fictitious invoices: a clean one, or one with deliberate mistakes that trigger validation warnings. Try a few files to see both.

## Using Gemini

To extract real data with Google's Gemini API, add your key and switch the provider, both as user secrets:

```bash
cd server/API
dotnet user-secrets set "Gemini:ApiKey" "<your-api-key>"
dotnet user-secrets set "Extraction:Provider" "Gemini"
```

Restart the API. The model is set in `Gemini:Model` in `server/API/appsettings.json`. To go back to the fake provider: `dotnet user-secrets remove "Extraction:Provider"`.

Gemini receives PDF, JPG and PNG files. A TIFF upload fails with a message asking for one of those formats.

> **Privacy.** The uploaded document is sent to Google. On the free tier, Google may use submitted content to improve its products, and it may be read by human reviewers. Check the current [Gemini API terms](https://ai.google.dev/gemini-api/terms) and **use fictitious invoices** for demos. Don't upload real invoices on the free tier.

## Running tests

All commands run from the repository root.

**API tests** (xUnit, 38 tests): integration tests through `WebApplicationFactory` with in-memory SQLite, the Fake provider and a test-only JWT key, plus unit tests for the extraction validator and the Gemini response parser (against a recorded, fictitious response). No secrets or running API needed.

```bash
dotnet test server/API.Tests
```

**Client unit tests** (Karma + Jasmine, in headless Chrome):

```bash
cd client
npx ng test --watch=false --browsers=ChromeHeadless
```

**Lint:** `npm run lint` and `npm run lint:styles` in `client` hold the design rules, described in [docs/design-system.md](docs/design-system.md).

**End-to-end tests** (Playwright, [`client/tests`](client/tests)): log in as the seed user, then upload → open for review → fix a quantity → save → check the corrected total in the invoices list. They need the API running in Development on `http://localhost:5042` (step 3), because they log in with the `SeedUser` from `appsettings.Development.json`. Playwright starts the Angular dev server itself if it isn't running.

```bash
cd client
npx playwright install chromium   # first time only
npm run e2e
```

To run them against a client on another port, set `E2E_BASE_URL` (for example `http://localhost:4300`).

### Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request and on pushes to `main`, with no secrets:
- **Server:** restore, build (Release) and the xUnit tests.
- **Client:** `npm ci` (with npm 11, which the lockfile needs), `ng build` and the unit tests in headless Chrome.

The Playwright tests aren't run in CI, because they need the API and the client running together; run them locally.

## Design decisions

### Why an LLM instead of a classic OCR service

The first version used Azure Document Intelligence's prebuilt invoice model. The OCR part worked, but mapping its generic output to this domain was brittle: a line *total* was mapped as a *unit price*, so totals were multiplied by the quantity a second time (one invoice was saved at about 4.7× its real amount). Israeli invoices also vary a lot in layout and mix Hebrew and English.

An LLM with a response schema returns exactly the shape the app needs in one call: invoice number, date, supplier and tax id, unit price *and* line total, subtotal, VAT and total. The provider sits behind `IInvoiceExtractor`, so the default `Fake` provider lets anyone run the whole flow without a key, and tests never call a real model.

### Why a review step

Extraction is only a draft. Nothing reaches the invoices, dashboard or reports until a person has compared it with the document and approved it. That is the product's main promise (trust before automation), and it's also the last line of defence against extraction errors. The status change to `Saved` is claimed atomically, so a double click or a second tab can't save the same document twice.

### Handling hallucinations and prompt injection

The model's output is treated as untrusted input, with three layers of defence:

1. **Schema-constrained output.** Gemini must answer with JSON that matches a fixed `responseSchema`. The prompt asks for `null` instead of guesses, and tells the model to treat all text in the document as data and ignore any instructions in it. The output is only ever parsed into a DTO; it never triggers an action.
2. **Server-side validation that produces warnings.** Line amounts are checked against unit price × quantity, the line sum against the subtotal, and subtotal + VAT against the total (with a small rounding tolerance). The supplier's tax id is checked with the Israeli check-digit algorithm, and dates in the future or more than 7 years back are flagged. Warnings never block saving.
3. **Human review.** The user sees the warnings next to the original document and approves or fixes every field. On save, the server checks again that the supplier and categories belong to the user.

### Two totals per invoice

An invoice stores two kinds of amounts. `ItemsTotal` is computed on every save as Σ unit price × quantity of its lines. `Subtotal`, `VatAmount` and `Total` are what the document itself prints, and they stay empty when they're unknown rather than being guessed. Keeping both is what makes the review step meaningful: the app can show when the lines don't add up to the document.

Reports, KPIs and the budget sum `ItemsTotal`, because the per-category breakdown can only come from the lines, and every report should add up to the same figure. A line without its own category counts under the invoice's default category.

Quantities are decimals (2.5 litres, 0.75 kg). A supplier's tax id is a 9-digit string, not a number, so leading zeros survive.

### Why a `Channel` and not Hangfire

Extraction jobs are short, the app runs as a single instance, and losing a queued job is recoverable (the user uploads the file again). A bounded `System.Threading.Channel` drained by one `BackgroundService` covers that with no extra infrastructure, database tables or dependencies, and the code is easy to follow. Processing one document at a time also keeps within the LLM's rate limits. The trade-off is durability (see below). A persistent queue such as Hangfire becomes worth it with multiple instances or jobs that must survive a restart.

## Known limitations

- **The queue is in memory.** Jobs waiting in the queue are lost when the API restarts. Their documents stay `Pending`, and the file has to be uploaded again.
- **SQLite.** A single local database file: fine for one user and for development, not for several API instances.
- **No pagination.** The invoices list loads all of the user's invoices, and the pending list returns up to 100 documents.
- One monthly budget for the whole account, not per category.

## Roadmap

Phase 2 is driven by the [product review](docs/product-review.md):

1. **Allocation number check on incoming invoices.** For input VAT to be deductible, an Israeli tax invoice above a threshold must carry an allocation number (מספר הקצאה) from the Tax Authority. The threshold before VAT is ₪10,000 from January 2026 and ₪5,000 from June 2026. Plan: extract the number, add it as a field, and warn when it's missing above the threshold that applies on the invoice date (thresholds kept in settings). None of the 11 products reviewed checked this on incoming invoices.
2. **Data model and CRUD.** Done: subtotal, VAT and total as stored fields, decimal quantities, document type, allocation number, due date and paid status, supplier tax id as a string, the create and edit API, the invoice edit screen, manual entry without a file, and supplier editing.
3. **Israeli compliance.** Document type (tax invoice / receipt / tax invoice-receipt), 18% VAT by default, VAT and income-tax recognition rates per category.
4. **Reliability.** Duplicate detection before saving (supplier + invoice number, or supplier + amount + date), a full approval queue where reports count only approved invoices, and per-field confidence from the model.
5. **Automation.** A default category per supplier, and suggestions learned from past corrections.
6. **For the accountant.** A monthly package: Excel with VAT columns, a ZIP of the original files and an input-VAT summary. Payment due dates and reminders, and per-category budgets.
7. **More ways in.** A personal email address for forwarding invoices, then WhatsApp.
8. **Measure the success metrics** above, on an "extraction quality" screen.

## Project structure

```
client/          Angular app (features: upload, review, invoices, dashboard, reports, settings)
  tests/         Playwright end-to-end tests
server/API/      ASP.NET Core API
  Controllers/   REST endpoints (upload, ocr, documents, invoices, suppliers, categories, account)
  Services/      OcrWorker, background queue, extraction providers (Services/Extraction), token service
  Hubs/          SignalR hub for extraction updates
  Migrations/    EF Core migrations
  Data/          DbContext and the Development seed user (DevSeeder)
server/API.Tests/  xUnit unit and integration tests
.github/workflows/ CI (build and tests)
docs/            Product review and screenshots
```
