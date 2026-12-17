import { AlertTriangle, CheckCircle2, Info, OctagonX } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { formatDate, formatStatus } from "./format";

const GBP = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

const BANDS = {
  A: { label: "Very low risk", meaning: "Safer than 80% of the companies RedFlag has studied." },
  B: { label: "Low risk", meaning: "Safer than 60% of the companies RedFlag has studied." },
  C: { label: "Medium risk", meaning: "In the middle fifth of the companies RedFlag has studied." },
  D: { label: "High risk", meaning: "Riskier than 60% of the companies RedFlag has studied." },
  E: { label: "Very high risk", meaning: "Riskier than 80% of the companies RedFlag has studied." },
};
const LETTERS = ["A", "B", "C", "D", "E"];

function GuardrailBanner({ data }) {
  const confidence = data.confidence;

  if (data.override === "not_trading") {
    return (
      <div className="alert alert-red" role="alert">
        <OctagonX size={20} aria-hidden="true" />
        <div>
          <strong>Do not trade.</strong> Companies House lists this company as{" "}
          {formatStatus(data.status_today).toLowerCase()}. The failure has already happened, so there is nothing
          left to predict.
        </div>
      </div>
    );
  }

  if (data.override === "never_filed") {
    return (
      <div className="alert alert-red" role="alert">
        <AlertTriangle size={20} aria-hidden="true" />
        <div>
          <strong>Overdue: never filed accounts.</strong> Incorporated on {formatDate(data.incorporated)} and never
          filed accounts, which are legally due within 21 months. We can&apos;t grade it, and recommend a deposit or
          payment upfront at most.
        </div>
      </div>
    );
  }

  if (confidence && confidence.level === "low") {
    return (
      <div className="alert alert-yellow" role="status">
        <AlertTriangle size={20} aria-hidden="true" />
        <div>
          <strong>Limited data:</strong> this score rests on very little information (
          {confidence.reasons.join("; ").toLowerCase()}). We don&apos;t show a grade and won&apos;t recommend 60-day
          terms. Ask for more information before offering credit.
        </div>
      </div>
    );
  }

  return null;
}

function BandScale({ band }) {
  return (
    <div className="band-scale" aria-label={`Grade ${band} on a scale from A (safest) to E (riskiest)`}>
      {LETTERS.map((letter) => (
        <div key={letter} className={"band-step band-step-" + letter + (letter === band ? " current" : "")}>
          <span className="band-step-bar" />
          <span className="band-step-letter">{letter}</span>
          {letter === band ? <span className="band-step-marker">This company</span> : null}
        </div>
      ))}
      <div className="band-scale-ends muted small">
        <span>Safest fifth</span>
        <span>Riskiest fifth</span>
      </div>
    </div>
  );
}

function pointsText(points) {
  if (points > 0) return `+${points}`;
  if (points < 0) return `−${Math.abs(points)}`;
  return "0";
}

function riskBadge(points, strength) {
  const amount = strength || (Math.abs(points) >= 8 ? "a lot" : "a bit");
  if (points > 0) return { label: `Raises risk · ${amount}`, className: "chip chip-up" };
  if (points < 0) return { label: `Lowers risk · ${amount}`, className: "chip chip-down" };
  return { label: amount, className: "chip" };
}

function ReasonBar({ headline, why, points, max, strength }) {
  const width = max > 0 ? Math.min(50, (Math.abs(points) / max) * 50) : 0;
  const up = points > 0;
  const badge = riskBadge(points, strength);

  return (
    <li className="reason-row" title={`${headline}: ${pointsText(points)}`}>
      <span
        className="reason-label"
        style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 8, rowGap: 2 }}
      >
        <strong>{headline}</strong>
        <span className={badge.className}>{badge.label}</span>
        <span className="muted small" style={{ flexBasis: "100%" }}>
          {why}
        </span>
      </span>
      <span className="reason-track" aria-hidden="true">
        <span className="reason-axis" />
        <span
          className={up ? "reason-bar reason-bar-up" : "reason-bar reason-bar-down"}
          style={up ? { left: "50%", width: `${width}%` } : { right: "50%", width: `${width}%` }}
        />
      </span>
      <span className="reason-value muted" style={{ fontSize: 10 }}>
        {pointsText(points)}
      </span>
    </li>
  );
}

function useModelInfo() {
  const [model, setModel] = useState(undefined);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/model")
      .then((response) => {
        if (!response.ok) throw new Error("Request failed");
        return response.json();
      })
      .then((info) => {
        if (!cancelled) setModel(info);
      })
      .catch(() => {
        if (!cancelled) setModel(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return model;
}

function countText(value) {
  return Number(value).toLocaleString("en-GB");
}

function Reasons({ data }) {
  const model = useModelInfo();
  const r = data.reasons;
  const surprising = r.surprising || [];
  const rows = [...r.raising, ...r.lowering];
  const hasOther = typeof r.other_points === "number";
  const all = hasOther ? [...rows.map((s) => s.effect_points), r.other_points] : rows.map((s) => s.effect_points);
  const max = Math.max(1, ...all.map((p) => Math.abs(p)));
  const average = Math.round(data.average_probability * 100);
  const companyPct = Math.round(data.probability * 100);
  const compared =
    companyPct < average ? "Safer than average" : companyPct > average ? "Riskier than average" : "About average";
  const otherWhy =
    "Finances, loans, sector and other smaller signs, added together." +
    (surprising.length > 0 ? " (including the patterns below)" : "");

  return (
    <section className="card-section reasons-section">
      <h4>Why this score</h4>
      <p>
        <strong>
          An average restaurant company has a {average}% chance of failing. Here&apos;s what makes this one safer or
          riskier.
        </strong>
      </p>
      <p className="muted small">Signs as of {formatDate(data.as_of_date)}.</p>
      <div className="waterfall-end">
        <span>Average company</span>
        <strong>{average}%</strong>
      </div>
      {rows.length === 0 && !hasOther ? (
        <p className="muted">No single sign moved this score much.</p>
      ) : (
        <ul className="reason-chart">
          {rows.map((sign) => (
            <ReasonBar
              key={sign.key}
              headline={sign.headline}
              why={sign.why}
              points={sign.effect_points}
              max={max}
              strength={sign.strength}
            />
          ))}
          {hasOther ? (
            <ReasonBar
              headline="Everything else we checked"
              why={otherWhy}
              points={r.other_points}
              max={max}
            />
          ) : null}
        </ul>
      )}
      <div className="waterfall-end waterfall-total">
        <span>This company</span>
        <strong>{companyPct}%</strong>
      </div>
      <p className="muted small">{compared}</p>
      <details className="how-points">
        <summary>How are these points worked out?</summary>
        <ol>
          {model ? (
            <li>
              <strong>Start at {average}%.</strong> That&apos;s the average chance of failing across the{" "}
              {countText(model.training_rows)} yearly records of {countText(model.training_companies)} UK hospitality
              companies RedFlag learned from.
            </li>
          ) : null}
          {model ? (
            <li>
              <strong>Each sign moves it up or down.</strong> RedFlag uses {countText(model.n_trees)} small decision
              trees. Each one asks a few yes/no questions, like &ldquo;Did a director leave this year?&rdquo;, and
              nudges the chance up or down.
            </li>
          ) : null}
          <li>
            <strong>The points are those nudges, added up.</strong> For each sign we add up every nudge it caused.
            &ldquo;+4.6&rdquo; means all the director questions together moved this company&apos;s chance up by 4.6
            percentage points.
          </li>
          <li>
            <strong>Nobody set these by hand.</strong> The size of each nudge was learned from which past companies
            actually failed. The same sign can count for more or less depending on the rest of the company.
          </li>
        </ol>
        <p>
          <Link to="/how-it-works#scores">Learn more about how scores work →</Link>
        </p>
      </details>
      {surprising.length > 0 ? (
        <details className="surprising">
          <summary>Other model patterns (may look surprising)</summary>
          <ul className="plain-list">
            {surprising.map((sign) => (
              <li key={sign.key}>
                <span className={sign.effect_points > 0 ? "chip chip-up" : "chip chip-down"}>
                  {sign.effect_points > 0 ? "+" : ""}
                  {sign.effect_points} pts
                </span>{" "}
                {sign.headline}
              </li>
            ))}
          </ul>
          <p className="muted small">
            These signs work differently from what you might expect. In our data, companies that got a strike-off
            warning and then caught up on filings usually kept trading, while the companies that went insolvent were
            often older, on-time filers. If a reason looks wrong to you, tell us.
          </p>
        </details>
      ) : null}
    </section>
  );
}

function Terms({ data }) {
  return (
    <section className="card-section terms-section">
      <div className="callout">
        <CheckCircle2 size={22} aria-hidden="true" />
        <div>
          <span className="callout-kicker">Recommended</span>
          <p className="callout-title">{data.decision}</p>
          {data.override ? (
            <p className="callout-note">
              There is so little on record that RedFlag won&apos;t recommend more lenient terms than this.
            </p>
          ) : null}
        </div>
      </div>
      <details className="see-why">
        <summary>See why: expected cost of each option</summary>
        <div className="table-scroll">
          <table className="options">
            <thead>
              <tr>
                <th>Option</th>
                <th className="num">Expected cost to you</th>
              </tr>
            </thead>
            <tbody>
              {data.options.map((option) => (
                <tr key={option.option} className={option.option === data.decision ? "best" : undefined}>
                  <td>
                    {option.option === data.decision ? "✓ " : ""}
                    {option.option}
                  </td>
                  <td className="num">{GBP.format(option.expected_cost_gbp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">
          Expected cost = chance they fail × money they&apos;d owe you + chance they&apos;re fine × profit you&apos;d
          lose if stricter terms drive them away. Based on your numbers (change them under ⚙ Your numbers).
        </p>
        {data.assumptions ? (
          <ul className="assumption-list">
            {data.assumptions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
      </details>
    </section>
  );
}

export default function RiskCard({ data, actions = null }) {
  const shownBand = data.display_band === undefined ? data.band : data.display_band;
  const band = BANDS[shownBand] || { label: "", meaning: "" };
  const active = data.status_today === "active";
  const notTrading = data.override === "not_trading";

  return (
    <article className="risk-card card">
      <header className="card-head company-head">
        <div className="company-head-text">
          <div className="company-head-title">
            <h3>{data.company_name}</h3>
            <span className={active ? "pill pill-good" : "pill pill-bad"}>{formatStatus(data.status_today)}</span>
          </div>
          <p className="muted small">
            {data.company_number} · incorporated {formatDate(data.incorporated)}
          </p>
        </div>
        {actions}
      </header>
      {notTrading ? null : <GuardrailBanner data={data} />}

      {notTrading ? (
        <section className="card-section">
          <div className="callout callout-stop">
            <OctagonX size={22} aria-hidden="true" />
            <div>
              <span className="callout-kicker">Recommendation</span>
              <p className="callout-title">{data.decision}</p>
              <p className="callout-note">
                Companies House lists this company as {formatStatus(data.status_today).toLowerCase()}, so the failure
                has already happened. For reference only: the model&apos;s score from the last records was{" "}
                {Math.round(data.probability * 100)}%.
              </p>
            </div>
          </div>
        </section>
      ) : (
        <>
          <div className="verdict">
          <section className="grade-row">
            {shownBand ? (
              <>
                <div className={"band band-" + shownBand} aria-hidden="true">
                  {shownBand}
                </div>
                <div className="grade-text">
                  <div className="band-label">
                    Grade {shownBand} · {band.label}
                  </div>
                  <div className="grade-pct">
                    <strong>{Math.round(data.probability * 100)}%</strong> chance of insolvency or strike-off
                  </div>
                  <div className="muted small">{band.meaning}</div>
                </div>
              </>
            ) : (
              <>
                <div className="band band-none" aria-hidden="true">
                  —
                </div>
                <div className="grade-text">
                  <div className="band-label">
                    {data.override === "never_filed" ? "Insufficient data" : "Limited data"}
                  </div>
                  <div className="muted small">
                    The model&apos;s raw score is {Math.round(data.probability * 100)}%, but there is too little on
                    record to trust a grade.
                  </div>
                </div>
              </>
            )}
          </section>
          {shownBand ? <BandScale band={shownBand} /> : null}
          <Terms data={data} />
          </div>
          <Reasons data={data} />
        </>
      )}

      <p className="muted card-footer">
        <Info size={13} aria-hidden="true" /> Based on Companies House records up to {formatDate(data.as_of_date)}.
        Compare companies by grade; the % is a guide, not an exact figure. Decision support, not financial advice.
      </p>
    </article>
  );
}

export function RiskCardSkeleton() {
  return (
    <div className="card skeleton-card" aria-hidden="true">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton-row">
        <div className="skeleton skeleton-badge" />
        <div className="skeleton-col">
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
      </div>
      <div className="skeleton skeleton-block" />
    </div>
  );
}