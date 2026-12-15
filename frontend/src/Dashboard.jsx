// Dashboard: search, then "Your customers" (saved in this browser), riskiest first.
import { ListChecks, Trash2, Users } from "lucide-react";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { riskOrder, useCustomers } from "./customers";
import { formatStatus } from "./format";
import GradeBadge from "./GradeBadge";
import SearchBox from "./SearchBox";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

function needsAttention(c) {
  return c.override === "not_trading" || c.override === "never_filed" || c.decision === "Ask for payment upfront";
}

export default function Dashboard() {
  const { customers, remove } = useCustomers();
  const navigate = useNavigate();
  const sorted = [...customers].sort(riskOrder);
  const attention = sorted.filter(needsAttention).length;

  useEffect(() => {
    document.title = "Dashboard · RedFlag";
  }, []);

  return (
    <>
      <header className="page-head">
        <h1>Check a customer before you give credit</h1>
        <p className="muted">Get a risk grade and the payment terms to offer, from public Companies House records.</p>
      </header>

      <SearchBox large showExamples={customers.length === 0} />

      <section className="section">
        <div className="section-head">
          <div>
            <h2>Your customers</h2>
            {customers.length > 0 ? (
              <p className="muted small">
                {customers.length} saved
                {attention > 0 ? (
                  <>
                    {" "}
                    · <strong className="text-bad">{attention} need attention</strong>
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
          <Link to="/screen" className="button">
            <ListChecks size={16} aria-hidden="true" /> Screen a whole list
          </Link>
        </div>

        {customers.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <Users size={21} aria-hidden="true" />
            </div>
            <p>
              <strong>No customers yet.</strong>
            </p>
            <p className="muted">Search a company above to add your first customer.</p>
          </div>
        ) : (
          <div className="table-card">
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
                {sorted.map((c) => (
                  <tr
                    key={c.company_number}
                    className={needsAttention(c) ? "row-attention clickable" : "clickable"}
                    onClick={() => navigate(`/company/${c.company_number}`)}
                  >
                    <td>
                      <GradeBadge grade={c.display_band} />
                    </td>
                    <td>
                      <Link to={`/company/${c.company_number}`} onClick={(e) => e.stopPropagation()} className="row-link">
                        {c.company_name}
                      </Link>
                      <span className="muted small block">{c.company_number}</span>
                    </td>
                    <td className={c.override === "not_trading" ? "text-bad strong" : undefined}>{c.decision}</td>
                    <td className="hide-sm">
                      <span className={c.status_today === "active" ? "pill pill-good" : "pill pill-bad"}>
                        {formatStatus(c.status_today)}
                      </span>
                    </td>
                    <td className="hide-sm muted small">{DATE.format(new Date(c.checked_at))}</td>
                    <td>
                      <button
                        type="button"
                        className="icon-button"
                        title={`Remove ${c.company_name}`}
                        aria-label={`Remove ${c.company_name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(c.company_number);
                        }}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}