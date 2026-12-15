// Dashboard: search, then "Your customers" (saved in this browser), riskiest first.
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Banknote,
  ListChecks,
  Users,
} from "lucide-react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { needsAttention, riskOrder, useCustomers } from "./customers";
import CustomersTable from "./CustomersTable";
import SearchBox from "./SearchBox";

const GBP = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});

function getDisplayBand(customer) {
  return customer.display_band === undefined ? customer.band : customer.display_band;
}

function getGradeMix(customers) {
  const counts = { A: 0, B: 0, C: 0, D: 0, E: 0, none: 0, failed: 0 };

  for (const customer of customers) {
    if (customer.override === "not_trading") {
      counts.failed += 1;
      continue;
    }

    const band = getDisplayBand(customer);
    if (band && Object.hasOwn(counts, band)) counts[band] += 1;
    else counts.none += 1;
  }

  return counts;
}

function DashboardStat({ label, value, Icon, tone, attention = false }) {
  return (
    <div className="dashboard-stat">
      <div className="stat-top">
        <span>{label}</span>
        <span className={`stat-icon stat-icon-${tone}`}>
          <Icon size={16} aria-hidden="true" />
        </span>
      </div>
      <strong className={attention ? "stat-value text-bad" : "stat-value"}>{value}</strong>
    </div>
  );
}

function GradeMix({ counts }) {
  const rows = [
    ["A", "A", counts.A, "band-A"],
    ["B", "B", counts.B, "band-B"],
    ["C", "C", counts.C, "band-C"],
    ["D", "D", counts.D, "band-D"],
    ["E", "E", counts.E, "band-E"],
    ["—", "No grade", counts.none, "none"],
    ["!", "Already failed", counts.failed, "failed"],
  ];
  const total = Math.max(1, rows.reduce((sum, row) => sum + row[2], 0));

  return (
    <section className="grade-mix-card">
      <div className="grade-mix-heading">
        <h2>Grade mix</h2>
        <p>Saved customers by risk grade</p>
      </div>
      <div className="grade-mix-list">
        {rows.map(([letter, label, count, bandClass]) => (
          <div className="grade-mix-row" key={label}>
            <span className={`grade-mix-letter ${bandClass}`} aria-label={label}>
              {letter}
            </span>
            <span className="grade-mix-track" aria-hidden="true">
              <span className={`grade-mix-fill ${bandClass}`} style={{ width: `${(count / total) * 100}%` }} />
            </span>
            <span className="grade-mix-count" aria-label={`${count} ${label}`}>
              {count}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const { customers } = useCustomers();
  const sorted = [...customers].sort(riskOrder);
  const attention = sorted.filter(needsAttention).length;
  const okForTerms = Math.max(0, customers.length - attention);
  const mix = getGradeMix(customers);

  // Expected bad debt if everyone still trading gets 60-day terms: probability × 2 months of orders.
  const priced = customers.filter(
    (c) => c.override !== "not_trading" && Number.isFinite(c.probability) && Number.isFinite(c.monthly_order_gbp),
  );
  const expectedBadDebt =
    priced.length > 0 ? priced.reduce((total, c) => total + c.probability * 2 * c.monthly_order_gbp, 0) : null;

  useEffect(() => {
    document.title = "Dashboard · RedFlag";
  }, []);

  return (
    <>
      <section className="dashboard-hero">
        <h1>Check a customer before you give credit</h1>
        <p>Get a risk grade and payment terms from public Companies House records.</p>
        <SearchBox large showExamples />
      </section>

      <section className="dashboard-stats" aria-label="Customer portfolio summary">
        <DashboardStat label="Customers saved" value={customers.length} Icon={Users} tone="blue" />
        <DashboardStat label="Need attention" value={attention} Icon={AlertTriangle} tone="red" attention={attention > 0} />
        <DashboardStat label="OK for credit terms" value={okForTerms} Icon={BadgeCheck} tone="green" />
        <DashboardStat
          label="Expected bad debt"
          value={expectedBadDebt === null ? "—" : GBP.format(expectedBadDebt)}
          Icon={Banknote}
          tone="amber"
        />
      </section>

      <section className="dashboard-grid">
        <div className="table-card">
          <div className="table-card-heading">
            <div>
              <h2>Riskiest customers</h2>
              <p>
                {customers.length > 3 ? `Top 3 of ${customers.length} saved` : `${customers.length} saved`}
              </p>
            </div>
            {customers.length > 0 ? (
              <Link to="/customers" className="button">
                View all customers <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <Link to="/screen" className="button">
                <ListChecks size={16} aria-hidden="true" />
                Screen a list
              </Link>
            )}
          </div>

          {customers.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                <Users size={18} aria-hidden="true" />
              </div>
              <p>
                <strong>No customers saved yet</strong>
              </p>
              <p>Search above and add a company to start your portfolio.</p>
            </div>
          ) : (
            <>
              <CustomersTable customers={sorted.slice(0, 3)} />
              {customers.length > 3 ? (
                <Link to="/customers" className="table-more">
                  See all {customers.length} customers <ArrowRight size={14} aria-hidden="true" />
                </Link>
              ) : null}
            </>
          )}
        </div>

        <GradeMix counts={mix} />
      </section>
    </>
  );
}