import os
from datetime import date, datetime
from pathlib import Path

import psycopg2
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from psycopg2.extras import RealDictCursor

import model_v2

load_dotenv()

app = Flask(__name__)
DIST_DIR = Path(__file__).resolve().parent / "frontend" / "dist"

SEARCH_QUERY = """
SELECT c.company_number, c.company_name, c.company_status AS status_today,
       c.date_of_creation AS incorporated
FROM company c
WHERE (c.company_name ILIKE %s OR c.company_number ILIKE %s)
  AND EXISTS (SELECT 1 FROM company_snapshot s WHERE s.company_number = c.company_number)
ORDER BY (c.company_number ILIKE %s) DESC, c.company_name
LIMIT 10
"""

# One row of model inputs for a company: its latest yearly snapshot, plus the
# profile fields the tree also uses (jurisdiction, last accounts type, SIC codes).
FEATURES_QUERY = """
SELECT
    c.company_number,
    c.company_name,
    c.jurisdiction,
    c.last_accounts_type,
    c.company_status AS status_today,
    c.date_of_creation AS incorporated,
    s.as_of_date,
    s.age_years,
    s.accounts_filings,
    s.avg_days_late_accounts,
    s.max_days_late_accounts,
    s.days_since_last_accounts,
    s.directors_active,
    s.director_resignations_12m,
    s.director_appointments_12m,
    s.address_changes,
    s.strike_off_warnings,
    s.charges_created,
    s.charges_outstanding,
    s.filings_total,
    (SELECT COUNT(*) FROM company_sic cs WHERE cs.company_number = c.company_number) AS n_sic_codes,
    (SELECT sic_code FROM company_sic cs WHERE cs.company_number = c.company_number AND position = 1) AS sic_1,
    (SELECT sic_code FROM company_sic cs WHERE cs.company_number = c.company_number AND position = 2) AS sic_2,
    (SELECT sic_code FROM company_sic cs WHERE cs.company_number = c.company_number AND position = 3) AS sic_3,
    (SELECT sic_code FROM company_sic cs WHERE cs.company_number = c.company_number AND position = 4) AS sic_4
FROM company c
JOIN company_snapshot s ON s.company_number = c.company_number
WHERE c.company_number = %s
ORDER BY s.as_of_date DESC
LIMIT 1
"""


def get_database_url():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL environment variable is not set")
    return database_url


def format_incorporated(value):
    if isinstance(value, (date, datetime)):
        return value.strftime("%Y-%m-%d")
    if value is None:
        return None
    return str(value)


def escape_like(value):
    """Escape \\, % and _ so user input is matched literally."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def sic_and_count(row):
    """The v2 features read sic_1 and n_sic_codes; blank sic_1 means no SIC code."""
    row = dict(row)
    row["sic_1"] = (row["sic_1"] or "none").strip()
    return row


def confidence(row):
    """Warn when the score rests on very little information."""
    reasons = []
    if int(row["accounts_filings"]) == 0:
        reasons.append("No accounts filed yet")
    if float(row["age_years"]) < 1.5:
        reasons.append("Company is less than 18 months old")
    if int(row["filings_total"]) < 5:
        reasons.append("Fewer than 5 filings on record")
    return {"level": "low" if reasons else "normal", "reasons": reasons}


@app.route("/", defaults={"filename": ""})
@app.route("/<path:filename>")
def frontend(filename):
    """Serve the built React app. API routes are registered separately and take precedence."""
    if filename == "api" or filename.startswith("api/"):
        return jsonify({"error": "Not found"}), 404

    if filename:
        dist_root = DIST_DIR.resolve()
        candidate = (DIST_DIR / filename).resolve()
        if (candidate == dist_root or dist_root in candidate.parents) and candidate.is_file():
            return send_from_directory(DIST_DIR, filename)

    return send_from_directory(DIST_DIR, "index.html")


@app.route("/api/search")
def api_search():
    q = (request.args.get("q") or "").strip()
    if len(q) < 2:
        return jsonify({"error": "Type at least 2 characters"}), 400
    q = escape_like(q[:80])
    params = (f"%{q}%", f"{q}%", f"{q}%")

    with psycopg2.connect(get_database_url()) as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(SEARCH_QUERY, params)
            rows = cur.fetchall()

    results = [
        {
            "company_number": row["company_number"],
            "company_name": row["company_name"],
            "status_today": row["status_today"],
            "incorporated": format_incorporated(row["incorporated"]),
        }
        for row in rows
    ]
    return jsonify(results)


@app.route("/api/predict", methods=["POST"])
def api_predict():
    body = request.get_json(silent=True)
    company_number = body.get("company_number") if isinstance(body, dict) else None
    if not isinstance(company_number, str) or not company_number.strip():
        return jsonify({"error": "company_number is required"}), 400
    company_number = company_number.strip().upper()

    with psycopg2.connect(get_database_url()) as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(FEATURES_QUERY, (company_number,))
            row = cur.fetchone()

    if row is None:
        return jsonify({"error": f"No snapshot data for company {company_number}"}), 404

    row = sic_and_count(row)
    probability, contributions = model_v2.predict(model_v2.build_features(row))
    higher_risk = probability >= model_v2.MODEL["threshold_default"]
    return jsonify(
        {
            "company_number": row["company_number"],
            "company_name": row["company_name"],
            "status_today": row["status_today"],
            "incorporated": format_incorporated(row["incorporated"]),
            "as_of_date": format_incorporated(row["as_of_date"]),
            "probability": round(probability, 4),
            "band": model_v2.band(probability),
            "prediction": "higher_risk" if higher_risk else "lower_risk",
            "decision": "Ask for payment upfront" if higher_risk else "Offer 60-day payment terms",
            "confidence": confidence(row),
        }
    )


if __name__ == "__main__":
    app.run(debug=True)
