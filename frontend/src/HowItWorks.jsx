// /how-it-works — plain-language explanation for suppliers. Model details live in the presentation.
import { useEffect } from "react";
import { Building2, CalendarClock, CalendarDays, Database, Info, Laptop, Percent, Search, ShieldCheck, UtensilsCrossed, Wallet } from "lucide-react";
import GradeBadge from "./GradeBadge";

const STEP_ICONS = [Search, Database, ShieldCheck];

const OPTIONS = [
  [CalendarDays, "60-day terms", "For the safest customers", "green"],
  [CalendarClock, "30-day terms", "A shorter wait for payment", "blue"],
  [Percent, "50% deposit", "Half now, half on delivery", "amber"],
  [Wallet, "Payment upfront", "For the riskiest customers", "red"],
];

const NOTES = [
  [UtensilsCrossed, "Built for hospitality businesses; less reliable for other industries."],
  [Percent, "The % is a guide for comparing companies, not an exact prediction."],
  [Laptop, "Your saved customers stay in this browser only."],
  [Info, "Decision support, not financial advice. Use it with your own judgement."],
];

const GRADES = [
  ["A", "Very low risk", "Safer than 80% of the companies we've studied. Usually fine for 60-day terms."],
  ["B", "Low risk", "Safer than 60% of the companies we've studied."],
  ["C", "Medium risk", "In the middle. Shorter terms are often the safer choice."],
  ["D", "High risk", "Riskier than 60%. Usually a deposit or payment upfront."],
  ["E", "Very high risk", "Riskier than 80%. Ask for payment upfront."],
];

export default function HowItWorks() {
  useEffect(() => {
    document.title = "How it works · RedFlag";
  }, []);

  return (
    <article className="prose">
      <header className="page-head how-hero">
        <div className="page-eyebrow">THE REDFLAG METHOD</div>
        <h1>How RedFlag works</h1>
        <p className="muted">Everything you need to know to trust, and question, what RedFlag tells you.</p>
      </header>

      <section className="how-section">
        <h2>In three steps</h2>
        <ol className="steps-list">
          {[
            ["Search a customer", "Search by company name or Companies House number."],
            ["We read its public record", "We review filing history, accounts, director changes, secured loans and strike-off warnings."],
            ["You get a grade and terms", "See a risk grade, payment terms to offer and the reasons behind them."],
          ].map(([title, text], i) => {
            const Icon = STEP_ICONS[i];
            return (
              <li key={title}>
                <span className="step-icon" aria-hidden="true">
                  <Icon size={18} />
                </span>
                <strong>{title}</strong>
                <span>{text}</span>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="how-section">
        <h2>What the grades mean</h2>
        <p>
          The grade is the chance a company ends in insolvency or is struck off, compared with the other hospitality
          businesses we&apos;ve studied.
        </p>
        <ul className="grade-list">
          {GRADES.map(([letter, label, text]) => (
            <li key={letter}>
              <GradeBadge grade={letter} />
              <div>
                <strong>{label}</strong>
                <span className="muted block">{text}</span>
              </div>
            </li>
          ))}
          <li>
            <GradeBadge grade={null} />
            <div>
              <strong>No grade</strong>
              <span className="muted block">
                Too little on record (for example, the company never filed accounts). We&apos;ll suggest a deposit or
                payment upfront instead.
              </span>
            </div>
          </li>
        </ul>
      </section>

      <section className="how-section how-panel">
        <h2>How we pick the terms</h2>
        <p className="muted">
          For each option we weigh two risks: the customer failing while they owe you money, and a good customer walking
          away because your terms are too strict. We recommend the one that costs you least.
        </p>
        <div className="option-grid">
          {OPTIONS.map(([Icon, title, text, tone]) => (
            <div className="option-tile" key={title}>
              <span className={`stat-icon stat-icon-${tone}`} aria-hidden="true">
                <Icon size={16} />
              </span>
              <strong>{title}</strong>
              <span className="muted">{text}</span>
            </div>
          ))}
        </div>
        <p className="how-panel-foot">
          Set your order size, margin and how likely a good customer is to leave under <strong>Your numbers</strong>. We
          never suggest 60-day terms when there&apos;s too little information, and we say &ldquo;Do not trade&rdquo; when
          a company has already failed.
        </p>
      </section>

      <section className="how-section">
        <h2>Where the data comes from</h2>
        <div className="data-facts">
          <div className="data-fact">
            <span className="stat-icon stat-icon-blue" aria-hidden="true">
              <Building2 size={16} />
            </span>
            <div>
              <strong>Companies House</strong>
              <span className="muted">The UK register of companies</span>
            </div>
          </div>
          <div className="data-fact">
            <span className="stat-icon stat-icon-green" aria-hidden="true">
              <UtensilsCrossed size={16} />
            </span>
            <div>
              <strong>228 businesses</strong>
              <span className="muted">Restaurants, cafés, pubs and takeaways</span>
            </div>
          </div>
          <div className="data-fact">
            <span className="stat-icon stat-icon-amber" aria-hidden="true">
              <CalendarClock size={16} />
            </span>
            <div>
              <strong>Up to November 2025</strong>
              <span className="muted">Live coverage of every UK company is next</span>
            </div>
          </div>
        </div>
      </section>

      <section className="how-section">
        <h2>Good to know</h2>
        <ul className="note-grid">
          {NOTES.map(([Icon, text]) => (
            <li key={text}>
              <Icon size={16} aria-hidden="true" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}