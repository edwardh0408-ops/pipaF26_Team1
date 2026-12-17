import logging
import os
import threading
import time
from collections import defaultdict, deque
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path

import psycopg2
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory
from psycopg2 import pool
from psycopg2.extras import RealDictCursor
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

import model_v2

load_dotenv()

app = Flask(__name__)
# Railway sits behind one proxy: trust its X-Forwarded-For so rate limits see the real client IP.
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)
DIST_DIR = Path(__file__).resolve().parent / "frontend" / "dist"
log = logging.getLogger("redflag")

# PRD-19: limits and caching.
RATE_LIMIT_PER_MINUTE = int(os.environ.get("RATE_LIMIT_PER_MINUTE", "300"))
MODEL_CACHE_SECONDS = 3600
SEARCH_CACHE_SECONDS = 60

SEARCH_QUERY = """
SELECT c.company_number, c.company_name, c.company_status AS status_today,
       c.date_of_creation AS incorporated
FROM company c
WHERE (c.company_name ILIKE %s OR c.company_number ILIKE %s)
  AND EXISTS (SELECT 1 FROM company_snapshot s WHERE s.company_number = c.company_number)
ORDER BY (c.company_number ILIKE %s) DESC, c.company_name
LIMIT 10
"""

# One company's model inputs. The latest snapshot is chosen first, then the
# laterals use that date, so history and peer counts are not repeated for
# every older snapshot.
def _features_sql(where):
    return f"""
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
    (SELECT sic_code FROM company_sic cs WHERE cs.company_number = c.company_number AND position = 4) AS sic_4,
    acc.net_assets,
    acc.current_assets,
    acc.net_current_assets,
    acc.cash,
    acc.employees,
    acc.prior_net_assets,
    prev.prev_avg_days_late_accounts,
    prev.prev_strike_off_warnings,
    prev.prev_directors_active,
    prev.prev_filings_total,
    prev.has_previous_snapshot,
    (
        SELECT COUNT(*)::float
        FROM company_snapshot earlier
        WHERE earlier.company_number = c.company_number AND earlier.as_of_date < s.as_of_date
    ) AS snapshots_so_far,
    acc_chg.filing_total_assets_less_cl,
    acc_chg.filing_net_assets,
    acc_chg.filing_prev_net_assets,
    acc_chg.filing_cash,
    acc_chg.filing_prev_cash,
    acc_chg.filing_employees,
    acc_chg.filing_prev_employees,
    (
        SELECT LEAST(5, COUNT(DISTINCT f.filed_on))::float
        FROM filing f
        WHERE f.company_number = c.company_number
          AND f.category IN ('insolvency', 'dissolution')
          AND f.filed_on <= s.as_of_date
    ) AS formal_filings_before,
    (
        SELECT LEAST(5, COUNT(*))::float
        FROM (
            SELECT DISTINCT UPPER(BTRIM(oa.officer_name)) || '|' || oa.dob_year::text || '|' || oa.dob_month::text AS identity
            FROM officer_appointment oa
            WHERE oa.company_number = c.company_number
              AND oa.appointed_on <= s.as_of_date
              AND oa.dob_year IS NOT NULL
              AND oa.dob_month IS NOT NULL
              AND BTRIM(oa.officer_name) <> ''
        ) here
        WHERE EXISTS (
            SELECT 1
            FROM officer_appointment other
            JOIN filing peer_filing ON peer_filing.company_number = other.company_number
            WHERE other.company_number <> c.company_number
              AND other.appointed_on <= s.as_of_date
              AND other.dob_year IS NOT NULL
              AND other.dob_month IS NOT NULL
              AND UPPER(BTRIM(other.officer_name)) || '|' || other.dob_year::text || '|' || other.dob_month::text = here.identity
              AND peer_filing.category IN ('insolvency', 'dissolution')
              AND peer_filing.filed_on <= s.as_of_date
        )
    ) AS directors_on_failed_peers
FROM company c
JOIN LATERAL (
    SELECT * FROM company_snapshot s
    WHERE s.company_number = c.company_number
    ORDER BY s.as_of_date DESC
    LIMIT 1
) s ON TRUE
LEFT JOIN LATERAL (
    SELECT * FROM company_accounts a
    WHERE a.company_number = c.company_number AND a.filed_on <= s.as_of_date
    ORDER BY a.filed_on DESC, a.made_up_date DESC NULLS LAST
    LIMIT 1
) acc ON TRUE
LEFT JOIN LATERAL (
    SELECT
        prev.avg_days_late_accounts AS prev_avg_days_late_accounts,
        prev.strike_off_warnings AS prev_strike_off_warnings,
        prev.directors_active AS prev_directors_active,
        prev.filings_total AS prev_filings_total,
        TRUE AS has_previous_snapshot
    FROM company_snapshot prev
    WHERE prev.company_number = c.company_number AND prev.as_of_date < s.as_of_date
    ORDER BY prev.as_of_date DESC
    LIMIT 1
) prev ON TRUE
LEFT JOIN LATERAL (
    SELECT
        (ARRAY_AGG(total_assets_less_cl ORDER BY filed_on DESC, transaction_id DESC))[1] AS filing_total_assets_less_cl,
        (ARRAY_AGG(net_assets ORDER BY filed_on DESC, transaction_id DESC))[1] AS filing_net_assets,
        (ARRAY_AGG(net_assets ORDER BY filed_on DESC, transaction_id DESC))[2] AS filing_prev_net_assets,
        (ARRAY_AGG(cash ORDER BY filed_on DESC, transaction_id DESC))[1] AS filing_cash,
        (ARRAY_AGG(cash ORDER BY filed_on DESC, transaction_id DESC))[2] AS filing_prev_cash,
        (ARRAY_AGG(employees ORDER BY filed_on DESC, transaction_id DESC))[1] AS filing_employees,
        (ARRAY_AGG(employees ORDER BY filed_on DESC, transaction_id DESC))[2] AS filing_prev_employees
    FROM (
        SELECT total_assets_less_cl, net_assets, cash, employees, filed_on, transaction_id
        FROM company_accounts a
        WHERE a.company_number = c.company_number AND a.filed_on <= s.as_of_date
        ORDER BY a.filed_on DESC, a.transaction_id DESC
        LIMIT 2
    ) last_two
) acc_chg ON TRUE
WHERE {where}
"""


FEATURES_QUERY = _features_sql("c.company_number = %s")
# PRD-17: the same row for many companies in one round trip.
BATCH_FEATURES_QUERY = _features_sql("c.company_number = ANY(%s)")
assert "ANY(%s)" in BATCH_FEATURES_QUERY and "company_snapshot s" in FEATURES_QUERY
BATCH_LIMIT = 200


def get_database_url():
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL environment variable is not set")
    return database_url


class DatabaseUnavailable(Exception):
    """The database could not be reached or a query failed."""


_pool = None
_pool_lock = threading.Lock()


def get_pool():
    """One small connection pool per worker process, created on first use (PRD-19)."""
    global _pool
    if _pool is None:
        with _pool_lock:
            if _pool is None:
                _pool = pool.ThreadedConnectionPool(1, 5, get_database_url(), connect_timeout=5)
    return _pool


@contextmanager
def db_cursor():
    """Borrow a pooled connection; any database error becomes DatabaseUnavailable (→ HTTP 503)."""
    try:
        conn = get_pool().getconn()
    except (psycopg2.Error, RuntimeError) as exc:
        log.exception("Could not get a database connection")
        raise DatabaseUnavailable() from exc
    broken = False
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            yield cur
        conn.commit()
    except psycopg2.Error as exc:
        broken = conn.closed != 0 or isinstance(exc, (psycopg2.OperationalError, psycopg2.InterfaceError))
        if not broken:
            conn.rollback()
        log.exception("Database query failed")
        raise DatabaseUnavailable() from exc
    finally:
        get_pool().putconn(conn, close=broken)


# ---- Simple per-IP rate limit for /api/* (in memory, per worker) ----
_hits = defaultdict(deque)
_hits_lock = threading.Lock()


def rate_limited(ip):
    now = time.monotonic()
    with _hits_lock:
        window = _hits[ip]
        while window and now - window[0] > 60:
            window.popleft()
        if len(window) >= RATE_LIMIT_PER_MINUTE:
            return True
        window.append(now)
        if len(_hits) > 10000:  # keep memory bounded
            _hits.clear()
        return False


@app.before_request
def limit_api():
    if request.path.startswith("/api/") and request.path != "/api/health":
        if rate_limited(request.remote_addr or "unknown"):
            return jsonify({"error": "Too many requests. Please wait a minute and try again."}), 429
    return None


@app.errorhandler(DatabaseUnavailable)
def database_unavailable(_exc):
    return jsonify({"error": "The database is unavailable right now. Please try again shortly."}), 503


@app.errorhandler(HTTPException)
def http_error(exc):
    """JSON errors for /api/*; normal pages keep Flask's default."""
    if request.path.startswith("/api/"):
        return jsonify({"error": exc.description or exc.name}), exc.code
    return exc


@app.errorhandler(Exception)
def unexpected_error(exc):
    if isinstance(exc, HTTPException):
        return http_error(exc)
    log.exception("Unhandled error on %s", request.path)
    if request.path.startswith("/api/"):
        return jsonify({"error": "Something went wrong on our side. Please try again."}), 500
    return "Internal Server Error", 500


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


REASON_GROUPS = {
    "accounts_recency": ["no_accounts_yet", "days_since_accounts", "accounts_overdue"],
    "accounts_lateness": ["avg_days_late", "max_days_late", "late_change"],
    "track_record": ["log_age", "log_accounts_filings", "log_filings_total", "filings_per_year", "filing_change", "snapshots_so_far"],
    "strike_off": ["strike_off_warnings", "warn_change", "formal_filings_before"],
    "directors": [
        "directors_active", "director_resignations_12m", "director_appointments_12m",
        "director_change", "directors_on_failed_peers",
    ],
    "secured_debt": ["has_charge", "charges_outstanding"],
    "address": ["address_changes"],
    "sector": ["licensed_restaurant", "takeaway", "pub_or_bar", "multi_sic", "sic_failure_rate"],
    "location": ["scotland_or_ni"],
    "accounts_type": ["micro_entity", "dormant", "full_or_small"],
    "finances": [
        "has_financials", "slog_net_assets", "negative_net_assets", "slog_net_current_assets",
        "current_ratio", "slog_cash", "cash_to_current_liabilities", "net_assets_change", "employees",
        "slog_total_assets_less_cl", "net_assets_filing_change", "cash_filing_change", "employee_change",
    ],
}

SECTOR_NAMES = {
    "56101": "Licensed restaurant",
    "56102": "Unlicensed restaurant or café",
    "56103": "Takeaway",
    "56210": "Event catering",
    "56290": "Other food service",
    "56301": "Licensed club",
    "56302": "Pub or bar",
}

JURISDICTIONS = {
    "england-wales": "Registered in England and Wales",
    "scotland": "Registered in Scotland",
    "northern-ireland": "Registered in Northern Ireland",
}


def plural(n, word):
    n = int(n)
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def lateness(days):
    days = float(days)
    if days > 0:
        return f"{days:.0f} days late"
    if days < 0:
        return f"{-days:.0f} days early"
    return "on time"


def reason_text(key, row):
    """One sentence per sign, using the company's own numbers."""
    if key == "accounts_recency":
        days = row["days_since_last_accounts"]
        if int(row["accounts_filings"]) == 0 or days is None:
            return "No accounts filed yet"
        if float(days) > 640:
            return f"Accounts look overdue: last filed {float(days):.0f} days before {format_incorporated(row['as_of_date'])}"
        return f"Last accounts filed {float(days):.0f} days before {format_incorporated(row['as_of_date'])}"
    if key == "accounts_lateness":
        if row["avg_days_late_accounts"] is None:
            return "No filing-lateness history yet"
        return (
            f"Accounts filed {lateness(row['avg_days_late_accounts'])} on average "
            f"(worst: {lateness(row['max_days_late_accounts'])})"
        )
    if key == "track_record":
        age = float(row["age_years"])
        age_text = "Less than 1 year old" if age < 1 else f"{age:.1f} years old"
        return (
            f"{age_text}, {plural(row['accounts_filings'], 'set')} of accounts, "
            f"{plural(row['filings_total'], 'filing')} in total"
        )
    if key == "strike_off":
        n = int(row["strike_off_warnings"])
        text = "No strike-off warnings in the Gazette" if n == 0 else f"{plural(n, 'strike-off warning')} in the Gazette"
        formal = int(row.get("formal_filings_before") or 0)
        if formal:
            text += f"; {plural(formal, 'insolvency or dissolution filing')} already on record"
        return text
    if key == "directors":
        text = (
            f"{plural(row['directors_active'], 'active director')}; "
            f"{int(row['director_resignations_12m'])} resigned and "
            f"{int(row['director_appointments_12m'])} appointed in the last 12 months"
        )
        peers = int(row.get("directors_on_failed_peers") or 0)
        if peers:
            text += f"; {plural(peers, 'director')} also served at a company with an insolvency or dissolution filing"
        return text
    if key == "secured_debt":
        created = int(row["charges_created"])
        if created == 0:
            return "No secured loans (charges) registered"
        return f"{plural(created, 'secured loan')} registered, {int(row['charges_outstanding'])} still outstanding"
    if key == "address":
        n = int(row["address_changes"])
        return "Registered office has never moved" if n == 0 else f"Registered office moved {plural(n, 'time')}"
    if key == "sector":
        name = SECTOR_NAMES.get(row["sic_1"], f"Industry code {row['sic_1']}")
        n = int(row["n_sic_codes"])
        return name if n <= 1 else f"{name} ({n} industry codes)"
    if key == "location":
        return JURISDICTIONS.get(row["jurisdiction"], f"Registered in {row['jurisdiction']}")
    if key == "accounts_type":
        kind = row["last_accounts_type"]
        if kind is None:
            return "No accounts filed yet"
        if kind == "micro-entity":
            return "Files micro-entity accounts (the smallest size band)"
        if kind == "dormant":
            return "Last accounts were dormant (not trading)"
        return f"Last accounts type: {kind.replace('-', ' ')}"
    if key == "finances":
        return finances_text(row)
    raise ValueError(key)


def _gbp(value):
    """£12,300, or −£12,300 when the figure is negative."""
    amount = float(value)
    text = f"{abs(amount):,.0f}"
    return f"−£{text}" if amount < 0 else f"£{text}"


def _whole_days(value):
    return f"{abs(float(value)):.0f}"


WHY_RAISES = {
    "accounts_recency": "Companies that stop filing accounts are often in trouble.",
    "accounts_lateness": "Companies that miss deadlines failed more often in our data.",
    "track_record": "New businesses fail more often than established ones.",
    "strike_off": "A strike-off warning is often the first public sign of trouble.",
    "directors": "Directors leaving, or links to failed companies, often come before a failure.",
    "secured_debt": "A lender holding security gets paid first if things go wrong.",
    "address": "Frequent moves can be a warning sign.",
    "sector": "This type of business failed more often in our data.",
    "location": "Companies registered here failed slightly more often in our data.",
    "accounts_type": "Very small or dormant companies have less to fall back on.",
    "finances": "Weak finances leave little cushion if sales drop.",
}

WHY_LOWERS = {
    "accounts_recency": "Up-to-date accounts suggest the business is running normally.",
    "accounts_lateness": "Companies that keep on top of deadlines tend to be well run.",
    "track_record": "Long-running businesses rarely go bust.",
    "strike_off": "No warnings is a good sign, but a common one, so it only helps a little.",
    "directors": "A stable set of directors is a good sign.",
    "secured_debt": "No lender is ahead of you in the queue if things go wrong.",
    "address": "A stable address is a small good sign.",
    "sector": "This type of business failed less often in our data.",
    "location": "Companies registered here failed slightly less often in our data.",
    "accounts_type": "Fuller accounts usually mean a bigger, more established business.",
    "finances": "Healthy finances give a cushion if sales drop.",
}


def plain_reason(key, row, effect):
    """Headline and why-line for one sign. effect is the signed points value."""
    if key == "accounts_recency":
        days = row["days_since_last_accounts"]
        if int(row["accounts_filings"]) == 0 or days is None:
            headline = "Hasn't filed any accounts yet"
        elif float(days) > 640:
            headline = f"Its accounts look overdue (last filed {_whole_days(days)} days ago)"
        else:
            headline = f"Filed its latest accounts {_whole_days(days)} days ago"
    elif key == "accounts_lateness":
        late = row["avg_days_late_accounts"]
        if late is None:
            headline = "No filing history yet"
        elif float(late) > 0:
            headline = f"Usually files its accounts late (about {_whole_days(late)} days on average)"
        elif float(late) < 0:
            headline = f"Usually files its accounts early (about {_whole_days(late)} days before the deadline)"
        else:
            headline = "Usually files its accounts on time"
    elif key == "track_record":
        age = float(row["age_years"])
        if age < 1:
            headline = "A brand-new company (under 1 year old)"
        elif age < 3:
            shown = f"{age:.1f}".rstrip("0").rstrip(".")
            headline = f"A young company ({shown} years old)"
        else:
            headline = (
                f"Trading for {int(age)} years, with {int(row['accounts_filings'])} sets of accounts filed"
            )
    elif key == "strike_off":
        warnings = int(row["strike_off_warnings"])
        if warnings == 0:
            headline = "No warnings from Companies House"
        else:
            headline = f"Companies House has warned it may be struck off ({plural(warnings, 'time')})"
        if int(row.get("formal_filings_before") or 0) > 0:
            headline += ", and insolvency or closure papers are already filed"
    elif key == "directors":
        resigned = int(row["director_resignations_12m"])
        active = int(row["directors_active"])
        if resigned >= 1 and active == 1:
            headline = "A director left this year, and only one is left"
        elif resigned >= 1:
            headline = f"{plural(resigned, 'director')} left in the last year"
        elif active == 1:
            headline = "Run by a single director"
        else:
            headline = f"{active} directors, with no changes this year"
        if int(row.get("directors_on_failed_peers") or 0) > 0:
            headline += "; a director also ran a company that failed"
    elif key == "secured_debt":
        charges = int(row["charges_created"])
        if charges == 0:
            headline = "No lender holds security over the business"
        else:
            headline = f"{plural(charges, 'secured loan')}, {int(row['charges_outstanding'])} still outstanding"
    elif key == "address":
        changes = int(row["address_changes"])
        if changes == 0:
            headline = "Same registered office since it started"
        else:
            headline = f"Registered office has moved {plural(changes, 'time')}"
    elif key == "sector":
        name = SECTOR_NAMES.get(row["sic_1"], f"Industry code {row['sic_1']}")
        headline = f"Type of business: {name}"
    elif key == "location":
        headline = JURISDICTIONS.get(row["jurisdiction"], f"Registered in {row['jurisdiction']}")
    elif key == "accounts_type":
        kind = row["last_accounts_type"]
        if kind in (None, "", "none"):
            headline = "No accounts filed yet"
        elif kind == "micro-entity":
            headline = "Files the smallest type of accounts (micro-entity)"
        elif kind == "dormant":
            headline = "Its last accounts say it wasn't trading"
        else:
            headline = "Files full or small-company accounts"
    elif key == "finances":
        built = dict(zip(model_v2.FEATURES, model_v2.build_features(row)))
        net_assets = row["net_assets"]
        if not built["has_financials"] or net_assets is None:
            headline = "No financial figures in its filed accounts"
        elif float(net_assets) < 0:
            headline = f"Owes more than it owns (net assets {_gbp(net_assets)})"
        else:
            headline = f"Owns more than it owes (net assets {_gbp(net_assets)})"
        if row["cash"] is not None:
            headline += f"; cash {_gbp(row['cash'])}"
    else:
        raise ValueError(key)

    why = WHY_RAISES[key] if effect > 0 else WHY_LOWERS[key]
    return {"headline": headline, "why": why}


def finances_text(row):
    """Figures from the latest accounts filed by the snapshot date, e.g. 'Net assets £-12,300; cash £4,100'."""
    x = dict(zip(model_v2.FEATURES, model_v2.build_features(row)))
    if not x["has_financials"]:
        return "No financial figures in filed accounts"
    parts = []
    if row["net_assets"] is not None:
        parts.append(f"Net assets £{float(row['net_assets']):,.0f}")
    if row["cash"] is not None:
        parts.append(f"cash £{float(row['cash']):,.0f}")
    if x["current_ratio"] > 0:
        parts.append(f"current ratio {x['current_ratio']:.1f}")
    if row["employees"] is not None:
        parts.append(plural(float(row["employees"]), "employee"))
    return "; ".join(parts)


def is_counterintuitive(key, effect, row):
    """PRD-13c: True when a sign moves the chance the opposite way basic credit sense expects.

    The model's numbers are unchanged; such signs are just shown separately as "may look surprising".
    """
    raising, lowering = effect > 0, effect < 0
    if key == "finances":
        x = dict(zip(model_v2.FEATURES, model_v2.build_features(row)))
        if not x["has_financials"]:
            return False
        weak = x["negative_net_assets"] == 1 or 0 < x["current_ratio"] < 1
        strong = row["net_assets"] is not None and float(row["net_assets"]) > 0 and not 0 < x["current_ratio"] < 1
        return (lowering and weak) or (raising and strong)
    if key == "strike_off":
        return lowering and int(row["strike_off_warnings"]) > 0
    if key == "accounts_recency":
        days = row["days_since_last_accounts"]
        never = int(row["accounts_filings"]) == 0 or days is None
        overdue = never or float(days) > 640
        return (lowering and overdue) or (raising and not never and float(days) <= 365)
    if key == "accounts_lateness":
        late = row["avg_days_late_accounts"]
        if late is None:
            return False
        return (raising and float(late) <= 0) or (lowering and float(late) > 30)
    return False


def reasons(row, contributions, probability):
    """Signs that moved this company's chance up or down.

    Shown rows (raising / lowering) are at least 1.0 point. Smaller signs still feed
    other_points through the same total-minus-shown formula. Signs that contradict
    basic credit sense go in "surprising" instead of the top lists (PRD-13c).
    """
    signs = []
    for key, features in REASON_GROUPS.items():
        effect = 100 * sum(contributions[name] for name in features)
        if abs(effect) >= 0.5:
            plain = plain_reason(key, row, effect)
            signs.append(
                {
                    "key": key,
                    "text": reason_text(key, row),
                    "effect_points": round(effect, 1),
                    "counterintuitive": is_counterintuitive(key, effect, row),
                    "headline": plain["headline"],
                    "why": plain["why"],
                    "strength": "a lot" if abs(effect) >= 8 else "a bit",
                }
            )
    signs.sort(key=lambda s: abs(s["effect_points"]), reverse=True)
    usual = [s for s in signs if not s["counterintuitive"] and abs(s["effect_points"]) >= 1.0]
    raising = [s for s in usual if s["effect_points"] > 0][:4]
    lowering = [s for s in usual if s["effect_points"] < 0][:3]
    # PRD-14: everything not shown (smaller signs, surprising ones, rounding) goes in "other factors",
    # so average % + shown points + other points = this company's % exactly, as the card rounds them.
    shown = sum(s["effect_points"] for s in raising + lowering)
    other = round(100 * probability) - round(100 * model_v2.AVERAGE_PROBABILITY) - shown
    return {
        "raising": raising,
        "lowering": lowering,
        "surprising": [s for s in signs if s["counterintuitive"]],
        "other_points": round(other, 1),
    }


DEFAULT_SETTINGS = {
    "monthly_order_gbp": 4500.0,
    "gross_margin_pct": 28.0,
    "walkaway_pct": 30.0,
    # PRD-18: of the good customers who'd leave over upfront payment, the share who'd also
    # leave over 30-day terms / over a 50% deposit. Defaults keep the original 1/3 and 2/3.
    "walkaway_30day_share_pct": 100 / 3,
    "walkaway_deposit_share_pct": 200 / 3,
}
SETTING_RANGES = {
    "monthly_order_gbp": (100, 1_000_000),
    "gross_margin_pct": (1, 90),
    "walkaway_pct": (0, 100),
    "walkaway_30day_share_pct": (0, 100),
    "walkaway_deposit_share_pct": (0, 100),
}
TERMS = [  # (label, months of orders owed if they fail, setting with its share of walk-away, or a fixed share)
    ("Offer 60-day terms", 2.0, 0.0),
    ("Offer 30-day terms", 1.0, "walkaway_30day_share_pct"),
    ("Take a 50% deposit, 30 days on the rest", 0.5, "walkaway_deposit_share_pct"),
    ("Ask for payment upfront", 0.0, 1.0),
]


def assumptions(settings):
    """PRD-18: every assumption behind the expected costs, in plain English."""
    walkaway = settings["walkaway_pct"]
    share_30 = settings["walkaway_30day_share_pct"]
    share_dep = settings["walkaway_deposit_share_pct"]
    order = settings["monthly_order_gbp"]
    return [
        f"This customer orders about £{order:,.0f} a month.",
        f"Your gross margin is {settings['gross_margin_pct']:g}%. Lost profit is counted over 12 months.",
        f"If the customer fails, you lose what they owe: 2 months of orders on 60-day terms, "
        f"1 month on 30-day terms, half a month with a 50% deposit, nothing if they pay upfront.",
        f"If you ask for payment upfront, {walkaway:g}% of good customers will go elsewhere.",
        f"If you ask for 30-day terms, {share_30:.0f}% of those customers will leave "
        f"({walkaway * share_30 / 100:.1f}% of good customers).",
        f"If you ask for a 50% deposit, {share_dep:.0f}% of those customers will leave "
        f"({walkaway * share_dep / 100:.1f}% of good customers).",
        "60-day terms lose no customers.",
    ]


def read_settings(body):
    """Return (settings, error message or None)."""
    raw = body.get("settings") if isinstance(body, dict) else None
    if raw is None:
        return dict(DEFAULT_SETTINGS), None
    if not isinstance(raw, dict):
        return None, "settings must be an object"
    settings = dict(DEFAULT_SETTINGS)
    for key, (low, high) in SETTING_RANGES.items():
        if key not in raw:
            continue
        value = raw[key]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
            return None, f"settings.{key} must be a number from {low} to {high}"
        settings[key] = float(value)
    return settings, None


def recommend_terms(probability, settings, strictest_allowed=0):
    """Cheapest option; options before index strictest_allowed in TERMS are not recommended (PRD-13)."""
    order = settings["monthly_order_gbp"]
    yearly_profit = 12 * order * settings["gross_margin_pct"] / 100
    walkaway = settings["walkaway_pct"] / 100
    options = []
    for label, months_owed, walk_share in TERMS:
        if isinstance(walk_share, str):
            walk_share = settings[walk_share] / 100
        cost = probability * months_owed * order + (1 - probability) * walk_share * walkaway * yearly_profit
        options.append({"option": label, "expected_cost_gbp": round(cost, 2)})
    best = options[strictest_allowed]
    for option in options[strictest_allowed + 1 :]:
        if option["expected_cost_gbp"] < best["expected_cost_gbp"] - 1:
            best = option
    return best["option"], options


STATUS_NAMES = {
    "dissolved": "dissolved",
    "liquidation": "in liquidation",
    "administration": "in administration",
    "receivership": "in receivership",
    "insolvency-proceedings": "in insolvency proceedings",
    "voluntary-arrangement": "in a voluntary arrangement",
    "converted-closed": "converted or closed",
}
FIRST_ACCOUNTS_DUE_YEARS = 21 / 12  # first accounts are legally due 21 months after incorporation
DEPOSIT_OR_STRICTER = 2  # index in TERMS of "Take a 50% deposit, 30 days on the rest"
THIRTY_DAY_OR_STRICTER = 1  # index in TERMS of "Offer 30-day terms"


def guardrail(row, confidence_info):
    """PRD-13 business rules on top of the model. Never changes the probability.

    Returns (override or None, strictest_allowed index into TERMS).
    - not_trading: Companies House status is not active (the failure already happened).
    - never_filed: no accounts ever filed and older than 21 months (accounts are overdue).
    - limited_data: any other low-confidence score; never offer 60-day terms.
    """
    status = row["status_today"]
    if status and status != "active":
        return "not_trading", len(TERMS) - 1
    if int(row["accounts_filings"]) == 0 and float(row["age_years"]) > FIRST_ACCOUNTS_DUE_YEARS:
        return "never_filed", DEPOSIT_OR_STRICTER
    if confidence_info["level"] == "low":
        return "limited_data", THIRTY_DAY_OR_STRICTER
    return None, 0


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

    with db_cursor() as cur:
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
    response = jsonify(results)
    response.headers["Cache-Control"] = f"public, max-age={SEARCH_CACHE_SECONDS}"
    return response


@app.route("/api/health")
def api_health():
    """For Railway's health check: is the model loaded and can we reach the database?"""
    db_ok = True
    try:
        with db_cursor() as cur:
            cur.execute("SELECT 1")
    except DatabaseUnavailable:
        db_ok = False
    body = {"status": "ok" if db_ok else "degraded", "db": db_ok, "model": "v2"}
    return jsonify(body), 200 if db_ok else 503


@app.route("/api/model")
def api_model():
    """How the model did on companies it never saw. Read from model_v2.json; no database."""
    model = model_v2.MODEL
    response = jsonify(
        {
            "model": model["model"],
            "target": model["target"],
            "training_companies": model["training_companies"],
            "training_rows": model["training_rows"],
            "average_probability": round(model_v2.AVERAGE_PROBABILITY, 4),
            "n_trees": len(model["trees"]),
            "track_record": model["track_record"],
        }
    )
    response.headers["Cache-Control"] = f"public, max-age={MODEL_CACHE_SECONDS}"
    return response


@app.route("/api/predict", methods=["POST"])
def api_predict():
    body = request.get_json(silent=True)
    company_number = body.get("company_number") if isinstance(body, dict) else None
    if not isinstance(company_number, str) or not company_number.strip():
        return jsonify({"error": "company_number is required"}), 400
    company_number = company_number.strip().upper()
    settings, error = read_settings(body)
    if error:
        return jsonify({"error": error}), 400

    with db_cursor() as cur:
        cur.execute(FEATURES_QUERY, (company_number,))
        row = cur.fetchone()

    if row is None:
        return jsonify({"error": f"No snapshot data for company {company_number}"}), 404

    return jsonify(score(row, settings))


def score(row, settings):
    """Model + guardrails + recommended terms for one database row (shared by predict and predict_batch)."""
    row = sic_and_count(row)
    probability, contributions = model_v2.predict(model_v2.build_features(row))
    higher_risk = probability >= model_v2.MODEL["threshold_default"]
    confidence_info = confidence(row)
    override, strictest_allowed = guardrail(row, confidence_info)
    decision, options = recommend_terms(probability, settings, strictest_allowed)
    band = model_v2.band(probability)
    display_band = band
    if override == "not_trading":
        status_name = STATUS_NAMES.get(row["status_today"], str(row["status_today"]).replace("-", " "))
        decision = f"Do not trade: company is {status_name}"
        display_band = None
    elif override in ("never_filed", "limited_data"):
        display_band = None

    return {
        "company_number": row["company_number"],
        "company_name": row["company_name"],
        "status_today": row["status_today"],
        "incorporated": format_incorporated(row["incorporated"]),
        "as_of_date": format_incorporated(row["as_of_date"]),
        "probability": round(probability, 4),
        "band": band,
        "display_band": display_band,
        "override": override,
        "prediction": "higher_risk" if higher_risk else "lower_risk",
        "decision": decision,
        "options": options,
        "settings": settings,
        "assumptions": assumptions(settings),
        "confidence": confidence_info,
        "reasons": reasons(row, contributions, probability),
        "average_probability": round(model_v2.AVERAGE_PROBABILITY, 4),
        "companies_house_url": f"https://find-and-update.company-information.service.gov.uk/company/{row['company_number']}/filing-history",
    }


@app.route("/api/predict_batch", methods=["POST"])
def api_predict_batch():
    """PRD-17: score up to BATCH_LIMIT companies in one request and one database query.

    Body: {"companies": ["04390457", {"company_number": "SC507869", "monthly_order_gbp": 900}, ...],
           "settings": {...}}  (settings as in /api/predict; a per-company monthly order overrides it)
    """
    body = request.get_json(silent=True)
    items = body.get("companies") if isinstance(body, dict) else None
    if not isinstance(items, list) or not items:
        return jsonify({"error": "companies must be a non-empty list"}), 400
    if len(items) > BATCH_LIMIT:
        return jsonify({"error": f"At most {BATCH_LIMIT} companies per request"}), 400
    settings, error = read_settings(body)
    if error:
        return jsonify({"error": error}), 400

    wanted = []  # (company_number, settings for that company), in the order given
    for i, item in enumerate(items):
        own = {}
        if isinstance(item, dict):
            number = item.get("company_number")
            if "monthly_order_gbp" in item:
                own["monthly_order_gbp"] = item["monthly_order_gbp"]
        else:
            number = item
        if not isinstance(number, str) or not number.strip():
            return jsonify({"error": f"companies[{i}] needs a company number"}), 400
        company_settings = settings
        if own:
            company_settings, error = read_settings({"settings": {**settings, **own}})
            if error:
                return jsonify({"error": f"companies[{i}]: {error}"}), 400
        wanted.append((number.strip().upper(), company_settings))

    numbers = sorted({number for number, _ in wanted})
    with db_cursor() as cur:
        cur.execute(BATCH_FEATURES_QUERY, (numbers,))
        rows = {row["company_number"]: row for row in cur.fetchall()}

    results, not_found, seen = [], [], set()
    for number, company_settings in wanted:
        if number in seen:
            continue
        seen.add(number)
        if number in rows:
            results.append(score(rows[number], company_settings))
        else:
            not_found.append(number)
    return jsonify({"results": results, "not_found": not_found, "settings": settings})

  
if __name__ == "__main__":
    app.run(debug=True)
