"""Load the model repo's outputs/accounts_values.csv into company_accounts (PRD-10).

Usage: python load_accounts.py /path/to/PIPAIF26_Team1_Model_v1/outputs/accounts_values.csv

Creates the table if it is missing (schema_accounts.sql), then upserts every row
(INSERT ... ON CONFLICT (transaction_id) DO UPDATE). Rows for companies that are not
in the company table are skipped. Never drops, truncates or deletes anything.
"""
import csv
import sys
from pathlib import Path

import psycopg2
from dotenv import load_dotenv
from psycopg2.extras import execute_values

from app import get_database_url

COLUMNS = ["company_number", "transaction_id", "filed_on", "made_up_date", "net_assets",
           "current_assets", "net_current_assets", "cash", "total_assets_less_cl",
           "employees", "prior_net_assets"]
UPSERT = f"""
INSERT INTO company_accounts ({", ".join(COLUMNS)})
VALUES %s
ON CONFLICT (transaction_id) DO UPDATE SET
{", ".join(f"{c} = EXCLUDED.{c}" for c in COLUMNS if c != "transaction_id")}
"""


def main():
    load_dotenv()
    csv_path = Path(sys.argv[1])
    with csv_path.open() as fh:
        rows = [[(r[c] or None) for c in COLUMNS] for r in csv.DictReader(fh)]
    schema = (Path(__file__).resolve().parent / "schema_accounts.sql").read_text()
    with psycopg2.connect(get_database_url()) as conn:
        with conn.cursor() as cur:
            cur.execute(schema)
            cur.execute("SELECT company_number FROM company")
            known = {r[0] for r in cur.fetchall()}
            keep = [r for r in rows if r[0] in known]
            execute_values(cur, UPSERT, keep, page_size=1000)
            cur.execute("SELECT COUNT(*), COUNT(DISTINCT company_number) FROM company_accounts")
            total, companies = cur.fetchone()
    print(f"read {len(rows)} rows; upserted {len(keep)}; skipped {len(rows) - len(keep)} "
          f"(company not in database). company_accounts now has {total} rows for {companies} companies.")


if __name__ == "__main__":
    main()
