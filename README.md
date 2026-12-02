# PhilGEPS B2B Bid Triage & Pipeline Tracker

> **Turns raw, noisy Philippine government procurement exports (PhilGEPS 1.5 & mPhilGEPS) into an SLA-prioritized, audit-ready B2B sales pipeline—with zero silent data drops and 100% deterministic qualification rules.**

**[Live Interactive App -> numbers-kohl-beta.vercel.app](https://numbers-kohl-beta.vercel.app/)**

---

## Executive Summary

### 1. Business Problem
B2B suppliers selling to Philippine government agencies lose winnable deals every week to two operational bottlenecks:
- **Short statutory bid windows:** Alternative modes like Small Value Procurement and Shopping can close in **1–7 business days** (Asia/Manila). By the time a sales rep manually filters a multi-megabyte PhilGEPS spreadsheet, high-value bids have already closed.
- **Noisy, multi-system source exports:** Official PhilGEPS Open Data spans two parallel portals (**PhilGEPS 1.5** and **mPhilGEPS**) with drifting column names, mixed date formats, duplicate header names, repeated line-item rows that **double-count Approved Budget (ABC)** if summed naively, and thousands of award-only rows with `Bid Reference No. = 0` and `Closing Date = NULL`.

### 2. System Solution
A config-driven, deterministic Python pipeline (`config/supplier_profile.yaml` → `src/` → `outputs/`) paired with an interactive React + TypeScript triage desk (`web/`):
- **Zero-code vertical targeting:** Change target categories, keywords, ABC budget bounds, regions, and bid-prep lead-time buffers in [`config/supplier_profile.yaml`](config/supplier_profile.yaml) or live inside the web workspace across four supplier verticals.
- **Dual-schema auto-detection:** Ingests both official **PhilGEPS 1.5** (47 columns) and **mPhilGEPS** (45 columns) CSV exports, normalizing all dates to **Asia/Manila (PHT)** and all budgets to **PHP**.
- **Deterministic SLA & Lead Scoring:** Calculates remaining Philippine business days (excluding weekends and Philippine regular holidays), assigns urgency tiers (`CRITICAL ≤ 3d`, `HIGH 4–7d`, `STANDARD > 7d`, `EXPIRED`), and ranks every qualified opportunity on a transparent 100-point rubric—no LLM guesswork on dates, budgets, or pass/fail rules.
- **B2B Sales Workflow & Readiness:** Tracks deal stages (`New`, `Evaluating`, `Pursuing`, `Submitted`, `No-Bid`), **RA 9184 / RA 12009** compliance checklists, **50% SLCC** eligibility ceilings, `.ics` calendar deadline reminders, and one-click CRM CSV/Brief exports locally in the browser.
- **Executive-ready deliverables:** Generates a 3-tab formatted Excel tracker ([`outputs/b2b_bid_pipeline.xlsx`](outputs/b2b_bid_pipeline.xlsx)), CRM-ready CSV ([`outputs/qualified_bids.csv`](outputs/qualified_bids.csv)), full exception audit log ([`outputs/exceptions_log.csv`](outputs/exceptions_log.csv)), and a standalone 1-page HTML dashboard ([`outputs/dashboard.html`](outputs/dashboard.html)).

### 3. Governance, QA & Security Controls
- **Zero Silent Drops (Hard Reconciliation Guard):** Every ingested row is accounted for across `valid_line_item_rows + quarantined_rows + future_published_excluded_rows == raw_rows_ingested`. Pipeline execution fails loudly if reconciliation breaks.
- **Tender-Grain Rollup (No ABC Inflation):** Multi-line-item notices are rolled up by `(Source System, Bid Reference No.)` so each tender's ABC is counted once while preserving `line_item_count`.
- **Automated Test Suite (49 Tests):** **44 Python `pytest` tests** verify schema detection, duplicate headers, PHP/date parsing, UTC-to-Manila boundaries, duplicate/conflict quarantine, SLA math, and spreadsheet sanitization using isolated synthetic fixtures in [`tests/fixtures/`](tests/fixtures/), alongside **5 web security unit tests** in [`web/tests/security.test.ts`](web/tests/security.test.ts).
- **Security Hardening:** OWASP CSV/Excel formula injection sanitization across browser and Python exports, prototype-pollution and schema-clamped JSON workspace restore (`5 MB` cap), CRLF-safe RFC-5545 `.ics` escaping, bounded browser CSV uploads, no production source maps, and strict `Content-Security-Policy` (`script-src 'self'`) + HTTP security headers in [`web/vercel.json`](web/vercel.json).

### 4. Verified Output Metrics (Official 2026 Q3 PhilGEPS Exports)
*Evaluated on unmodified slices of official 2026 Q3 PhilGEPS 1.5 (7,500 rows) + mPhilGEPS (5,500 rows) Open Data CSVs using `--as-of-date 2026-07-15 --historical-replay` for the **IT Hardware, Software & Enterprise ICT Solutions** supplier profile ([`outputs/summary_metrics.json`](outputs/summary_metrics.json)).*

| Operational Metric | Verified Result | Business Significance |
| :--- | :---: | :--- |
| **Raw CSV Rows Ingested** | **13,000** | Combined PhilGEPS 1.5 + mPhilGEPS Q3 2026 Open Data |
| **Quarantined Dirty / Closed Rows** | **9,139 (70.3%)** | Isolated to [`outputs/exceptions_log.csv`](outputs/exceptions_log.csv) (0 leaked into sales queue) |
| **Future-Published Excluded** | **179 (1.4%)** | Published after `2026-07-15 09:00 PHT` (excluded cleanly from replay window) |
| **Valid Open Line-Item Rows** | **3,682 (28.3%)** | **2,349** repeated line-item rows rolled up → **1,333 unique open tenders** |
| **Qualified B2B ICT Bids** | **60 (4.50%)** | **44** from mPhilGEPS + **16** from PhilGEPS 1.5 (100% real notices) |
| **Qualified Pipeline ABC** | **₱327,173,784.65** | `CRITICAL`: **9 bids (₱21.75M)** · `HIGH`: **13 bids (₱84.63M)** · `STANDARD`: **38 bids (₱220.80M)** |
| **Row Reconciliation** | **100.0% (0 dropped)** | `179 + 9,139 + 3,682 = 13,000` verified programmatically |

---

## Visual Output Previews

### Interactive Web Workspace — Executive Overview (Warm Stone Light)
*Live at [numbers-kohl-beta.vercel.app](https://numbers-kohl-beta.vercel.app/) — switch supplier verticals inline, inspect agency pipeline concentration, verify row reconciliation, or drop local CSV exports.*

![PhilGEPS Web App Overview Light](docs/screenshots/webapp.png)

### Qualified Bid Queue & Deal Workflow (Graphite & Slate-Blue Dark Mode)
*Collapsible sidebar navigation, SLA tier tabs, region/portal/budget filters, and slide-over RA 9184 compliance checklist & handoff drawer.*

![PhilGEPS Web App Pipeline Dark](docs/screenshots/webapp_dark.png)

### Sales-Ready Excel Pipeline Tracker (`outputs/b2b_bid_pipeline.xlsx`)
*3 formatted tabs: **Summary Metrics**, **Qualified Bids** (sorted by SLA Urgency → Lead Score, frozen headers, AutoFilter, ₱ formatting), and **Exceptions Log**.*

![Excel Pipeline Tracker](docs/screenshots/pipeline_tracker.png)

### Static 1-Page Executive Dashboard (`outputs/dashboard.html`)
*Open [`outputs/dashboard.html`](outputs/dashboard.html) directly in any browser—no Python installation required.*

![Executive HTML Dashboard](docs/screenshots/dashboard.png)

---

## Data Contract & Exception-Handling Rules

### Why Bad Records Are Quarantined (Never Silently Dropped)
In B2B procurement operations, silently dropping dirty rows breaks executive trust and hides upstream portal defects. Every row that fails validation is written verbatim to [`outputs/exceptions_log.csv`](outputs/exceptions_log.csv) with its source file, CSV row number, raw values, and an explicit failure code:

| Exception Code | Verified Count (Sample Run) | Trigger Rule | Why We Quarantine It |
| :--- | :---: | :--- | :--- |
| `EXPIRED_PAST_CLOSING` | **5,204** | `closing_at < as_of_dt` (Asia/Manila) | Stops sales reps from wasting bid-prep hours on already-closed deadlines. |
| `INVALID_REFERENCE_ID` | **3,225** | Blank, `NULL`, or `0` | PhilGEPS 1.5 emits `Bid Reference No. = 0` on Alternative Mode (AMP) award-only rows with no active public bid window. |
| `CANCELLED_OR_FAILED_NOTICE` | **682** | `Status` in `{Cancelled, Failed}` | Prevents dead or failed procurements from inflating pipeline forecasts. |
| `DUPLICATE_RECORD` | **27** | Repeated `(System, Ref ID, Line Key)` or duplicate tender-only row | Eliminates duplicate export lines that distort lead counts and rep assignments. |
| `CLOSING_BEFORE_PUBLISHED` | **1** | `closing_at < published_at` | Flags chronologically impossible source agency data-entry errors for review. |
| `MISSING_OR_INVALID_CLOSING_DATE` | **0** *(tested in QA)* | Blank, `'NULL'`, or unparseable date | Prevents unscheduled tenders from silently corrupting SLA urgency tiers. |
| `INVALID_ABC_AMOUNT` | **0** *(tested in QA)* | Missing, non-numeric, or `<= 0` | Keeps pipeline ₱ totals mathematically auditable. |
| `CONFLICTING_TENDER_METADATA` | **0** *(tested in QA)* | Same `Bid Reference No.` with conflicting ABC or Closing Date | Prevents silent overwrites when two rows disagree on deal value or deadline. |
| `ALREADY_CLOSED_STATUS` | **0** *(live mode only)* | `Status` in `{Closed, Awarded, CONCLUDED}` when `--historical-replay` is off | Blocks already-awarded notices from re-entering live daily sales triage. |

### Source Constraints & Honest Architecture Decisions
- **Why Local CSV Drop-In (No Live Scraper):** Live inspection of `open.philgeps.gov.ph/analytics/` (`api.philgeps.gov.ph`) confirmed public endpoints return aggregated counts only (raw exports require `ps-login`), while `notices.philgeps.gov.ph` exposes active notices only via ASP.NET WebForms HTML tables with no bulk export and session-locked detail pages. Meanwhile, [`philgeps.gov.ph/CmsHomePages/open-data`](https://philgeps.gov.ph/CmsHomePages/open-data) publishes official, full-schema CSV exports for both PhilGEPS 1.5 and mPhilGEPS. See [`data/README.md`](data/README.md) for full provenance and observed schema drift.
- **Date-Only Closing Assumption:** PhilGEPS 1.5 CSVs omit closing clock times (e.g., `20/08/2026`). The pipeline assigns `17:00:00 Asia/Manila` (standard PH government office cutoff) and explicitly tags those rows `(EOD assumed)` in the pipeline tracker. mPhilGEPS timestamps (e.g., `21-Jul-2026 02:00 PM`) are preserved to the minute.
- **Line-Item Rollup vs. Duplicates:** Official exports emit one row per line item and repeat the tender-level ABC on every row. Valid distinct line items sharing `(Source System, Bid Reference No.)` are rolled up into 1 tender row (`line_item_count` preserved, ABC counted once); exact duplicate rows and conflicting metadata rows are quarantined.

### Transparent Lead-Scoring Rubric (0–100 Points)
| Dimension | Max Pts | Deterministic Rule (`config/supplier_profile.yaml`) |
| :--- | :---: | :--- |
| **Budget Fit (ABC)** | 35 | Sweet spot `₱500K–₱10M` = `35 pts`; eligible `₱100K–₱50M` = `20 pts` |
| **Vertical Relevance** | 35 | Exact target ICT category (`20 pts`) + ICT keyword hits (`+10` for 1 hit, `+15` for 2+ hits); or `15 pts` fallback for non-target category with 2+ ICT keywords (guarded by `exclude_keywords`) |
| **SLA Urgency** | 20 | `CRITICAL (≤3 biz days)` = `20 pts`; `HIGH (4–7 biz days)` = `15 pts`; `STANDARD (>7 biz days)` = `10 pts` |
| **Region & Mode Fit** | 10 | Priority sales hub region (`+6 pts`, others `+2 pts`) + preferred competitive procurement mode (`+4 pts`) |

---

## Setup & Test Instructions

### Repository Structure
```text
├── config/supplier_profile.yaml   # B2B supplier qualification, SLA & scoring rules
├── data/
│   ├── README.md                  # Official PhilGEPS provenance & schema documentation
│   └── raw/                       # Unmodified 2026 Q3 PhilGEPS 1.5 & mPhilGEPS CSV slices
├── src/
│   ├── config.py                  # Strict YAML profile loader & validator
│   ├── ingest.py                  # Dual-schema auto-detector, Asia/Manila & PHP normalizer
│   ├── validate.py                # Schema validation, multi-line rollup & exception quarantine
│   ├── triage.py                  # Business-day SLA engine & deterministic 100-pt scorer
│   ├── reporting.py               # Formula-safe Excel workbook, CSV, JSON & HTML dashboard generator
│   └── run_pipeline.py            # CLI entry point
├── outputs/
│   ├── b2b_bid_pipeline.xlsx      # 3-tab executive Excel pipeline workbook
│   ├── dashboard.html             # Self-contained 1-page visual HTML dashboard
│   ├── qualified_bids.csv         # CRM-ready flat qualified leads export
│   ├── exceptions_log.csv         # Complete quarantined dirty-record audit trail
│   └── summary_metrics.json       # Verified machine-readable run summary
├── tests/
│   ├── fixtures/                  # Strictly isolated synthetic QA CSVs (never mixed with real data)
│   ├── test_ingest.py             # Schema detection, duplicate headers, date/currency edge cases
│   ├── test_validate.py           # Invalid IDs, duplicates, rollup, conflicts, status governance
│   ├── test_triage.py             # Business days, PH holidays, UTC/Manila boundaries, scoring
│   ├── test_end_to_end.py        # Full pipeline & reconciliation verification
│   └── test_security.py           # OWASP CSV and Excel formula injection neutralization tests
├── web/                           # Interactive React + TypeScript Vercel web app (live CSV drop-in)
│   ├── tests/security.test.ts     # Web CSV sanitization, ICS escaping & JSON restore validation tests
│   └── vercel.json                # Vite build, strict CSP security headers & SPA routing config
```

### Quickstart (Python Batch Engine & QA)
```bash
# 1. Create virtual environment and install minimal dependencies
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# 2. Run pipeline on the official 2026 Q3 PhilGEPS slices (historical replay as of 2026-07-15 PHT)
python -m src.run_pipeline \
  --input data/raw \
  --config config/supplier_profile.yaml \
  --output-dir outputs \
  --as-of-date 2026-07-15 \
  --historical-replay

# 3. Export verified bundle & downloadable Excel/CSV assets to web/public/
python -m src.export_web_bundle

# 4. For live daily exports dropped into data/raw/ (evaluates against current Asia/Manila clock)
python -m src.run_pipeline --input data/raw --config config/supplier_profile.yaml --output-dir outputs

# 5. Run the Python & Web QA suites (44 Python tests + 5 web security tests)
pytest -v
node --experimental-strip-types --test web/tests/security.test.ts
```

### Interactive Web App & Vercel Deployment
Live deployment: **[https://numbers-kohl-beta.vercel.app/](https://numbers-kohl-beta.vercel.app/)**

The repository includes a self-contained **React + TypeScript** web app in [`web/`](web/) paired with [`web/vercel.json`](web/vercel.json):
- **Instant Verified View:** Loads the verified Python run (`13,000` rows, `60` qualified bids, `₱327.17M` pipeline, `9,139` quarantined exceptions) immediately with vertical switching, interactive SLA/region/ABC filters, a slide-over Bid Detail Drawer with RA 9184 compliance tracking, Exceptions Log explorer, and 1-click Excel/CSV/ICS exports.
- **100% In-Browser CSV Drop-In Engine:** Visitors can drag and drop official PhilGEPS 1.5 or mPhilGEPS CSV exports (up to `50 MB`/file, `100 MB` combined) and re-run deterministic triage live in the browser across 4 vertical presets—with zero files leaving their machine.

```bash
# Run web app locally
cd web && npm install && npm run dev
```
