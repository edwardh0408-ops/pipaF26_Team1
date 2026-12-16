"""Create the company schema in Postgres and load company data.

Default: sample_raw.json plus sample_companies.csv.
A zip argument (the 10k extract) loads cache/*.json and training_panel.csv instead:

    python load_companies.py redflag-10k-data.zip

Repeating this drops the company tables and reloads them. Run load_accounts.py
afterwards for company_accounts.

Repeating values are stored in the bridge and child tables: SIC codes, previous
names, persons entitled to a charge, resolution subcategories, filing attributes,
and share-capital lines. This extract has no semicolon-joined tools or
availability columns.
"""

import csv
import io
import json
import sys
import zipfile
from decimal import Decimal
from pathlib import Path

import psycopg2
from psycopg2.extras import execute_values

ROOT = Path(__file__).resolve().parent
ENV_PATH = ROOT / ".env"
SCHEMA_PATH = ROOT / "schema.sql"
JSON_PATH = ROOT / "sample_raw.json"
CSV_PATH = ROOT / "sample_companies.csv"

TABLES = [
    "company_snapshot",
    "charge_transaction",
    "charge_person_entitled",
    "charge",
    "share_capital",
    "associated_filing_attribute",
    "associated_filing",
    "resolution_attribute",
    "resolution_subcategory",
    "filing_resolution",
    "filing_attribute",
    "filing",
    "officer_appointment",
    "person",
    "previous_company_name",
    "company_sic",
    "company",
]


def database_url():
    if not ENV_PATH.exists():
        raise SystemExit(f"Missing {ENV_PATH.name}")
    for line in ENV_PATH.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        if key.strip() == "DATABASE_URL":
            url = value.strip().strip('"').strip("'")
            if "sslmode=" not in url:
                url += "&" if "?" in url else "?"
                url += "sslmode=require"
            return url
    raise SystemExit("DATABASE_URL is not set in .env")


def sql_statements(sql):
    lines = []
    for line in sql.splitlines():
        comment = line.find("--")
        if comment != -1:
            line = line[:comment]
        lines.append(line)
    statements = []
    for chunk in "\n".join(lines).split(";"):
        text = chunk.strip()
        if text:
            statements.append(text)
    return statements


def last_segment(path):
    return path.rstrip("/").split("/")[-1]


def officer_id(officer):
    return officer["links"]["officer"]["appointments"].strip("/").split("/")[1]


def blank(value):
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def as_int(value):
    text = blank(value)
    return None if text is None else int(text)


def as_decimal(value):
    text = blank(value)
    return None if text is None else Decimal(text)


def as_bool_flag(value):
    text = blank(value)
    if text is None:
        return None
    if text in {"0", "0.0", "false", "False"}:
        return False
    if text in {"1", "1.0", "true", "True"}:
        return True
    raise ValueError(f"Expected a boolean flag, got {value!r}")


def amount(figure):
    return Decimal(str(figure).replace(",", ""))


def subcategories(value):
    if value is None:
        return []
    if isinstance(value, list):
        return [str(item) for item in value]
    return [str(value)]


def insert_rows(cur, table, columns, rows):
    print(f"loading {table} ({len(rows)} rows)", flush=True)
    if not rows:
        return
    column_sql = ", ".join(columns)
    execute_values(
        cur,
        f"INSERT INTO {table} ({column_sql}) VALUES %s",
        rows,
        page_size=1000,
    )


def company_row(record):
    profile = record["profile"]
    accounts = profile["accounts"]
    last_accounts = accounts.get("last_accounts") or {}
    next_accounts = accounts.get("next_accounts") or {}
    reference = accounts["accounting_reference_date"]
    confirmation = profile.get("confirmation_statement") or {}
    address = profile.get("registered_office_address") or {}
    return (
        profile["company_number"],
        profile["company_name"],
        profile["company_status"],
        profile.get("company_status_detail"),
        profile["type"],
        profile["jurisdiction"],
        profile["date_of_creation"],
        profile.get("date_of_cessation"),
        profile["can_file"],
        profile["has_charges"],
        profile["has_insolvency_history"],
        profile.get("has_super_secure_pscs", False),
        profile.get("registered_office_is_in_dispute", False),
        profile["undeliverable_registered_office_address"],
        address.get("address_line_1"),
        address.get("address_line_2"),
        address.get("locality"),
        address.get("region"),
        address.get("postal_code"),
        address.get("country"),
        int(reference["day"]),
        int(reference["month"]),
        last_accounts.get("made_up_to"),
        last_accounts.get("period_start_on"),
        last_accounts.get("period_end_on"),
        last_accounts.get("type"),
        next_accounts.get("due_on"),
        next_accounts.get("period_start_on"),
        next_accounts.get("period_end_on"),
        next_accounts.get("overdue"),
        confirmation.get("last_made_up_to"),
        confirmation.get("next_due"),
        confirmation.get("next_made_up_to"),
        confirmation.get("overdue"),
    )


def appointment_row(company_number, officer):
    address = officer.get("address") or {}
    dob = officer.get("date_of_birth") or {}
    verification = officer.get("identity_verification_details") or {}
    return (
        last_segment(officer["links"]["self"]),
        company_number,
        officer_id(officer),
        officer["name"],
        officer["person_number"],
        officer["officer_role"],
        officer["appointed_on"],
        officer.get("resigned_on"),
        officer["is_pre_1992_appointment"],
        officer.get("nationality"),
        officer.get("country_of_residence"),
        dob.get("month"),
        dob.get("year"),
        address.get("premises"),
        address.get("address_line_1"),
        address.get("address_line_2"),
        address.get("locality"),
        address.get("region"),
        address.get("postal_code"),
        address.get("country"),
        verification.get("appointment_verification_statement_due_on"),
    )


def scalar_attributes(values, owner):
    rows = []
    for name, value in values.items():
        if isinstance(value, (dict, list)):
            raise ValueError(f"{owner} attribute {name} is not a single value: {value!r}")
        rows.append((name, str(value)))
    return rows


def build_rows(companies, snapshots):
    company_rows = []
    sic_rows = []
    previous_name_rows = []
    people = {}
    appointment_rows = []
    filing_rows = []
    filing_attribute_rows = []
    resolution_rows = []
    resolution_attribute_rows = []
    subcategory_rows = []
    associated_rows = []
    associated_attribute_rows = []
    capital_rows = []
    charge_rows = []
    entitled_rows = []
    charge_tx_rows = []
    snapshot_rows = []

    resolution_id = 0
    associated_id = 0
    charge_tx_id = 0
    capital_id = 0
    seen_entitled = set()

    for record in companies:
        profile = record["profile"]
        company_number = profile["company_number"]
        company_rows.append(company_row(record))

        for position, code in enumerate(profile.get("sic_codes") or [], start=1):
            sic_rows.append((company_number, position, code))

        for previous in profile.get("previous_company_names") or []:
            previous_name_rows.append(
                (
                    company_number,
                    previous["effective_from"],
                    previous["name"],
                    previous["ceased_on"],
                )
            )

        for officer in record.get("officers") or []:
            # The model skips an officer with no appointment date. The column is NOT NULL.
            if not officer.get("appointed_on"):
                continue
            person_key = officer_id(officer)
            name = officer["name"]
            # One officer id can be spelled differently across companies. Keep the
            # first name on person; each appointment stores the name it was filed with.
            people.setdefault(person_key, name)
            appointment_rows.append(appointment_row(company_number, officer))

        for filing in record.get("filing_history") or []:
            transaction_id = filing["transaction_id"]
            filing_rows.append(
                (
                    transaction_id,
                    company_number,
                    filing.get("barcode"),
                    filing["type"],
                    filing.get("category") or filing.get("type") or "unknown",
                    filing.get("subcategory"),
                    filing.get("description") or filing.get("type") or "unknown",
                    filing["date"],
                    filing.get("action_date"),
                    filing.get("pages") or 0,
                    bool(filing.get("paper_filed", False)),
                )
            )
            description_values = dict(filing.get("description_values") or {})
            capital_lines = description_values.pop("capital", None)
            if isinstance(capital_lines, list):
                for line_number, line in enumerate(capital_lines, start=1):
                    capital_id += 1
                    capital_rows.append(
                        (
                            capital_id,
                            None,
                            transaction_id,
                            line_number,
                            line["currency"],
                            amount(line["figure"]),
                        )
                    )
            elif capital_lines is not None:
                raise ValueError(f"Unexpected capital on {transaction_id}: {capital_lines!r}")
            for name, value in scalar_attributes(description_values, transaction_id):
                filing_attribute_rows.append((transaction_id, name, value))

            for resolution in filing.get("resolutions") or []:
                resolution_id += 1
                details = resolution.get("description_values") or {}
                extra = set(details) - {"case_start_date", "resolution_date"}
                resolution_rows.append(
                    (
                        resolution_id,
                        transaction_id,
                        resolution["category"],
                        resolution["type"],
                        resolution["description"],
                        resolution.get("original_description"),
                        details.get("case_start_date"),
                        details.get("resolution_date"),
                    )
                )
                for subcategory in subcategories(resolution.get("subcategory")):
                    subcategory_rows.append((resolution_id, subcategory))
                for name in sorted(extra):
                    value = details[name]
                    if isinstance(value, (dict, list)):
                        raise ValueError(f"Unexpected resolution value {name} on {transaction_id}: {value!r}")
                    resolution_attribute_rows.append((resolution_id, name, str(value)))

            for associated in filing.get("associated_filings") or []:
                associated_id += 1
                associated_rows.append(
                    (
                        associated_id,
                        transaction_id,
                        associated["type"],
                        associated.get("category") or associated.get("type") or "unknown",
                        associated["description"],
                        associated["date"],
                        associated.get("action_date"),
                    )
                )
                for name, value in (associated.get("description_values") or {}).items():
                    if name == "capital":
                        for line_number, line in enumerate(value, start=1):
                            capital_id += 1
                            capital_rows.append(
                                (
                                    capital_id,
                                    associated_id,
                                    None,
                                    line_number,
                                    line["currency"],
                                    amount(line["figure"]),
                                )
                            )
                        continue
                    if isinstance(value, (dict, list)):
                        raise ValueError(
                            f"Unexpected associated value {name} on {transaction_id}: {value!r}"
                        )
                    associated_attribute_rows.append((associated_id, name, str(value)))

        for charge in record.get("charges") or []:
            particulars = charge["particulars"]
            classification = charge["classification"]
            # Older charges often have no charge_code. The column is unique and required.
            charge_code = charge.get("charge_code") or f"{company_number}-{charge['charge_number']}"
            charge_rows.append(
                (
                    company_number,
                    charge["charge_number"],
                    charge_code,
                    charge["status"],
                    classification["type"],
                    classification["description"],
                    charge["created_on"],
                    charge["delivered_on"],
                    particulars.get("contains_fixed_charge"),
                    particulars.get("contains_floating_charge"),
                    particulars.get("contains_negative_pledge"),
                    particulars.get("floating_charge_covers_all"),
                    particulars.get("description"),
                )
            )
            for person in charge.get("persons_entitled") or []:
                entitled_key = (company_number, charge["charge_number"], person["name"])
                if entitled_key in seen_entitled:
                    continue
                seen_entitled.add(entitled_key)
                entitled_rows.append(entitled_key)
            for transaction in charge.get("transactions") or []:
                charge_tx_id += 1
                filing_link = (transaction.get("links") or {}).get("filing")
                charge_tx_rows.append(
                    (
                        charge_tx_id,
                        company_number,
                        charge["charge_number"],
                        transaction["delivered_on"],
                        transaction.get("filing_type") or "unknown",
                        last_segment(filing_link) if filing_link else None,
                    )
                )

    known_filings = {row[0] for row in filing_rows}
    charge_tx_rows = [
        row if row[5] is None or row[5] in known_filings else (*row[:5], None)
        for row in charge_tx_rows
    ]

    for row in snapshots:
        company_number = row["company_number"]
        snapshot_rows.append(
            (
                company_number,
                row["as_of_date"],
                as_decimal(row["age_years"]),
                as_int(row["accounts_filings"]),
                as_decimal(row["avg_days_late_accounts"]),
                as_decimal(row["max_days_late_accounts"]),
                as_decimal(row["days_since_last_accounts"]),
                as_int(row["directors_active"]),
                as_int(row["director_resignations_12m"]),
                as_int(row["director_appointments_12m"]),
                as_int(row["address_changes"]),
                as_int(row["strike_off_warnings"]),
                as_int(row["charges_created"]),
                as_int(row["charges_outstanding"]),
                as_int(row["filings_total"]),
                row.get("outcome"),
                row.get("outcome_date"),
                as_bool_flag(row["failed_within_12m"]),
                row.get("final_outcome") or None,
            )
        )

    return {
        "company": company_rows,
        "company_sic": sic_rows,
        "previous_company_name": previous_name_rows,
        "person": [(key, name) for key, name in people.items()],
        "officer_appointment": appointment_rows,
        "filing": filing_rows,
        "filing_attribute": filing_attribute_rows,
        "filing_resolution": resolution_rows,
        "resolution_attribute": resolution_attribute_rows,
        "resolution_subcategory": subcategory_rows,
        "associated_filing": associated_rows,
        "associated_filing_attribute": associated_attribute_rows,
        "share_capital": capital_rows,
        "charge": charge_rows,
        "charge_person_entitled": entitled_rows,
        "charge_transaction": charge_tx_rows,
        "company_snapshot": snapshot_rows,
    }


def snapshot_from_panel(row):
    """training_panel.csv uses final_outcome and has no outcome_date."""
    return {
        "company_number": row["company_number"],
        "as_of_date": row["as_of_date"],
        "age_years": row["age_years"],
        "accounts_filings": row["accounts_filings"],
        "avg_days_late_accounts": row["avg_days_late_accounts"],
        "max_days_late_accounts": row["max_days_late_accounts"],
        "days_since_last_accounts": row["days_since_last_accounts"],
        "directors_active": row["directors_active"],
        "director_resignations_12m": row["director_resignations_12m"],
        "director_appointments_12m": row["director_appointments_12m"],
        "address_changes": row["address_changes"],
        "strike_off_warnings": row["strike_off_warnings"],
        "charges_created": row["charges_created"],
        "charges_outstanding": row["charges_outstanding"],
        "filings_total": row["filings_total"],
        "outcome": row.get("outcome"),
        "outcome_date": row.get("outcome_date"),
        "failed_within_12m": row["failed_within_12m"],
        "final_outcome": row.get("final_outcome") or None,
    }


def read_inputs(path=None):
    """Return (company records, snapshot rows) from the sample files or a zip."""
    if path is not None and Path(path).suffix == ".zip":
        with zipfile.ZipFile(path) as archive:
            companies = [
                json.loads(archive.read(name))
                for name in archive.namelist()
                if name.startswith("cache/") and name.endswith(".json")
            ]
            panel = csv.DictReader(io.StringIO(archive.read("training_panel.csv").decode()))
            snapshots = [snapshot_from_panel(row) for row in panel]
        return companies, snapshots

    companies = json.loads(JSON_PATH.read_text())
    with CSV_PATH.open(newline="") as handle:
        snapshots = [snapshot_from_panel(row) for row in csv.DictReader(handle)]
    return companies, snapshots


def main():
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    companies, snapshots = read_inputs(source)
    print(f"read {len(companies)} companies and {len(snapshots)} snapshots", flush=True)
    rows = build_rows(companies, snapshots)

    connection = psycopg2.connect(database_url())
    try:
        with connection:
            with connection.cursor() as cur:
                cur.execute("SET statement_timeout = 0")
                for table in TABLES:
                    cur.execute(f"DROP TABLE IF EXISTS {table} CASCADE")
                for statement in sql_statements(SCHEMA_PATH.read_text()):
                    cur.execute(statement)

                insert_rows(
                    cur,
                    "company",
                    [
                        "company_number",
                        "company_name",
                        "company_status",
                        "company_status_detail",
                        "company_type",
                        "jurisdiction",
                        "date_of_creation",
                        "date_of_cessation",
                        "can_file",
                        "has_charges",
                        "has_insolvency_history",
                        "has_super_secure_pscs",
                        "registered_office_is_in_dispute",
                        "undeliverable_registered_office_address",
                        "address_line_1",
                        "address_line_2",
                        "locality",
                        "region",
                        "postal_code",
                        "country",
                        "accounting_ref_day",
                        "accounting_ref_month",
                        "last_accounts_made_up_to",
                        "last_accounts_period_start",
                        "last_accounts_period_end",
                        "last_accounts_type",
                        "next_accounts_due_on",
                        "next_accounts_period_start",
                        "next_accounts_period_end",
                        "next_accounts_overdue",
                        "confirmation_last_made_up_to",
                        "confirmation_next_due",
                        "confirmation_next_made_up_to",
                        "confirmation_overdue",
                    ],
                    rows["company"],
                )
                insert_rows(cur, "company_sic", ["company_number", "position", "sic_code"], rows["company_sic"])
                insert_rows(
                    cur,
                    "previous_company_name",
                    ["company_number", "effective_from", "name", "ceased_on"],
                    rows["previous_company_name"],
                )
                insert_rows(cur, "person", ["officer_id", "name"], rows["person"])
                insert_rows(
                    cur,
                    "officer_appointment",
                    [
                        "appointment_id",
                        "company_number",
                        "officer_id",
                        "officer_name",
                        "person_number",
                        "officer_role",
                        "appointed_on",
                        "resigned_on",
                        "is_pre_1992_appointment",
                        "nationality",
                        "country_of_residence",
                        "dob_month",
                        "dob_year",
                        "premises",
                        "address_line_1",
                        "address_line_2",
                        "locality",
                        "region",
                        "postal_code",
                        "country",
                        "appointment_verification_due_on",
                    ],
                    rows["officer_appointment"],
                )
                insert_rows(
                    cur,
                    "filing",
                    [
                        "transaction_id",
                        "company_number",
                        "barcode",
                        "filing_type",
                        "category",
                        "subcategory",
                        "description",
                        "filed_on",
                        "action_date",
                        "pages",
                        "paper_filed",
                    ],
                    rows["filing"],
                )
                insert_rows(
                    cur,
                    "filing_attribute",
                    ["transaction_id", "attribute_name", "attribute_value"],
                    rows["filing_attribute"],
                )
                insert_rows(
                    cur,
                    "filing_resolution",
                    [
                        "resolution_id",
                        "transaction_id",
                        "category",
                        "resolution_type",
                        "description",
                        "original_description",
                        "case_start_date",
                        "resolution_date",
                    ],
                    rows["filing_resolution"],
                )
                insert_rows(
                    cur,
                    "resolution_subcategory",
                    ["resolution_id", "subcategory"],
                    rows["resolution_subcategory"],
                )
                insert_rows(
                    cur,
                    "resolution_attribute",
                    ["resolution_id", "attribute_name", "attribute_value"],
                    rows["resolution_attribute"],
                )
                insert_rows(
                    cur,
                    "associated_filing",
                    [
                        "associated_filing_id",
                        "transaction_id",
                        "filing_type",
                        "category",
                        "description",
                        "filed_on",
                        "action_date",
                    ],
                    rows["associated_filing"],
                )
                insert_rows(
                    cur,
                    "associated_filing_attribute",
                    ["associated_filing_id", "attribute_name", "attribute_value"],
                    rows["associated_filing_attribute"],
                )
                insert_rows(
                    cur,
                    "share_capital",
                    ["share_capital_id", "associated_filing_id", "transaction_id", "line_number", "currency", "amount"],
                    rows["share_capital"],
                )
                insert_rows(
                    cur,
                    "charge",
                    [
                        "company_number",
                        "charge_number",
                        "charge_code",
                        "status",
                        "classification_type",
                        "classification_description",
                        "created_on",
                        "delivered_on",
                        "contains_fixed_charge",
                        "contains_floating_charge",
                        "contains_negative_pledge",
                        "floating_charge_covers_all",
                        "particulars_description",
                    ],
                    rows["charge"],
                )
                insert_rows(
                    cur,
                    "charge_person_entitled",
                    ["company_number", "charge_number", "name"],
                    rows["charge_person_entitled"],
                )
                insert_rows(
                    cur,
                    "charge_transaction",
                    [
                        "charge_transaction_id",
                        "company_number",
                        "charge_number",
                        "delivered_on",
                        "filing_type",
                        "filing_transaction_id",
                    ],
                    rows["charge_transaction"],
                )
                insert_rows(
                    cur,
                    "company_snapshot",
                    [
                        "company_number",
                        "as_of_date",
                        "age_years",
                        "accounts_filings",
                        "avg_days_late_accounts",
                        "max_days_late_accounts",
                        "days_since_last_accounts",
                        "directors_active",
                        "director_resignations_12m",
                        "director_appointments_12m",
                        "address_changes",
                        "strike_off_warnings",
                        "charges_created",
                        "charges_outstanding",
                        "filings_total",
                        "outcome",
                        "outcome_date",
                        "failed_within_12m",
                        "final_outcome",
                    ],
                    rows["company_snapshot"],
                )

                print("table\trows")
                for table in reversed(TABLES):
                    cur.execute(f"SELECT COUNT(*) FROM {table}")
                    print(f"{table}\t{cur.fetchone()[0]}")
    finally:
        connection.close()


if __name__ == "__main__":
    main()
