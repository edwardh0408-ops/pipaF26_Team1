"""PRD-20: tests for the API and the business rules around the model.

No real database: db_cursor is replaced with a fake that serves rows from FAKE_DB.
Run from the repo root:  pip install -r requirements-dev.txt && pytest
"""

import math
import os
import random
from contextlib import contextmanager
from datetime import date
from decimal import Decimal

import pytest

os.environ.setdefault("DATABASE_URL", "postgresql://test@localhost:1/none")

import app as redflag  # noqa: E402
import model_v2  # noqa: E402


def make_row(**changes):
    """A typical established, active company row as FEATURES_QUERY returns it."""
    row = {
        "company_number": "12345678",
        "company_name": "TEST KITCHEN LTD",
        "jurisdiction": "england-wales",
        "last_accounts_type": "micro-entity",
        "status_today": "active",
        "incorporated": date(2018, 11, 6),
        "as_of_date": date(2025, 10, 14),
        "age_years": Decimal("6.94"),
        "accounts_filings": 5,
        "avg_days_late_accounts": Decimal("7.8"),
        "max_days_late_accounts": Decimal("95.0"),
        "days_since_last_accounts": Decimal("411.0"),
        "directors_active": 1,
        "director_resignations_12m": 0,
        "director_appointments_12m": 0,
        "address_changes": 0,
        "strike_off_warnings": 0,
        "charges_created": 0,
        "charges_outstanding": 0,
        "filings_total": 14,
        "n_sic_codes": 1,
        "sic_1": "56101",
        "sic_2": None,
        "sic_3": None,
        "sic_4": None,
        "net_assets": None,
        "current_assets": None,
        "net_current_assets": None,
        "cash": None,
        "employees": None,
        "prior_net_assets": None,
    }
    row.update(changes)
    return row


FAKE_DB = {
    "12345678": make_row(),
    "SC000001": make_row(company_number="SC000001", company_name="GONE LTD", status_today="dissolved"),
    "NF000002": make_row(
        company_number="NF000002", company_name="NEVER FILED LTD", accounts_filings=0,
        last_accounts_type=None, avg_days_late_accounts=None, max_days_late_accounts=None,
        days_since_last_accounts=None, age_years=Decimal("3.0"),
    ),
    "YN000003": make_row(
        company_number="YN000003", company_name="BRAND NEW LTD", age_years=Decimal("0.8"),
        accounts_filings=0, last_accounts_type=None, avg_days_late_accounts=None,
        max_days_late_accounts=None, days_since_last_accounts=None, filings_total=3,
    ),
}


class FakeCursor:
    def __init__(self):
        self.result = []

    def execute(self, query, params=None):
        if "ANY(%s)" in query:
            self.result = [FAKE_DB[n] for n in sorted(params[0]) if n in FAKE_DB]
        elif "ILIKE" in query:
            needle = params[0].strip("%").lower()
            self.result = [
                {"company_number": r["company_number"], "company_name": r["company_name"],
                 "status_today": r["status_today"], "incorporated": r["incorporated"]}
                for r in FAKE_DB.values()
                if needle in r["company_name"].lower() or r["company_number"].lower().startswith(needle)
            ]
        elif "company_snapshot s" in query:
            self.result = [FAKE_DB[params[0]]] if params[0] in FAKE_DB else []
        else:
            self.result = [{"?column?": 1}]

    def fetchone(self):
        return self.result[0] if self.result else None

    def fetchall(self):
        return self.result


@pytest.fixture
def client(monkeypatch):
    @contextmanager
    def fake_cursor():
        yield FakeCursor()

    monkeypatch.setattr(redflag, "db_cursor", fake_cursor)
    redflag._hits.clear()  # fresh rate-limit window for every test
    redflag.app.config["TESTING"] = True
    return redflag.app.test_client()


@pytest.fixture
def no_database(monkeypatch):
    @contextmanager
    def broken_cursor():
        raise redflag.DatabaseUnavailable("down")
        yield  # pragma: no cover

    monkeypatch.setattr(redflag, "db_cursor", broken_cursor)
    return redflag.app.test_client()


DEFAULTS = dict(redflag.DEFAULT_SETTINGS)


# ---------- the model itself is untouched ----------

def test_model_reproduces_its_check_rows():
    for check in model_v2.MODEL["check_rows"]:
        probability, contributions = model_v2.predict(check["features"])
        assert probability == pytest.approx(check["probability"], abs=1e-6)
        total = sum(contributions.values())
        assert total == pytest.approx(probability - model_v2.AVERAGE_PROBABILITY, abs=1e-6)


ACCOUNT_FEATURE_NAMES = [
    "has_financials", "slog_net_assets", "negative_net_assets", "slog_net_current_assets",
    "current_ratio", "slog_cash", "cash_to_current_liabilities", "net_assets_change", "employees",
    "slog_total_assets_less_cl", "net_assets_filing_change", "cash_filing_change", "employee_change",
]


def test_feature_list_is_45_and_accounts_default_to_zero():
    values = model_v2.build_features(redflag.sic_and_count(make_row()))
    assert len(values) == 45
    assert len(model_v2.FEATURES) == 45
    by_name = dict(zip(model_v2.FEATURES, values))
    assert all(by_name[name] == 0.0 for name in ACCOUNT_FEATURE_NAMES)
    assert by_name["sic_failure_rate"] == model_v2.sic_failure_rate("56101")
    assert by_name["late_change"] == 0.0
    assert by_name["snapshots_so_far"] == 0.0


def test_history_and_filing_changes():
    row = redflag.sic_and_count(make_row(
        has_previous_snapshot=True,
        avg_days_late_accounts=Decimal("110"),
        prev_avg_days_late_accounts=Decimal("10"),
        strike_off_warnings=3,
        prev_strike_off_warnings=1,
        directors_active=0,
        prev_directors_active=2,
        filings_total=14,
        prev_filings_total=10,
        snapshots_so_far=3,
        formal_filings_before=7,
        directors_on_failed_peers=2,
        filing_total_assets_less_cl=Decimal("100"),
        filing_net_assets=Decimal("100"),
        filing_prev_net_assets=Decimal("50"),
        filing_cash=None,
        filing_prev_cash=Decimal("10"),
        filing_employees=Decimal("8"),
        filing_prev_employees=Decimal("3"),
    ))
    by_name = dict(zip(model_v2.FEATURES, model_v2.build_features(row)))
    assert by_name["late_change"] == pytest.approx(1.0)
    assert by_name["warn_change"] == 2
    assert by_name["director_change"] == -2
    assert by_name["filing_change"] == 4
    assert by_name["snapshots_so_far"] == 3
    assert by_name["formal_filings_before"] == 5  # capped
    assert by_name["directors_on_failed_peers"] == 2
    assert by_name["slog_total_assets_less_cl"] == pytest.approx(model_v2._slog(100))
    assert by_name["net_assets_filing_change"] == pytest.approx(model_v2._slog(100) - model_v2._slog(50))
    assert by_name["cash_filing_change"] == 0.0
    assert by_name["employee_change"] == 5


def test_missing_lateness_change_is_zero():
    row = redflag.sic_and_count(make_row(
        has_previous_snapshot=True,
        avg_days_late_accounts=Decimal("5"),
        prev_avg_days_late_accounts=None,
    ))
    by_name = dict(zip(model_v2.FEATURES, model_v2.build_features(row)))
    assert by_name["late_change"] == 0.0


def test_bands_follow_cutoffs():
    cutoffs = model_v2.MODEL["band_cutoffs"]
    assert model_v2.band(0.0) == "A"
    assert model_v2.band(cutoffs[0]) == "B"
    assert model_v2.band(cutoffs[3] - 1e-9) == "D"
    assert model_v2.band(0.99) == "E"


# ---------- recommend_terms ----------

def option_names(options):
    return [o["option"] for o in options]


def test_low_risk_gets_60_day_terms():
    decision, options = redflag.recommend_terms(0.05, DEFAULTS)
    assert decision == "Offer 60-day terms"
    assert option_names(options) == [t[0] for t in redflag.TERMS]


def test_high_risk_gets_upfront():
    decision, _ = redflag.recommend_terms(0.8, DEFAULTS)
    assert decision == "Ask for payment upfront"


def test_upfront_beats_60_day_near_one_third_with_defaults():
    """The evaluated 1/3 rule: with the defaults upfront is cheaper than 60-day terms once p > ~1/3."""
    def gap(p):
        options = redflag.recommend_terms(p, DEFAULTS)[1]
        return options[3]["expected_cost_gbp"] - options[0]["expected_cost_gbp"]

    assert gap(0.32) > 0
    assert gap(0.35) < 0


def test_expected_cost_formula():
    p, s = 0.2, DEFAULTS
    v, g, w = s["monthly_order_gbp"], 12 * s["monthly_order_gbp"] * s["gross_margin_pct"] / 100, s["walkaway_pct"] / 100
    _, options = redflag.recommend_terms(p, s)
    costs = [o["expected_cost_gbp"] for o in options]
    assert costs[0] == pytest.approx(p * 2 * v, abs=0.01)
    assert costs[1] == pytest.approx(p * v + (1 - p) * w / 3 * g, abs=0.01)
    assert costs[2] == pytest.approx(p * 0.5 * v + (1 - p) * 2 * w / 3 * g, abs=0.01)
    assert costs[3] == pytest.approx((1 - p) * w * g, abs=0.01)


def test_tie_within_one_pound_keeps_the_more_lenient_option():
    # walk-away 0%: upfront costs 0 for everyone, but 60-day costs p * 2V. With p tiny the gap is < £1.
    settings = {**DEFAULTS, "walkaway_pct": 0.0}
    decision, options = redflag.recommend_terms(0.0001, settings)
    assert options[0]["expected_cost_gbp"] - options[3]["expected_cost_gbp"] < 1
    assert decision == "Offer 60-day terms"


def test_strictest_allowed_skips_lenient_options():
    decision, _ = redflag.recommend_terms(0.01, DEFAULTS, strictest_allowed=1)
    assert decision == "Offer 30-day terms"
    decision, _ = redflag.recommend_terms(0.01, DEFAULTS, strictest_allowed=3)
    assert decision == "Ask for payment upfront"


def test_editable_walkaway_shares_change_costs():
    """PRD-18: the 30-day and deposit walk-away shares are settings now."""
    _, default_options = redflag.recommend_terms(0.2, DEFAULTS)
    settings = {**DEFAULTS, "walkaway_30day_share_pct": 0.0, "walkaway_deposit_share_pct": 100.0}
    _, options = redflag.recommend_terms(0.2, settings)
    p, v = 0.2, DEFAULTS["monthly_order_gbp"]
    assert options[1]["expected_cost_gbp"] == pytest.approx(p * v, abs=0.01)
    assert options[2]["expected_cost_gbp"] > default_options[2]["expected_cost_gbp"]


# ---------- read_settings ----------

def test_settings_default_when_missing():
    settings, error = redflag.read_settings({"company_number": "1"})
    assert error is None and settings == DEFAULTS


def test_settings_partial_override():
    settings, error = redflag.read_settings({"settings": {"gross_margin_pct": 40}})
    assert error is None
    assert settings["gross_margin_pct"] == 40.0
    assert settings["monthly_order_gbp"] == DEFAULTS["monthly_order_gbp"]


@pytest.mark.parametrize(
    "bad",
    [
        {"gross_margin_pct": 0},
        {"gross_margin_pct": 91},
        {"monthly_order_gbp": "4500"},
        {"walkaway_pct": True},
        {"walkaway_pct": -1},
        {"walkaway_30day_share_pct": 101},
        {"walkaway_deposit_share_pct": None},
    ],
)
def test_settings_rejects_bad_values(bad):
    settings, error = redflag.read_settings({"settings": bad})
    assert settings is None and error.startswith("settings.")


def test_settings_must_be_an_object():
    assert redflag.read_settings({"settings": [1, 2]}) == (None, "settings must be an object")


# ---------- confidence + PRD-13 guardrails ----------

def test_confidence_normal_for_established_company():
    assert redflag.confidence(make_row()) == {"level": "normal", "reasons": []}


def test_confidence_low_lists_every_reason():
    info = redflag.confidence(make_row(accounts_filings=0, age_years=Decimal("1.0"), filings_total=2))
    assert info["level"] == "low"
    assert len(info["reasons"]) == 3


def guard(row):
    return redflag.guardrail(row, redflag.confidence(row))


def test_guardrail_none_for_normal_company():
    assert guard(make_row()) == (None, 0)


@pytest.mark.parametrize("status", ["dissolved", "liquidation", "administration"])
def test_guardrail_not_trading(status):
    override, strictest = guard(make_row(status_today=status))
    assert override == "not_trading" and strictest == len(redflag.TERMS) - 1


def test_guardrail_never_filed_after_21_months():
    row = make_row(accounts_filings=0, age_years=Decimal("2.0"))
    assert guard(row)[0] == "never_filed"
    assert redflag.TERMS[guard(row)[1]][0] == "Take a 50% deposit, 30 days on the rest"


def test_guardrail_young_company_is_limited_data():
    row = make_row(accounts_filings=0, age_years=Decimal("1.0"))
    assert guard(row)[0] == "limited_data"
    assert redflag.TERMS[guard(row)[1]][0] == "Offer 30-day terms"


# ---------- PRD-14: why-this-score adds up ----------

def test_reasons_add_up_exactly():
    rng = random.Random(7)
    for _ in range(25):
        row = make_row(
            age_years=Decimal(str(round(rng.uniform(1.6, 20), 2))),
            accounts_filings=rng.randint(1, 15),
            avg_days_late_accounts=Decimal(str(rng.randint(-30, 120))),
            max_days_late_accounts=Decimal(str(rng.randint(0, 300))),
            days_since_last_accounts=Decimal(str(rng.randint(30, 900))),
            strike_off_warnings=rng.randint(0, 2),
            director_resignations_12m=rng.randint(0, 3),
            charges_outstanding=rng.randint(0, 2),
            filings_total=rng.randint(5, 80),
            sic_1=rng.choice(["56101", "56102", "56103", "56302"]),
        )
        row = redflag.sic_and_count(row)
        probability, contributions = model_v2.predict(model_v2.build_features(row))
        r = redflag.reasons(row, contributions, probability)
        shown = sum(s["effect_points"] for s in r["raising"] + r["lowering"])
        total = round(100 * model_v2.AVERAGE_PROBABILITY) + shown + r["other_points"]
        assert total == pytest.approx(round(100 * probability), abs=0.05)
        assert all(s["effect_points"] > 0 for s in r["raising"])
        assert all(s["effect_points"] < 0 for s in r["lowering"])


# ---------- /api/predict ----------

def test_predict_ok(client):
    res = client.post("/api/predict", json={"company_number": " 12345678 "})
    assert res.status_code == 200
    body = res.get_json()
    assert body["company_number"] == "12345678"
    assert 0 < body["probability"] < 1
    assert body["band"] in "ABCDE" and body["display_band"] == body["band"]
    assert body["override"] is None
    assert body["decision"] in [t[0] for t in redflag.TERMS]
    assert len(body["options"]) == 4
    assert body["assumptions"] and "12 months" in " ".join(body["assumptions"])


def test_predict_dissolved_says_do_not_trade(client):
    body = client.post("/api/predict", json={"company_number": "SC000001"}).get_json()
    assert body["override"] == "not_trading"
    assert body["decision"] == "Do not trade: company is dissolved"
    assert body["display_band"] is None
    assert body["band"] in "ABCDE"  # the model's answer is still there, unchanged


def test_predict_never_filed_capped_at_deposit(client):
    body = client.post("/api/predict", json={"company_number": "NF000002"}).get_json()
    assert body["override"] == "never_filed"
    assert body["decision"] in ("Take a 50% deposit, 30 days on the rest", "Ask for payment upfront")


@pytest.mark.parametrize("payload", [None, {}, {"company_number": ""}, {"company_number": 123}, [1]])
def test_predict_400_without_company_number(client, payload):
    res = client.post("/api/predict", json=payload) if payload is not None else client.post("/api/predict")
    assert res.status_code == 400
    assert res.get_json() == {"error": "company_number is required"}


def test_predict_400_bad_settings(client):
    res = client.post("/api/predict", json={"company_number": "12345678", "settings": {"gross_margin_pct": 200}})
    assert res.status_code == 400
    assert "gross_margin_pct" in res.get_json()["error"]


def test_predict_404_unknown_company(client):
    res = client.post("/api/predict", json={"company_number": "99999999"})
    assert res.status_code == 404
    assert "99999999" in res.get_json()["error"]


# ---------- /api/predict_batch (PRD-17) ----------

def test_batch_matches_single_predictions(client):
    numbers = ["12345678", "SC000001", "NF000002", "YN000003"]
    batch = client.post("/api/predict_batch", json={"companies": numbers + ["nope", "12345678"]}).get_json()
    assert [r["company_number"] for r in batch["results"]] == numbers
    assert batch["not_found"] == ["NOPE"]
    for result in batch["results"]:
        single = client.post("/api/predict", json={"company_number": result["company_number"]}).get_json()
        assert result == single


def test_batch_per_company_order_size(client):
    body = client.post(
        "/api/predict_batch",
        json={"companies": [{"company_number": "12345678", "monthly_order_gbp": 900}], "settings": {"gross_margin_pct": 30}},
    ).get_json()
    settings = body["results"][0]["settings"]
    assert settings["monthly_order_gbp"] == 900 and settings["gross_margin_pct"] == 30


@pytest.mark.parametrize(
    "payload",
    [{}, {"companies": []}, {"companies": "12345678"}, {"companies": ["1"] * 201}, {"companies": [None]},
     {"companies": [{"company_number": "1", "monthly_order_gbp": 5}]}],
)
def test_batch_400(client, payload):
    res = client.post("/api/predict_batch", json=payload)
    assert res.status_code == 400
    assert "error" in res.get_json()


# ---------- search, health, errors (PRD-15/19) ----------

def test_search(client):
    res = client.get("/api/search?q=kitchen")
    assert res.status_code == 200
    assert res.get_json()[0]["company_number"] == "12345678"
    assert "max-age" in res.headers["Cache-Control"]


def test_search_too_short(client):
    assert client.get("/api/search?q=a").status_code == 400


def test_model_explains_where_scores_come_from(client):
    body = client.get("/api/model").get_json()
    assert 0 < body["average_probability"] < 1
    assert body["training_rows"] > body["training_companies"] > 0
    assert body["n_trees"] > 0
    assert body["training_companies"] == model_v2.MODEL["training_companies"]
    assert "track_record" in body


def test_health_ok(client):
    assert client.get("/api/health").get_json() == {"status": "ok", "db": True, "model": "v2"}


def test_database_down_gives_json_503(no_database):
    assert no_database.post("/api/predict", json={"company_number": "12345678"}).status_code == 503
    assert no_database.get("/api/search?q=kitchen").status_code == 503
    res = no_database.get("/api/health")
    assert res.status_code == 503 and res.get_json()["status"] == "degraded"
    model = no_database.get("/api/model")
    assert model.status_code == 200
    assert model.get_json()["training_companies"] == model_v2.MODEL["training_companies"]


def test_unknown_api_route_is_json_404(client):
    res = client.get("/api/nope")
    assert res.status_code == 404
    assert "error" in res.get_json()


def test_no_nan_in_reasons(client):
    body = client.post("/api/predict", json={"company_number": "YN000003"}).get_json()
    for sign in body["reasons"]["raising"] + body["reasons"]["lowering"]:
        assert not math.isnan(sign["effect_points"])
