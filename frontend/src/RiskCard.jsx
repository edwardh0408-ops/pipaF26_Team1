import { formatDate, formatStatus } from "./format";

const GBP = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

const BANDS = {
  A: { label: "Very low risk", meaning: "Safer than 80% of the companies RedFlag has studied." },
  B: { label: "Low risk", meaning: "Safer than 60% of the companies RedFlag has studied." },
  C: { label: "Medium risk", meaning: "In the middle fifth of the companies RedFlag has studied." },
  D: { label: "High risk", meaning: "Riskier than 60% of the companies RedFlag has studied." },
  E: { label: "Very high risk", meaning: "Riskier than 80% of the companies RedFlag has studied." },
};

function GuardrailBanner({ data }) {
  // PRD-13: business rules shown at the top of the card. They never change the model's score.
  const confidence = data.confidence;
  if (data.override === "not_trading") {
    return (
      <div className="alert alert-red" role="alert">
        <strong>Do not trade.</strong> Companies House lists this company as{" "}
        {formatStatus(data.status_today).toLowerCase()}. The failure has already happened, so there is nothing
        left to predict.
      </div>
    );
  }
  if (data.override === "never_filed") {
    return (
      <div className="alert alert-red" role="alert">
        <strong>Overdue: never filed accounts.</strong> This company was incorporated on{" "}
        {formatDate(data.incorporated)} and has never filed accounts, which are legally due within 21 months. We
        can&apos;t grade it, and we recommend a deposit or payment upfront at most.
      </div>
    );
  }
  if (confidence && confidence.level === "low") {
    return (
      <div className="alert alert-yellow" role="status">
        <strong>Limited data:</strong> this score is based on very little information (
        {confidence.reasons.join("; ").toLowerCase()}). We don&apos;t show a grade and won&apos;t recommend 60-day
        terms. Ask for more information before offering credit.
      </div>
    );
  }
  return null;
}

export default function RiskCard({ data }) {
  const shownBand = data.display_band === undefined ? data.band : data.display_band;
  const band = BANDS[shownBand] || { label: "", meaning: "" };
  const active = data.status_today === "active";
  const notTrading = data.override === "not_trading";
  const surprising = data.reasons.surprising || [];
  return (
    <article className="risk-card">
      <p className="freshness">
        Data as of {formatDate(data.as_of_date)} · refresh on our roadmap
      </p>
      <GuardrailBanner data={data} />
      <h3>{data.company_name}</h3>
      <p className="muted">
        {data.company_number} · Companies House status today:{" "}
        {active ? (
          formatStatus(data.status_today)
        ) : (
          <strong className="status-warning">{formatStatus(data.status_today)}</strong>
        )}{" "}
        · incorporated {formatDate(data.incorporated)}
        {active ? null : " This company is no longer trading normally."}
      </p>
      {notTrading ? (
        <>
          <p className="recommendation recommendation-stop">{data.decision}</p>
          <p className="muted small">
            For reference only: the model&apos;s score from the last records was{" "}
            {Math.round(data.probability * 100)}%.
          </p>
        </>
      ) : (
        <div className="score-row">
          {shownBand ? (
            <>
              <div className={"band band-" + shownBand}>{shownBand}</div>
              <div>
                <div className="band-label">{band.label}</div>
                <div>
                  {Math.round(data.probability * 100)}% chance this company ends in insolvency or is struck off.
                </div>
                <div className="muted band-meaning">{band.meaning}</div>
              </div>
            </>
          ) : (
            <>
              <div className="band band-none">—</div>
              <div>
                <div className="band-label">
                  {data.override === "never_filed" ? "Insufficient data" : "Limited data"}
                </div>
                <div className="muted band-meaning">
                  The model&apos;s raw score is {Math.round(data.probability * 100)}%, but there is too little on
                  record to trust a grade.
                </div>
              </div>
            </>
          )}
        </div>
      )}
      {notTrading ? null : (
      <section className="reasons">
        <h4>Why this score</h4>
        <p className="muted small">
          Points show how far each sign moved this company&apos;s chance away from the average company (
          {Math.round(data.average_probability * 100)}%). Signs as of {formatDate(data.as_of_date)}.
        </p>
        <p className="waterfall-line">
          <span className="chip chip-neutral">{Math.round(data.average_probability * 100)}%</span> Average company
        </p>
        {data.reasons.raising.length === 0 && data.reasons.lowering.length === 0 ? (
          <p>No single sign moved this score much.</p>
        ) : (
          <>
            {data.reasons.raising.length > 0 ? (
              <>
                <h5>Raising the risk</h5>
                <ul>
                  {data.reasons.raising.map((sign) => (
                    <li key={sign.key}>
                      <span className="chip chip-up">+{sign.effect_points} pts</span> {sign.text}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {data.reasons.lowering.length > 0 ? (
              <>
                <h5>Lowering the risk</h5>
                <ul>
                  {data.reasons.lowering.map((sign) => (
                    <li key={sign.key}>
                      <span className="chip chip-down">{sign.effect_points} pts</span> {sign.text}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        )}
        {typeof data.reasons.other_points === "number" ? (
          <>
            <p className="waterfall-line">
              <span className={data.reasons.other_points > 0 ? "chip chip-up" : "chip chip-down"}>
                {data.reasons.other_points > 0 ? "+" : ""}
                {data.reasons.other_points} pts
              </span>{" "}
              Other factors (smaller signs{surprising.length > 0 ? ", the surprising patterns below" : ""} and
              rounding)
            </p>
            <p className="waterfall-line waterfall-total">
              <span className="chip chip-neutral">= {Math.round(data.probability * 100)}%</span> This company
            </p>
          </>
        ) : null}
        {surprising.length > 0 ? (
          <details className="surprising">
            <summary>Other model patterns (may look surprising)</summary>
            <ul>
              {surprising.map((sign) => (
                <li key={sign.key}>
                  <span className={sign.effect_points > 0 ? "chip chip-up" : "chip chip-down"}>
                    {sign.effect_points > 0 ? "+" : ""}
                    {sign.effect_points} pts
                  </span>{" "}
                  {sign.text}
                </li>
              ))}
            </ul>
            <p className="muted small">
              These signs work differently from what you might expect. In our data, companies that got a
              strike-off warning and then caught up on filings usually kept trading, while the companies that
              went insolvent were often older, on-time filers. If a reason looks wrong to you, tell us.
            </p>
          </details>
        ) : null}
        <p>
          <a href={data.companies_house_url} target="_blank" rel="noopener noreferrer">
            Check the official record on Companies House ↗
          </a>
        </p>
      </section>
      )}
      {notTrading ? (
        <p>
          <a href={data.companies_house_url} target="_blank" rel="noopener noreferrer">
            Check the official record on Companies House ↗
          </a>
        </p>
      ) : (
      <section className="terms">
        <h4>Recommended terms</h4>
        <p className="recommendation">{data.decision}</p>
        {data.override ? (
          <p className="muted small">
            Because there is so little on record, RedFlag won&apos;t recommend more lenient terms than this, even
            where the table shows a lower expected cost.
          </p>
        ) : null}
        <table className="options">
          <thead>
            <tr>
              <th>Option</th>
              <th>Expected cost to you</th>
            </tr>
          </thead>
          <tbody>
            {data.options.map((option) => (
              <tr key={option.option} className={option.option === data.decision ? "best" : undefined}>
                <td>
                  {option.option === data.decision ? "✓ " : ""}
                  {option.option}
                </td>
                <td>{GBP.format(option.expected_cost_gbp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">
          Expected cost = chance of failure × money owed if they fail + chance they&apos;re fine × profit lost if
          stricter terms drive them away. Uses your numbers (Edit at the top of the page).
        </p>
      </section>
      )}
      <p className="muted card-footer">
        Based on Companies House records up to {formatDate(data.as_of_date)}. Percentages come from a sample where about a
        third of companies failed, so compare companies by band rather than reading the % as exact.
      </p>
    </article>
  );
}

