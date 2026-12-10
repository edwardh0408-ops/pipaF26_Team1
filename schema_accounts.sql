-- PRD-10: figures from each company's filed accounts (iXBRL), one row per accounts filing.
-- Loaded by load_accounts.py (upsert). Safe to run more than once; never drops anything.
CREATE TABLE IF NOT EXISTS company_accounts (
  company_number TEXT NOT NULL REFERENCES company(company_number),
  transaction_id TEXT PRIMARY KEY,
  filed_on DATE NOT NULL,
  made_up_date DATE,
  net_assets NUMERIC, current_assets NUMERIC, net_current_assets NUMERIC,
  cash NUMERIC, total_assets_less_cl NUMERIC, employees NUMERIC, prior_net_assets NUMERIC
);
CREATE INDEX IF NOT EXISTS company_accounts_company_filed ON company_accounts (company_number, filed_on);
