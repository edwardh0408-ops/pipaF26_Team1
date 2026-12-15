// PRD-11: / — landing page.
import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import Examples from "./Examples";

const POUNDS = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

function ProofStrip({ info }) {
  // Real numbers from GET /api/model, never hardcoded.
  if (!info) return null;
  const t = info.track_record;
  return (
    <section className="proof-strip" aria-label="How well RedFlag works">
      <div className="proof">
        <strong>{Math.round(t.v2_recall * 100)}%</strong>
        <span>of future failures caught</span>
      </div>
      <div className="proof">
        <strong>{t.evaluated_companies}</strong>
        <span>companies tested, each one unseen by the model</span>
      </div>
      <div className="proof">
        <strong>£{POUNDS.format(t.v2_saving_per_customer_gbp)}</strong>
        <span>saved per customer vs. always offering 60-day terms</span>
      </div>
    </section>
  );
}

const STEPS = [
  ["🔍", "Search a company", "Type a name or a Companies House number."],
  ["📄", "We read its public record", "Filing history, accounts, directors, charges and Gazette notices."],
  ["✅", "Get a grade and terms", "An A–E risk grade and the payment terms that cost you least."],
];

export default function Home({ modelInfo }) {
  const navigate = useNavigate();

  useEffect(() => {
    document.title = "RedFlag · Know who'll pay before you give credit";
  }, []);

  return (
    <>
      <section className="hero">
        <h1>Know who&apos;ll pay before you give credit.</h1>
        <p className="hero-sub">
          RedFlag scores UK restaurants and cafés from public Companies House records and tells you what payment
          terms to offer.
        </p>
        <div className="hero-buttons">
          <Link className="button button-primary" to="/check">
            Check a company
          </Link>
          <Link className="button" to="/screen">
            Screen a customer list
          </Link>
        </div>
      </section>

      <section className="home-section">
        <h2>How it works</h2>
        <ol className="steps">
          {STEPS.map(([icon, title, text]) => (
            <li key={title}>
              <span className="step-icon" aria-hidden="true">
                {icon}
              </span>
              <strong>{title}</strong>
              <span className="muted small">{text}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="home-section">
        <h2>Who it&apos;s for</h2>
        <p>
          Food and drink suppliers, wholesalers and equipment lessors who give trade credit to hospitality
          businesses, and want to know which customers to trust with 60-day terms.
        </p>
      </section>

      <ProofStrip info={modelInfo} />

      <section className="home-section">
        <Examples onSelect={(number) => navigate(`/check?company=${encodeURIComponent(number)}`)} />
      </section>
    </>
  );
}
