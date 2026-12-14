<div align="center">

<a href="https://numbers-kohl-beta.vercel.app/">
  <img src="docs/assets/licit-hero.svg" alt="Licit — Deterministic RA 9184 tender triage for PhilGEPS 1.5 & mPhilGEPS" width="100%" />
</a>

<br />

<h3>Deterministic RA 9184 tender triage built for Philippine government suppliers,<br />with zero silent drops and instant in-browser CSV processing.</h3>

<p>
  <strong>Licit</strong> is a free, open-source procurement triage desk for <strong>PhilGEPS 1.5</strong> and <strong>mPhilGEPS</strong> Open Data exports. It normalizes drifting portal schemas to Asia/Manila (PHT), rolls up multi-line notices without inflating Approved Budget (ABC), quarantines expired or invalid rows into an audit log, and scores every open opportunity on a transparent 100-point rubric—100% client-side in the browser or via the reproducible Python batch engine.
</p>

<br />

<a href="https://numbers-kohl-beta.vercel.app/">
  <img src="docs/assets/cta-launch.svg" alt="Launch Licit Workspace" width="310" />
</a>

<br /><br />

<a href="https://numbers-kohl-beta.vercel.app/"><img src="https://img.shields.io/badge/live_app-numbers--kohl--beta.vercel.app-EB5E28?style=flat-square&labelColor=1E1B18" alt="Live App" /></a>
<a href="#setup--test-instructions"><img src="https://img.shields.io/badge/tests-59_passing-584D3D?style=flat-square&labelColor=1E1B18" alt="Tests" /></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-EB5E28?style=flat-square&labelColor=1E1B18" alt="License: MIT" /></a>

<br />

<p>
  <a href="https://numbers-kohl-beta.vercel.app/"><strong>Launch Workspace</strong></a> ·
  <a href="#get-started">Get started</a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#verified-output-metrics">Verified metrics</a> ·
  <a href="#data-contract--exception-handling">Data contract</a> ·
  <a href="#setup--test-instructions">Documentation</a>
</p>

<br />

<a href="https://numbers-kohl-beta.vercel.app/">
  <img src="docs/screenshots/licit-overview.png" alt="Licit Workspace Overview" width="100%" />
</a>

<p>
  <sub><strong>The workspace at a glance:</strong> triage funnel, Asia/Manila deadline urgency, agency ABC concentration, and closing-soon tenders—all switchable across supplier verticals or your own CSV exports. <a href="https://numbers-kohl-beta.vercel.app/">Try it live</a></sub>
</p>

</div>

---

## What you get

- **Dual-schema auto-detection:** Ingests both official **PhilGEPS 1.5** (47 columns) and **mPhilGEPS** (45 columns) CSV exports, normalizing all dates to **Asia/Manila (PHT)** and all budgets to **PHP**.
- **Zero silent drops (hard reconciliation guard):** Every ingested row is accounted for across `valid_line_item_rows + quarantined_rows + future_published_excluded_rows == raw_rows_ingested`. Pipeline execution fails loudly if reconciliation breaks.
- **Tender-grain rollup (no ABC inflation):** Multi-line-item notices are rolled up by `(Source System, Bid Reference No.)` so each tender's ABC is counted once while preserving `line_item_count`.
- **Deterministic SLA & 100-point lead scoring:** Calculates remaining Philippine business days (excluding weekends and PH regular holidays), assigns urgency tiers (`CRITICAL ≤ 3d`, `HIGH 4–7d`, `STANDARD > 7d`), and ranks every qualified opportunity transparently—no LLM guesswork on dates, budgets, or pass/fail rules.
- **RA 9184 / SLCC readiness & CRM handoff:** Tracks deal stages (`New`, `Evaluating`, `Pursuing`, `Submitted`, `No-Bid`), **RA 9184 / RA 12009** compliance checklists, **50% SLCC** eligibility ceilings, `.ics` calendar deadline reminders, and formula-safe Excel/CSV exports locally in the browser.
- **100% client-side privacy & security hardening:** Drag and drop official CSV exports (up to `50 MB`/file, `100 MB` combined) with zero files leaving your machine. Protected by OWASP CSV/Excel formula neutralization, prototype-pollution-safe JSON workspace restore, CRLF-safe `.ics` escaping, and strict `Content-Security-Policy` headers in [`web/vercel.json`](web/vercel.json).

> *Independent open-source tool — not affiliated with PS-PhilGEPS or DBM.*

---

## Verified output metrics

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

## Data contract & exception handling

### Why bad records are quarantined (never silently dropped)
Every row that fails validation is written verbatim to [`outputs/exceptions_log.csv`](outputs/exceptions_log.csv) with its source file, CSV row number, raw values, and an explicit failure code:

| Exception Code | Verified Count | Trigger Rule | Why We Quarantine It |
| :--- | :---: | :--- | :--- |
| `EXPIRED_PAST_CLOSING` | **5,204** | `closing_at < as_of_dt` (Asia/Manila) | Stops sales reps from wasting bid-prep hours on already-closed deadlines. |
| `INVALID_REFERENCE_ID` | **3,225** | Blank, `NULL`, or `0` | PhilGEPS 1.5 emits `Bid Reference No. = 0` on Alternative Mode (AMP) award-only rows with no active public bid window. |
| `CANCELLED_OR_FAILED_NOTICE` | **682** | `Status` in `{Cancelled, Failed}` | Prevents dead or failed procurements from inflating pipeline forecasts. |
| `DUPLICATE_RECORD` | **27** | Repeated `(System, Ref ID, Line Key)` or duplicate tender-only row | Eliminates duplicate export lines that distort lead counts and rep assignments. |
| `CLOSING_BEFORE_PUBLISHED` | **1** | `closing_at < published_at` | Flags chronologically impossible source agency data-entry errors for review. |
| `MISSING_OR_INVALID_CLOSING_DATE` | **0** *(tested)* | Blank, `'NULL'`, or unparseable date | Prevents unscheduled tenders from silently corrupting SLA urgency tiers. |
| `INVALID_ABC_AMOUNT` | **0** *(tested)* | Missing, non-numeric, or `<= 0` | Keeps pipeline ₱ totals mathematically auditable. |
| `CONFLICTING_TENDER_METADATA` | **0** *(tested)* | Same `Bid Reference No.` with conflicting ABC or Closing Date | Prevents silent overwrites when two rows disagree on deal value or deadline. |
| `ALREADY_CLOSED_STATUS` | **0** *(live mode)* | `Status` in `{Closed, Awarded, CONCLUDED}` when `--historical-replay` is off | Blocks already-awarded notices from re-entering live daily sales triage. |

### Transparent lead-scoring rubric (0–100 points)

| Dimension | Max Pts | Deterministic Rule (`config/supplier_profile.yaml`) |
| :--- | :---: | :--- |
| **Budget Fit (ABC)** | 35 | Sweet spot `₱500K–₱10M` = `35 pts`; eligible `₱100K–₱50M` = `20 pts` |
| **Vertical Relevance** | 35 | Exact target ICT category (`20 pts`) + ICT keyword hits (`+10` for 1 hit, `+15` for 2+ hits); or `15 pts` fallback for non-target category with 2+ ICT keywords (guarded by `exclude_keywords`) |
| **SLA Urgency** | 20 | `CRITICAL (≤3 biz days)` = `20 pts`; `HIGH (4–7 biz days)` = `15 pts`; `STANDARD (>7 biz days)` = `10 pts` |
| **Region & Mode Fit** | 10 | Priority sales hub region (`+6 pts`, others `+2 pts`) + preferred competitive procurement mode (`+4 pts`) |

---

## Get started

### Option 1 — Use the live web workspace (no install)
Open **[numbers-kohl-beta.vercel.app](https://numbers-kohl-beta.vercel.app/)** to explore the verified 13,000-row dataset or click **Upload CSV** to drop your own PhilGEPS 1.5 / mPhilGEPS exports locally in the browser.

### Option 2 — Run locally (Web App)
```bash
cd web
npm install
npm run dev
```

### Option 3 — Run the Python batch engine & QA suite
```bash
# 1. Create virtual environment and install dependencies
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

# 4. Run Python & Web QA suites (44 Python tests + 15 web unit tests)
pytest -v
node --experimental-strip-types --test web/tests/security.test.ts web/tests/formatDisplay.test.ts
```

---

## Setup & test instructions

### Repository structure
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
├── tests/                         # 44 Python pytest tests on isolated synthetic fixtures
└── web/                           # Interactive React + TypeScript Licit workspace (Vercel)
```

### Batch deliverables
- **Sales-Ready Excel Pipeline Tracker** ([`outputs/b2b_bid_pipeline.xlsx`](outputs/b2b_bid_pipeline.xlsx)) — 3 formatted tabs: Summary Metrics, Qualified Bids (sorted by SLA Urgency → Lead Score), and Exceptions Log.
- **Static 1-Page Executive Dashboard** ([`outputs/dashboard.html`](outputs/dashboard.html)) — opens directly in any browser without Python.
