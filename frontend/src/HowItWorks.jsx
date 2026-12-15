// /how-it-works — plain-language explanation for suppliers. Model details live in the presentation.
import { useEffect } from "react";
import GradeBadge from "./GradeBadge";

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
      <header className="page-head">
        <h1>How RedFlag works</h1>
        <p className="muted">Everything you need to know to trust, and question, what RedFlag tells you.</p>
      </header>

      <h2>In three steps</h2>
      <ol className="steps-list">
        <li>
          <strong>Search a customer</strong> by name or Companies House number.
        </li>
        <li>
          <strong>We read its public record</strong>: how late it files accounts, its finances, director changes,
          secured loans and strike-off warnings.
        </li>
        <li>
          <strong>You get a grade and the terms to offer</strong>, with the reasons behind them.
        </li>
      </ol>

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

      <h2>How we pick the terms</h2>
      <p>
        For each option (60-day terms, 30-day terms, a 50% deposit, or payment upfront) we weigh two risks: the
        customer failing while they owe you money, and a good customer walking away because your terms are too
        strict. We recommend the option that costs you least.
      </p>
      <p>
        That depends on your business, so you can set your typical order size, your margin and how likely a good
        customer is to leave, under <strong>⚙ Your numbers</strong>.
      </p>
      <p>We never recommend 60-day terms when there&apos;s too little information, and we say &ldquo;Do not trade&rdquo; when a company has already failed.</p>

      <h2>Where the data comes from</h2>
      <p>
        Public records from <strong>Companies House</strong>, the UK register of companies. Our data currently runs
        to November 2025, and covers 228 UK restaurants, cafés, pubs and takeaways. Live coverage of every UK company
        is on our roadmap.
      </p>

      <h2>Good to know</h2>
      <ul>
        <li>RedFlag is built for hospitality businesses; it&apos;s less reliable for other industries.</li>
        <li>The % is a guide for comparing companies, not an exact prediction.</li>
        <li>Your saved customers stay in this browser only.</li>
        <li>RedFlag is decision support, not financial advice. Use it alongside your own judgement.</li>
      </ul>
    </article>
  );
}
