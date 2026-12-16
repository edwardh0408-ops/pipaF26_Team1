// /company/:number — one company's grade, recommended terms and reasons, with save / PDF / Companies House.
import { ArrowLeft, Building2, Check, ExternalLink, FileDown, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useCustomers } from "./customers";
import { normaliseNumber } from "./format";
import RiskCard, { RiskCardSkeleton } from "./RiskCard";
import SearchBox from "./SearchBox";
import { settingsForRequest, useSettings } from "./settings";

export default function CompanyPage() {
  const { number } = useParams();
  const companyNumber = normaliseNumber(number);
  const { goodSettings } = useSettings();
  const { isSaved, save, remove, refresh } = useCustomers();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const request = useRef(0);

  useEffect(() => {
    const id = ++request.current;
    setLoading(true);
    setError("");

    fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_number: companyNumber, settings: settingsForRequest(goodSettings) }),
    })
      .then((response) => response.json().then((body) => ({ ok: response.ok, status: response.status, body })))
      .then(({ ok, status, body }) => {
        if (id !== request.current) return;
        setLoading(false);

        if (!ok) {
          setData(null);
          setError(
            status === 404
              ? `We don't have company ${companyNumber} yet. RedFlag currently covers 8,777 UK restaurants, cafés, pubs and takeaways.`
              : "Something went wrong checking this company. Please try again.",
          );
          return;
        }

        setData(body);
        refresh(body);
        document.title = `${body.company_name} · RedFlag`;
      })
      .catch(() => {
        if (id !== request.current) return;
        setLoading(false);
        setError("We couldn't reach RedFlag. Check your connection and try again.");
      });
  }, [companyNumber, goodSettings]);

  const saved = data ? isSaved(data.company_number) : false;

  return (
    <>
      <div className="page-toolbar no-print">
        <Link to="/" className="back-link">
          <ArrowLeft size={16} aria-hidden="true" /> Dashboard
        </Link>
        <div className="toolbar-search">
          <SearchBox />
        </div>
      </div>

      {error ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Building2 size={21} aria-hidden="true" />
          </div>
          <p>{error}</p>
          <Link to="/" className="button">
            Back to the dashboard
          </Link>
        </div>
      ) : null}

      {loading && !data ? <RiskCardSkeleton /> : null}

      {data ? (
        <>
          <PrintHeader />
          <RiskCard
            data={data}
            actions={
              <div className="actions company-actions no-print">
                  {saved ? (
                    <button type="button" className="button button-saved" onClick={() => remove(data.company_number)}>
                      <Check size={16} aria-hidden="true" /> In your customers
                    </button>
                  ) : (
                    <button type="button" className="button button-primary" onClick={() => save(data)}>
                      <Plus size={16} aria-hidden="true" /> Add to my customers
                    </button>
                  )}
                  <button
                    type="button"
                    className="button"
                    onClick={() => {
                      document.querySelectorAll("details.see-why").forEach((d) => (d.open = true));
                      window.print();
                    }}
                  >
                    <FileDown size={16} aria-hidden="true" /> Export PDF
                  </button>
                  <a className="button" href={data.companies_house_url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={16} aria-hidden="true" /> Companies House
                  </a>
                  {loading ? <span className="muted small">Updating…</span> : null}
                </div>
            }
          />
        </>
      ) : null}
    </>
  );
}

export function PrintHeader() {
  const today = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date());

  return (
    <div className="print-only print-header">
      <strong>RedFlag credit report</strong>
      <span>Prepared {today}</span>
    </div>
  );
}