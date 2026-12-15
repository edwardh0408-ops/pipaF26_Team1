// The saved customers table, shared by the dashboard and the "All customers" page.
import { Trash2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { needsAttention, useCustomers } from "./customers";
import { formatStatus } from "./format";
import GradeBadge from "./GradeBadge";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

export default function CustomersTable({ customers }) {
  const { remove } = useCustomers();
  const navigate = useNavigate();

  return (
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
        {customers.map((customer) => (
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
  );
}
