// PRD-11: /how-it-works — method, accuracy, limits and data sources (was the "How accurate is RedFlag?" box).
import { useEffect } from "react";

const THOUSANDS = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

const BAND_ROWS = [
  ["A", "Very low risk", "Safer than 80% of the companies RedFlag has studied"],
  ["B", "Low risk", "Safer than 60%"],
  ["C", "Medium risk", "The middle fifth"],
  ["D", "High risk", "Riskier than 60%"],
  ["E", "Very high risk", "Riskier than 80%"],
];

function Bar({ label, value, highlight }) {
  return (
    <div className="bar-row">
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className={highlight ? "bar-fill bar-fill-strong" : "bar-fill"} style={{ width: `${value}%` }} />
      </span>
      <span className="bar-value">{value.toFixed(1)}%</span>
    </div>
  );
}

function TrackRecord({ info }) {
  const t = info.track_record;
  return (
    <section className="home-section">
      <h2>How accurate is it?</h2>
      <p>
        We tested RedFlag on companies it had never seen: each of our {t.evaluated_companies} UK hospitality
        companies was hidden from the model in turn, five times over.
      </p>
      <div className="bars" aria-label="Accuracy compared with always offering terms">
        <Bar label="RedFlag v2" value={t.v2_accuracy * 100} highlight />
        <Bar label="Always offer terms" value={t.baseline_accuracy * 100} />
      </div>
      <ul>
        <li>
          It was right about <strong>{(t.v2_accuracy * 100).toFixed(1)}%</strong> of companies. Always offering
          terms is right about {(t.baseline_accuracy * 100).toFixed(1)}%, but only because most companies
          don&apos;t fail, and it never catches a single bad debt.
        </li>
        <li>
          It flagged <strong>{Math.round(t.v2_recall * 100)}%</strong> of the companies that later went insolvent or
          were struck off. Giving everyone 60-day terms flags 0%.
        </li>
        <li>
          <strong>{Math.round(t.v2_precision * 100)}%</strong> of the companies it flags did go on to fail. It leans
          towards caution on purpose, because an unpaid bill costs about twice as much as a lost customer.
        </li>
        <li>
          Following its advice saved about <strong>£{THOUSANDS.format(t.v2_saving_per_customer_gbp)}</strong> per
          customer compared with always offering 60-day terms. Our first model saved £
          {THOUSANDS.format(t.v1_saving_per_customer_gbp)}.
        </li>
        <li>
          AUC (how well it ranks risky above safe companies, 0.5 = guessing): <strong>{t.v2_auc.toFixed(2)}</strong>.
        </li>
      </ul>
    </section>
  );
}

export default function HowItWorks({ modelInfo }) {
  useEffect(() => {
    document.title = "How it works · RedFlag";
  }, []);

  return (
    <>
      <h1 className="page-title">How RedFlag works</h1>

      <section className="home-section">
        <h2>What it predicts</h2>
        <p>
          The chance that a company ends in <strong>insolvency or compulsory strike-off</strong>: the two outcomes
          where a supplier is likely left with unpaid invoices. A company that closes itself down voluntarily is not
          counted as bad debt.
        </p>
      </section>

      <section className="home-section">
        <h2>Data</h2>
        <p>
          Public records from <strong>Companies House</strong>: filing history and lateness, accounts (net assets,
          cash, current ratio, employees), directors, registered office moves, secured loans (charges), Gazette
          strike-off notices and industry codes. Our current data runs to <strong>November 2025</strong>; a refresh
          is on our roadmap.
        </p>
      </section>

      <section className="home-section">
        <h2>The model</h2>
        <p>
          Gradient-boosted decision trees (XGBoost): 500 small trees of depth 3 that each nudge the score up or down,
          using 33 signals built from the records above. It was trained on{" "}
          {modelInfo ? modelInfo.training_companies : "228"} UK hospitality companies. The app runs the fitted
          trees exactly as trained; it never refits.
        </p>
        <p>
          On top of the model, a few <strong>business rules</strong> make sure the advice is sensible: companies that
          have already failed get &ldquo;Do not trade&rdquo;, companies that never filed accounts get no grade, and a
          score built on very little information never gets 60-day terms.
        </p>
      </section>

      <section className="home-section">
        <h2>Risk grades</h2>
        <p>Grades compare a company with the others RedFlag has studied, in fifths:</p>
        <table className="options">
          <tbody>
            {BAND_ROWS.map(([letter, label, meaning]) => (
              <tr key={letter}>
                <td>
                  <span className={"bulk-badge band-" + letter}>{letter}</span>
                </td>
                <td>
                  <strong>{label}</strong>
                </td>
                <td>{meaning}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="home-section">
        <h2>Recommended terms</h2>
        <p>
          For each option (60-day terms, 30-day terms, 50% deposit, payment upfront) RedFlag estimates your expected
          cost:
        </p>
        <p className="formula">
          chance of failure × money owed if they fail + chance they&apos;re fine × profit lost if stricter terms drive
          them away
        </p>
        <p>
          It recommends the cheapest. Your monthly order, margin and walk-away chance can be changed on the Check and
          Screen pages.
        </p>
      </section>

      {modelInfo ? <TrackRecord info={modelInfo} /> : null}

      <section className="home-section">
        <h2>How it fits together</h2>
        <pre className="architecture" aria-label="Architecture diagram">
          {`Companies House records ─▶ data preparation ─▶ PostgreSQL (Railway)
                                                       │
                     React website  ◀─▶  Flask API  ◀──┘
                                            │
                                  fitted model (model_v2.json)`}
        </pre>
      </section>

      <section className="home-section">
        <h2>Limits</h2>
        <ul>
          <li>
            Trained on {modelInfo ? modelInfo.training_companies : "228"} UK hospitality companies, mostly
            restaurants, so it is less reliable for other industries.
          </li>
          <li>
            Our sample has more failures than real life (about a third failed), so read the % as a comparison
            between companies, not an exact probability.
          </li>
          <li>Data runs to November 2025. The model should be retrained every 6–12 months as failure rates change.</li>
          <li>Decision support, not financial advice.</li>
        </ul>
      </section>
    </>
  );
}
