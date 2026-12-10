# Company Health Tracker

Company Health Tracker helps a supplier decide whether to offer a UK restaurant or café credit terms. The page shows a sample of companies from a PostgreSQL database. You enter a company number and click **Run model**. The backend runs model v2 on that company’s latest public-record snapshot, estimates the chance it ends in insolvency or compulsory strike-off, and turns that into a decision: **offer 60-day payment terms** or **ask for payment upfront**.

**Model.** `model_v2.json` is the fitted v2 random forest (100 trees, depth 4) exported by `train_v2.py` in the model repo. `model_v2.py` turns a company's latest snapshot into the 24 model features and walks the trees. It returns the chance the company ends in insolvency or compulsory strike-off, plus how much each feature moved that chance. There is no fitting or evaluation code in this repo. To update the model, run `python train_v2.py` in the model repo and copy `outputs/v2_model.json` here unchanged.

The model is trained in a separate repository: https://github.com/edwardh0408-ops/PIPAIF26_Team1_Model_v1.

## Architecture

The app has three layers:

- **Browser.** The React page in `frontend/` loads company rows from the API and sends a company number to the model endpoint when you click **Run model**.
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

## Routes

### `GET /`

Serves the Company Health Tracker page. The page fetches `/api/items` on load and posts to `/api/predict` when you enter a company number and click **Run model**.

### `GET /api/items`

Returns JSON for the first three rows of the `company` table, ordered by name. Each object has `company_number`, `company_name`, `incorporated` (`YYYY-MM-DD`), and `status_today`.

### `POST /api/predict`

Accepts JSON with a company number, for example `{"company_number": "11837902"}`.

- Loads the company’s latest row from `company_snapshot`, plus `jurisdiction`, `last_accounts_type`, `company_status`, and `date_of_creation` from `company` and SIC codes from `company_sic`.
- Runs `model_v2.build_features` and `model_v2.predict`, then applies the decision rule:
  - probability ≥ `threshold_default` (1/3) → **Ask for payment upfront** (`prediction`: `higher_risk`)
  - otherwise → **Offer 60-day payment terms** (`prediction`: `lower_risk`)
- Returns `company_number`, `company_name`, `status_today`, `incorporated`, `as_of_date`, `probability`, `band`, `prediction`, and `decision`.
- Missing `company_number` → HTTP 400. Company not found, or no snapshot rows → HTTP 404.

## Updating the model

Do not edit `model_v2.json` by hand. In the model repo, run `python train_v2.py`, then copy `outputs/v2_model.json` into this repo as `model_v2.json`.
