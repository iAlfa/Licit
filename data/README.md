# PhilGEPS Data Provenance & Schema Notes

## Official Data Sources

All records in `data/raw/` are **unmodified contiguous slices** downloaded directly from the official Philippine Government Electronic Procurement System (**PhilGEPS**) Open Data Portal on **2026-12-02**:

- **Portal URL:** https://philgeps.gov.ph/CmsHomePages/open-data
- **PhilGEPS 1.5 Q3 2026 Export (`DATASETS_PHILGEPS_2026_JULY-SEPTEMBER.csv`, 124.8 MB full file):**
  - Local sample: [`data/raw/philgeps_1_5_2026_q3_sample.csv`](raw/philgeps_1_5_2026_q3_sample.csv) (first 7,500 data rows, 47 columns)
- **mPhilGEPS Q3 2026 Export (`DATASETS_MPHILGEPS_2026_JULY-SEPT.csv`, 59.9 MB full file):**
  - Local sample: [`data/raw/mphilgeps_2026_q3_sample.csv`](raw/mphilgeps_2026_q3_sample.csv) (first 5,500 data rows, 45 columns)

> **Zero Synthetic Contamination Policy:** No rows in `data/raw/` have been edited, fabricated, or augmented. Synthetic QA edge-case fixtures live strictly under `tests/fixtures/` and are never mixed into `outputs/`.

---

## Why Local CSV Drop-In (Instead of Live Scraping)?

During Phase 1 live inspection of all three official PhilGEPS surfaces:

1. **`https://open.philgeps.gov.ph/analytics/` (`api.philgeps.gov.ph`):** Public endpoints return **aggregated counts and totals only** (monthly bid counts, top-agency summaries). Raw API/export screens sit behind `ps-login`.
2. **`https://notices.philgeps.gov.ph/` (`SplashOpportunitiesSearchUI.aspx`):** Displays active public tenders in ASP.NET WebForms HTML tables with **no bulk CSV/Excel export button**. Full fields (`ABC`, `Procurement Mode`, `Area of Delivery`, `Status`) require fetching each individual `SplashBidNoticeAbstractUI.aspx` page using a live session cookie (stateless deep links redirect to `ErrorPage.aspx`).
3. **`https://philgeps.gov.ph/CmsHomePages/open-data`:** Publishes official, machine-readable CSV datasets for both **PhilGEPS 1.5** and **mPhilGEPS** with full tender, line-item, budget, agency, and status columns.

Building a deterministic **local CSV drop-in pipeline** avoids brittle WebForms scraping, guarantees 100% reproducibility, and lets an Operations or Sales team drop any newly downloaded PhilGEPS 1.5 or mPhilGEPS CSV into `data/raw/` and re-run in seconds.

---

## Observed Schema Differences (Auto-Detected by `src/ingest.py`)

| Canonical Concept | PhilGEPS 1.5 CSV (47 cols) | mPhilGEPS CSV (45 cols) | Normalization Applied |
| :--- | :--- | :--- | :--- |
| Budget (ABC) | `Approved Budget of the Contract` | `Approved Budget for the Contract (ABC)` | Auto-mapped; strips `PHP`/`₱`/commas; rejects `<= 0` or `NULL` |
| Published Date | `D/M/YYYY` or `DD/MM/YYYY` (`3/9/2026`) | `DD-Mon-YYYY` (`14-Jul-2026`) | Normalized to `Asia/Manila` (`+08:00`) |
| Closing Date | `D/M/YYYY`, `DD/MM/YYYY`, or `'NULL'` | `DD-Mon-YYYY hh:mm AM/PM` (`21-Jul-2026 02:00 PM`) | Date-only closing defaults to `17:00 PHT` (flagged `EOD assumed`); `'NULL'` quarantined |
| Delivery Period | `Delivery Period` | `Delivery Period/Contract Duration` | Auto-mapped |
| Line-Item Name | `Item Name` | `Item/Lot Name` *(appears twice: cols 21 & 30!)* | Positional first-index lookup prevents award-column overwrite |
| Unit of Measure | `UOM` | `Unit of Measure` | Auto-mapped |
| Region Casing | `Caraga`, `Negros Island Region` | Mixed (`CARAGA`, `Caraga`, `NEGROS ISLAND REGION`) | Canonicalized to consistent region labels |

---

## Dropping In New Exports

1. Download any PhilGEPS 1.5 or mPhilGEPS CSV from https://philgeps.gov.ph/CmsHomePages/open-data (or a live export matching either schema).
2. Place the CSV file(s) in `data/raw/` (or pass explicit file paths via `--input`).
3. Run:
   ```bash
   python -m src.run_pipeline --input data/raw --config config/supplier_profile.yaml --output-dir outputs
   ```
   For historical archive replay against a specific evaluation date (Asia/Manila), pass `--as-of-date YYYY-MM-DD --historical-replay`.
