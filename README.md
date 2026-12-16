# RedFlag

[![CI](https://github.com/edwardh0408-ops/pipaF26_Team1/actions/workflows/ci.yml/badge.svg)](https://github.com/edwardh0408-ops/pipaF26_Team1/actions/workflows/ci.yml)

**Live app:** https://pipaf26team1-production.up.railway.app

RedFlag helps a supplier decide whether to offer a UK restaurant or café credit terms. You search for a company by name or number and check it in one click. The backend runs model v2 on that company’s latest public-record snapshot, estimates the chance it ends in insolvency or compulsory strike-off, and turns that into a decision: **offer 60-day payment terms** or **ask for payment upfront**.

**Model.** `model_v2.json` is the fitted v2 gradient-boosted trees (XGBoost, 500 trees of depth 3) exported by `train_v2.py` in the model repo. `model_v2.py` turns a company's latest snapshot into the 45 model features and walks the trees from JSON (the app needs no XGBoost). The 45 features are 24 filing-behaviour signals, 9 figures from accounts filed on or before the snapshot date, and 12 point-in-time signals: how filing lateness, strike-off warnings, directors and filing counts changed since the previous snapshot, changes between the last two accounts filings, insolvency or dissolution filings already on record, directors who also served at a company with one of those filings, and the SIC failure rate stored in the model file. It returns the chance the company ends in insolvency or compulsory strike-off, plus how much each feature moved that chance. There is no fitting or evaluation code in this repo. To update the model, run `python train_v2.py` in the model repo and copy `outputs/v2_model.json` here unchanged as `model_v2.json`. Do not edit that file by hand.

The model is trained in a separate repository: https://github.com/edwardh0408-ops/PIPAIF26_Team1_Model_v1.

## Architecture

```mermaid
flowchart LR
    CH[Companies House<br/>public records + iXBRL accounts] --> S[Scraper + preprocessing<br/>model repo]
    S --> T[train_v2.py<br/>XGBoost, 500 trees, depth 3]
    T -->|v2_model.json copied in| M[model_v2.py<br/>walks the trees from JSON]
    S --> DB[(PostgreSQL on Railway<br/>company, company_snapshot,<br/>company_sic, company_accounts)]
    DB --> API[Flask API app.py<br/>guardrails, reasons, terms]
    M --> API
    API --> UI[React frontend<br/>Dashboard, Company, Screen a list, How it works]
```

The app has three layers:

- **Browser.** The React page in `frontend/` searches for a company by name or number and sends that company number to the model endpoint.
- **Flask backend.** `app.py` serves the JSON APIs and, in production, the built React page. It reads `DATABASE_URL` from the environment (via a private `.env` file locally) and talks to Postgres with `psycopg2`. `model_v2.py` loads the fitted forest from `model_v2.json` and scores each company.
- **PostgreSQL on Railway.** Company profiles and snapshot metrics live in a PostgreSQL database hosted on Railway. The app does not store data locally.

## Local setup

1. Clone the repository and open a terminal in the project root.

2. Create and activate a Python virtual environment.

   **Linux / macOS:**

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   ```

   **Windows (PowerShell):**

   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

3. Install dependencies:

   ```bash
   pip install -r requirements.txt
   ```

4. Create a private `.env` file in the project root. Do not commit it. It must define:

   - `DATABASE_URL` — connection string for the Railway PostgreSQL database

   Never put real connection strings, passwords, or other secrets in this README or in files that are committed to git.

## Run locally

Use two terminals after the setup above.

**Backend.** From the project root, with the virtual environment active:

```bash
python3 app.py
```

Flask listens on [http://127.0.0.1:5000](http://127.0.0.1:5000).

**Frontend:**

```bash
cd frontend && npm install && npm run dev
```

Open the URL Vite prints, usually [http://127.0.0.1:5173](http://127.0.0.1:5173). The dev server proxies `/api` to the Flask app on port 5000.

On Railway, the Docker image builds the React app in a Node stage, copies that build into the Python image, and Gunicorn serves it (`gunicorn --bind 0.0.0.0:$PORT app:app`).

## Tests (PRD-20)

From the repo root:

```bash
pip install -r requirements-dev.txt
pytest
```

`tests/test_api.py` needs no database: it swaps the database cursor for a small fake with four companies (a normal one, a dissolved one, one that never filed accounts, a brand-new one). It checks that the model still reproduces its stored check rows, the expected-cost formula and tie-break in `recommend_terms`, `read_settings` validation, `confidence`, every PRD-13 guardrail, that "Why this score" adds up (PRD-14), and the API: `/api/predict` (200, 400, 404), `/api/predict_batch`, `/api/search`, `/api/health`, and JSON errors when the database is down.

**CI.** `.github/workflows/ci.yml` runs on every pull request and every push to `main`: `pytest` on Python 3.12, and `npm ci`, `npm run lint`, `npm run build` in `frontend/` on Node 22. A red check means don't merge.

## Routes

### Pages

Flask serves the built React app for every path that is not `/api/...`, so each page loads directly and on refresh.

| Page | What it's for |
|---|---|
| `/` Dashboard | Search a company by name or number; "Your customers" (saved in this browser, riskiest first) |
| `/company/:number` | One company: grade, chance of failure, recommended terms (costs behind "See why"), why this score, add to my customers, export PDF, Companies House link |
| `/screen` | Screen a list: paste numbers or load the sample list, see the totals, download CSV or PDF |
| `/how-it-works` | Plain-English explanation of the score, the grades and the terms |
| `/check?company=...` | Old link format; redirects to `/company/...` |

"Your numbers" (monthly order, margin, walk-away) lives in a side drawer and is shared by every page.

### `GET /api/search`

Takes a query parameter `q` (a company name or number). `q` is trimmed and capped at 80 characters.

- If `q` is shorter than 2 characters, the response is HTTP 400: `{"error": "Type at least 2 characters"}`.
- Otherwise it returns a JSON list of up to 10 companies that have snapshot data, so each one can be scored. Each object has `company_number`, `company_name`, `status_today`, and `incorporated` (`YYYY-MM-DD`). A name matches anywhere in the company name; a number matches from the start of the company number, and those number matches are listed first. If nothing matches, the response is `[]` with HTTP 200.

### `POST /api/predict`

Accepts JSON with a company number, for example `{"company_number": "04390457"}`, and optional `settings` for the recommended terms:

| Setting | JSON key | Default | Allowed range |
|---|---|---|---|
| Typical monthly order from this customer (£) | `monthly_order_gbp` | 4500 | 100 – 1,000,000 |
| Your gross margin (%) | `gross_margin_pct` | 28 | 1 – 90 |
| Chance a good customer leaves if you ask for payment upfront (%) | `walkaway_pct` | 30 | 0 – 100 |
| Of those, the share who'd also leave over 30-day terms (%) | `walkaway_30day_share_pct` | 33.3 (1/3) | 0 – 100 |
| Of those, the share who'd also leave over a 50% deposit (%) | `walkaway_deposit_share_pct` | 66.7 (2/3) | 0 – 100 |

Each setting is optional; a missing one uses its default. A value that is not a number (strings and booleans included) or is out of range → HTTP 400, e.g. `{"error": "settings.gross_margin_pct must be a number from 1 to 90"}`.

- Loads the company’s latest row from `company_snapshot`, the previous snapshot (for the change features), accounts filed on or before that date, insolvency and dissolution filings, and director appointments. It also loads `jurisdiction`, `last_accounts_type`, `company_status`, and `date_of_creation` from `company` and SIC codes from `company_sic`. The SIC failure rate comes from `model_v2.json`, not from a query.
- Runs `model_v2.build_features` and `model_v2.predict`. `prediction` is still the evaluated 1/3 rule: probability ≥ `threshold_default` (1/3) → `higher_risk`, otherwise `lower_risk`.
- **Recommended terms (`decision`).** With V = monthly order, G = 12 × V × margin (yearly gross profit from the customer), w = walk-away share (`walkaway_pct`), s30 = `walkaway_30day_share_pct` / 100, sD = `walkaway_deposit_share_pct` / 100 and p = the model's probability, each option's expected cost = p × exposure + (1 − p) × lost share × G:
  - `Offer 60-day terms`: exposure 2 × V, lost share 0
  - `Offer 30-day terms`: exposure 1 × V, lost share s30 × w (default w / 3)
  - `Take a 50% deposit, 30 days on the rest`: exposure 0.5 × V, lost share sD × w (default 2w / 3)
  - `Ask for payment upfront`: exposure 0, lost share w
  
  The recommended option has the lowest expected cost; on a tie within £1, the more lenient option (higher in the list) wins. With the defaults, upfront payment beats 60-day terms once p > about 1/3, the rule v2 was evaluated with.
- Returns `company_number`, `company_name`, `status_today`, `incorporated`, `as_of_date`, `probability`, `band`, `prediction`, `decision`, `options`, `settings`, `assumptions`, `confidence`, `reasons`, `average_probability`, and `companies_house_url`.
- `confidence` is `{"level": "low" | "normal", "reasons": [...]}`. The level is `low` when the score rests on very little information: no accounts filed yet, the company is less than 18 months old, or fewer than 5 filings on record. Each condition that applies adds one reason.
- `reasons` groups the model's per-feature contributions into plain-English signs (`raising` and `lowering`), each with `key`, `text`, and `effect_points`. `average_probability` is the average company's chance from the model. `companies_house_url` links to that company's filing history on Companies House. Effect points are 100 × the model's contribution for that sign, so they add up to 100 × (`probability` − `average_probability`). `reasons.other_points` (PRD-14) is the part not covered by the signs shown in `raising` and `lowering` (smaller signs, surprising signs and rounding), so round(100 × `average_probability`) + shown points + `other_points` = round(100 × `probability`).
- `options` lists all four options as `{"option", "expected_cost_gbp"}`, in the order above. `settings` echoes the settings used (defaults filled in). `assumptions` (PRD-18) lists every assumption behind the costs in plain English, so the page can show them next to "Your numbers". Lost profit is counted over 12 months.
- Missing `company_number` → HTTP 400. Company not found, or no snapshot rows → HTTP 404.

**Guardrails (PRD-13).** Business rules on top of the model. They never change `probability`, `band` or `prediction`.
- `override: "not_trading"`: Companies House status today is not `active` (dissolved, liquidation, administration, …). `decision` becomes `Do not trade: company is …` and `display_band` is `null`. The list screener leaves these companies out of its money figures.
- `override: "never_filed"`: no accounts ever filed and the company is older than 21 months (first accounts are legally due by then). `display_band` is `null` and the recommendation is at most "Take a 50% deposit, 30 days on the rest".
- `override: "limited_data"`: any other low-confidence score. `display_band` is `null` and the recommendation is at most "Offer 30-day terms".
- Otherwise `override` is `null` and `display_band` equals `band`.
- `reasons.surprising` lists signs whose direction contradicts basic credit sense (e.g. negative net assets lowering risk, on-time filing raising it). Each sign has `counterintuitive: true` there and is left out of `raising` / `lowering`.

**Risk card.** The page shows the result as a card: the company name and its Companies House status today (in red, with a warning, when it is not `active`), an A–E band badge with its label and meaning, the % chance of insolvency or strike-off, a Low confidence notice when `confidence.level` is `low`, a "Why this score" section with raising/lowering signs and a Companies House link, the recommended terms with each option's expected cost (the cheapest highlighted), and a footer with the data date. Bands compare a company with the others RedFlag has studied (A = safest fifth, E = riskiest fifth).

### `POST /api/predict_batch` (PRD-17)

Scores up to 200 companies in one request and one database query, so the list screener doesn't fire one request per company. `/api/predict` is unchanged.

```json
{"companies": ["04390457", {"company_number": "SC507869", "monthly_order_gbp": 900}],
 "settings": {"gross_margin_pct": 30}}
```

- Each item is a company number, or an object with `company_number` and an optional `monthly_order_gbp` for that customer (real customers differ in size; it overrides `settings.monthly_order_gbp` for that company only).
- Returns `{"results": [...], "not_found": [...], "settings": {...}}`. Each result has exactly the same fields as `/api/predict`. Results keep the order given; repeated numbers are scored once; numbers with no snapshot data are listed in `not_found`.
- Empty or missing list, more than 200 items, an item without a number, or a bad setting → HTTP 400 with `{"error": "..."}`.

### `GET /api/health`

For Railway's health check. Returns `{"status": "ok", "db": true, "model": "v2"}` (HTTP 200), or `"status": "degraded", "db": false` with HTTP 503 when the database can't be reached.

### Errors, limits and caching (PRD-19)

- Every `/api/*` error is JSON `{"error": "..."}`: 400 bad input, 404 not found, 429 too many requests, 503 database unavailable, 500 anything unexpected (details go to the server log, never to the browser).
- Rate limit: 300 requests per minute per IP on `/api/*` (set `RATE_LIMIT_PER_MINUTE` to change it). `/api/health` is not limited.
- Database connections come from a small pool per worker (`psycopg2.pool.ThreadedConnectionPool`, 1–5 connections, 5 s connect timeout).
- `GET /api/model` is cacheable for 1 hour and `GET /api/search` for 60 seconds.
- Production runs `gunicorn --workers 2 --threads 4 --timeout 30`. Python dependencies are pinned in `requirements.txt`.

### `GET /api/model`

Returns `model`, `target`, `training_companies` and `track_record` from `model_v2.json` (no database access). The page uses it for the "How accurate is RedFlag?" section; if the request fails, that section is hidden.

### Screening a list

On `/screen`, paste up to 200 company numbers, load the sample list, or upload a CSV with a `company_number` column and an optional `monthly_order_gbp` column (each customer then uses its own order size). The page sends one `POST /api/predict_batch` request with your current settings (PRD-17). It shows a bar of how the list splits by grade (plus no grade and already failed), filters for "Need attention" and "OK for credit terms", and downloads the results as CSV (with each customer's monthly order). The summary uses only companies that were found. With p = a company's probability and V = its monthly order:
- Expected bad debt if everyone gets 60-day terms = Σ p × 2V.
- Bad case (1 year in 10) = Σ p × 2V + 1.2816 × √(Σ p(1 − p)(2V)²), a normal approximation to the 90th percentile.
- Expected cost with 60-day terms for everyone = Σ the expected cost of each company's "Offer 60-day terms" option.
- Expected cost following RedFlag = Σ the expected cost of each company's recommended option; the difference is the saving.

## Updating the model

Do not edit `model_v2.json` by hand. In the model repo, run `python train_v2.py`, then copy `outputs/v2_model.json` into this repo as `model_v2.json`.
