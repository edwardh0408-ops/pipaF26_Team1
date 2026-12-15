// /customers: every saved customer, with filters and a CSV export.
import { Download, ListChecks, Search, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { needsAttention, riskOrder, useCustomers } from "./customers";
import CustomersTable from "./CustomersTable";

const FILTERS = [
  ["all", "All"],
  ["attention", "Need attention"],
  ["ok", "OK for credit terms"],
];

function downloadCsv(customers) {
  const header = ["company_number", "company_name", "grade", "chance_pct", "recommended_terms", "status", "checked"];
  const cell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = customers.map((c) =>
    [
      c.company_number,
      c.company_name,
      c.display_band || "",
      Number.isFinite(c.probability) ? Math.round(c.probability * 100) : "",
      c.decision,
      c.status_today,
      c.checked_at ? c.checked_at.slice(0, 10) : "",
    ]
      .map(cell)
      .join(","),
  );
  const blob = new Blob([[header.join(","), ...rows].join("\n")], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "redflag-customers.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

export default function CustomersPage() {
  const { customers } = useCustomers();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    document.title = "Your customers · RedFlag";
  }, []);

  const sorted = [...customers].sort(riskOrder);
  const counts = {
    all: sorted.length,
    attention: sorted.filter(needsAttention).length,
    ok: sorted.filter((c) => !needsAttention(c)).length,
  };
  const q = query.trim().toLowerCase();
  const shown = sorted
    .filter((c) => (filter === "attention" ? needsAttention(c) : filter === "ok" ? !needsAttention(c) : true))
    .filter((c) => !q || c.company_name.toLowerCase().includes(q) || c.company_number.toLowerCase().includes(q));

  return (
    <>
      <header className="page-head">
        <div className="page-eyebrow">MY CUSTOMERS</div>
        <h1>All customers</h1>
        <p className="muted">Every company you&apos;ve saved, riskiest first. Saved in this browser only.</p>
      </header>

      <div className="table-card customers-card">
        <div className="customers-toolbar">
          <div className="filter-row">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? "filter-chip active" : "filter-chip"}
                onClick={() => setFilter(key)}
              >
                {label} <span className="chip-count">{counts[key]}</span>
              </button>
            ))}
          </div>
          <div className="customers-actions">
            <label className="customers-search">
              <Search size={15} aria-hidden="true" />
              <span className="visually-hidden">Filter customers</span>
              <input
                type="search"
                placeholder="Filter by name or number"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <button type="button" className="button" disabled={shown.length === 0} onClick={() => downloadCsv(shown)}>
              <Download size={16} aria-hidden="true" /> Export CSV
            </button>
          </div>
        </div>

        {customers.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <Users size={18} aria-hidden="true" />
            </div>
            <p>
              <strong>No customers saved yet</strong>
            </p>
            <p>Check a company and press &ldquo;Add to my customers&rdquo;, or screen a whole list at once.</p>
            <Link to="/screen" className="button">
              <ListChecks size={16} aria-hidden="true" /> Screen a list
            </Link>
          </div>
        ) : shown.length === 0 ? (
          <div className="empty-state">
            <p>No customers match this filter.</p>
          </div>
        ) : (
          <CustomersTable customers={shown} />
        )}
      </div>
    </>
  );
}
