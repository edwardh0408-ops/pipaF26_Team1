// Dashboard: search, then "Your customers" (saved in this browser), riskiest first.
import {
  AlertTriangle,
  BadgeCheck,
  Banknote,
  ListChecks,
  Trash2,
  Users,
} from "lucide-react";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { riskOrder, useCustomers } from "./customers";
import { formatStatus } from "./format";
import GradeBadge from "./GradeBadge";
import SearchBox from "./SearchBox";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const GBP = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});

function needsAttention(c) {
  return c.override === "not_trading" || c.override === "never_filed" || c.decision === "Ask for payment upfront";
}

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

function DashboardStat({ label, value, Icon, attention = false }) {
  return (
    <div className="dashboard-stat">
      <div className="stat-top">
        <span>{label}</span>
        <Icon size={16} aria-hidden="true" />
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
  const max = Math.max(1, ...rows.map((row) => row[2]));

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
            <span className={`grade-mix-track ${bandClass}`} aria-hidden="true">
              <span className={`grade-mix-fill ${bandClass}`} style={{ width: `${(count / max) * 100}%` }} />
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
  const { customers, remove } = useCustomers();
  const navigate = useNavigate();
  const sorted = [...customers].sort(riskOrder);
  const attention = sorted.filter(needsAttention).length;
  const okForTerms = Math.max(0, customers.length - attention);
  const mix = getGradeMix(customers);

  const canEstimateBadDebt =
    customers.length > 0 &&
    customers.every(
      (customer) =>
        Number.isFinite(customer.probability) && Number.isFinite(customer.settings?.monthly_order_gbp),
    );

  const expectedBadDebt = canEstimateBadDebt
    ? customers.reduce(
        (total, customer) => total + customer.probability * 2 * customer.settings.monthly_order_gbp,
        0,
      )
    : null;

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
        <DashboardStat label="Customers saved" value={customers.length} Icon={Users} />
        <DashboardStat label="Need attention" value={attention} Icon={AlertTriangle} attention={attention > 0} />
        <DashboardStat label="OK for credit terms" value={okForTerms} Icon={BadgeCheck} />
        <DashboardStat
          label="Expected bad debt"
          value={expectedBadDebt === null ? "—" : GBP.format(expectedBadDebt)}
          Icon={Banknote}
        />
      </section>

      <section className="dashboard-grid">
        <div className="table-card">
          <div className="table-card-heading">
            <div>
              <h2>Your customers</h2>
              <p>{customers.length} saved</p>
            </div>
            <Link to="/screen" className="button">
              <ListChecks size={16} aria-hidden="true" />
              Screen a list
            </Link>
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
            <table className="data-table">
              <thead>
                <tr>
                  <th>Grade</th>
                  <th>Company</th>
                  <th>Recommended terms</th>
                  <th className="hide-sm">Status</th>
                  <th className="hide-sm">Checked</th>
                  <th>
                    <span className="visually-hidden">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((customer) => (
                  <tr
                    key={customer.company_number}
                    className={needsAttention(customer) ? "row-attention clickable" : "clickable"}
                    onClick={() => navigate(`/company/${customer.company_number}`)}
                  >
                    <td>
                      <GradeBadge grade={customer.display_band} />
                    </td>
                    <td>
                      <Link
                        to={`/company/${customer.company_number}`}
                        onClick={(event) => event.stopPropagation()}
                        className="row-link"
                      >
                        {customer.company_name}
                      </Link>
                      <span className="muted small block">{customer.company_number}</span>
                    </td>
                    <td className={customer.override === "not_trading" ? "text-bad strong" : undefined}>
                      {customer.decision}
                    </td>
                    <td className="hide-sm">
                      <span className={customer.status_today === "active" ? "pill pill-good" : "pill pill-bad"}>
                        {formatStatus(customer.status_today)}
                      </span>
                    </td>
                    <td className="hide-sm muted small">
                      {DATE.format(new Date(customer.checked_at))}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-button"
                        title={`Remove ${customer.company_name}`}
                        aria-label={`Remove ${customer.company_name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          remove(customer.company_number);
                        }}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <GradeMix counts={mix} />
      </section>
    </>
  );
}