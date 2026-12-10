import { useEffect, useRef, useState } from "react";
import logo from "./assets/logo.svg";

const COMPANY_NUMBER = /^[A-Za-z]{0,2}\d{6,8}$/;

const BANDS = {
  A: { label: "Very low risk", meaning: "Safer than 80% of the companies RedFlag has studied." },
  B: { label: "Low risk", meaning: "Safer than 60% of the companies RedFlag has studied." },
  C: { label: "Medium risk", meaning: "In the middle fifth of the companies RedFlag has studied." },
  D: { label: "High risk", meaning: "Riskier than 60% of the companies RedFlag has studied." },
  E: { label: "Very high risk", meaning: "Riskier than 80% of the companies RedFlag has studied." },
};

function RiskCard({ data }) {
  const band = BANDS[data.band] || { label: "", meaning: "" };
  const active = data.status_today === "active";
  const confidence = data.confidence;
  return (
    <article className="risk-card">
      <h3>{data.company_name}</h3>
      <p className="muted">
        {data.company_number} · Companies House status today:{" "}
        {active ? data.status_today : <strong className="status-warning">{data.status_today}</strong>} ·
        incorporated {data.incorporated}
        {active ? null : " This company is no longer trading normally."}
      </p>
      <div className="score-row">
        <div className={"band band-" + data.band}>{data.band}</div>
        <div>
          <div className="band-label">{band.label}</div>
          <div>{Math.round(data.probability * 100)}% chance this company ends in insolvency or is struck off.</div>
          <div className="muted band-meaning">{band.meaning}</div>
        </div>
      </div>
      {confidence && confidence.level === "low" ? (
        <p className="confidence-low">
          <strong>Low confidence:</strong> this score is based on very little information (
          {confidence.reasons.join("; ").toLowerCase()}). Ask for more information before offering credit.
        </p>
      ) : null}
      <section className="reasons">
        <h4>Why this score</h4>
        <p className="muted small">
          Points show how far each sign moved this company&apos;s chance away from the average company (
          {Math.round(data.average_probability * 100)}%). Signs as of {data.as_of_date}.
        </p>
        {data.reasons.raising.length === 0 && data.reasons.lowering.length === 0 ? (
          <p>No single sign moved this score much. It is close to the average company.</p>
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
        <p className="muted small">
          Some signs work differently from what you might expect. In our data, companies that got a
          strike-off warning and then caught up on filings usually kept trading, while the companies
          that went insolvent were often older, on-time filers. If a reason looks wrong to you, tell
          us.
        </p>
        <p>
          <a href={data.companies_house_url} target="_blank" rel="noopener noreferrer">
            Check the official record on Companies House ↗
          </a>
        </p>
      </section>
      <p>
        Recommendation: <strong>{data.decision}</strong>
      </p>
      <p className="muted card-footer">
        Based on Companies House records up to {data.as_of_date}. Percentages come from a sample where about a
        third of companies failed, so compare companies by band rather than reading the % as exact.
      </p>
    </article>
  );
}

export default function App() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searchMessage, setSearchMessage] = useState("");
  const [searchIsError, setSearchIsError] = useState(false);
  const [checkMessage, setCheckMessage] = useState("");
  const [checkIsError, setCheckIsError] = useState(false);
  const [card, setCard] = useState(null);
  const resultRef = useRef(null);
  const searchRequest = useRef(0);
  const predictRequest = useRef(0);

  useEffect(() => {
    if (card) {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [card]);

  function runModel(number) {
    const trimmed = String(number ?? "").trim();
    if (trimmed === "") {
      setCard(null);
      setCheckIsError(true);
      setCheckMessage("Enter a company number.");
      return;
    }

    const requestId = ++predictRequest.current;
    setCard(null);
    setCheckIsError(false);
    setCheckMessage("Running model…");

    fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_number: trimmed }),
    })
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then((result) => {
        if (requestId !== predictRequest.current) {
          return;
        }
        if (!result.ok) {
          setCheckIsError(true);
          setCheckMessage(
            result.data && result.data.error ? result.data.error : "Request failed",
          );
          return;
        }
        setCheckIsError(false);
        setCheckMessage("");
        setCard(result.data);
      })
      .catch(() => {
        if (requestId !== predictRequest.current) {
          return;
        }
        setCheckIsError(true);
        setCheckMessage("Could not run the model. Please try again later.");
      });
  }

  function onSearch(event) {
    event.preventDefault();
    const q = query.trim();
    const requestId = ++searchRequest.current;

    if (COMPANY_NUMBER.test(q)) {
      setResults([]);
      setSearchMessage("");
      setSearchIsError(false);
      runModel(q);
      return;
    }

    setSearchIsError(false);
    setSearchMessage("Searching…");
    setResults([]);

    fetch(`/api/search?q=${encodeURIComponent(q)}`)
      .then((response) =>
        response.json().then((data) => ({ ok: response.ok, status: response.status, data })),
      )
      .then((result) => {
        if (requestId !== searchRequest.current) {
          return;
        }
        if (result.status === 400) {
          setSearchIsError(true);
          setSearchMessage(
            result.data && result.data.error ? result.data.error : "Type at least 2 characters",
          );
          setResults([]);
          return;
        }
        if (!result.ok || !Array.isArray(result.data)) {
          setSearchIsError(true);
          setSearchMessage("Search failed. Please try again.");
          setResults([]);
          return;
        }
        if (result.data.length === 0) {
          setSearchIsError(false);
          setSearchMessage("No companies found. Try part of the name, or the company number.");
          setResults([]);
          return;
        }
        setSearchIsError(false);
        setSearchMessage("");
        setResults(result.data);
      })
      .catch(() => {
        if (requestId !== searchRequest.current) {
          return;
        }
        setSearchIsError(true);
        setSearchMessage("Search failed. Please try again.");
        setResults([]);
      });
  }

  function chooseCompany(companyNumber) {
    setResults([]);
    setSearchMessage("");
    setSearchIsError(false);
    runModel(companyNumber);
  }

  return (
    <>
      <header className="page-header">
        <img src={logo} alt="RedFlag" width="32" height="32" />
        <h1>RedFlag</h1>
      </header>
      <p className="tagline">Check a UK company before you give it credit.</p>
      <h2>Check a customer</h2>
      <form className="search-form" onSubmit={onSearch}>
        <label htmlFor="company-search">Company name or number</label>
        <input
          id="company-search"
          type="search"
          placeholder="e.g. pizza, or 10195922"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="submit">Search</button>
      </form>
      {searchMessage ? (
        <p className={searchIsError ? "message error" : "message"}>{searchMessage}</p>
      ) : null}
      <ul className="search-results">
        {results.map((item) => (
          <li key={item.company_number}>
            <button type="button" className="result-button" onClick={() => chooseCompany(item.company_number)}>
              <strong>{item.company_name}</strong>
              <span className="result-meta">
                {item.company_number} · {item.status_today} · incorporated {item.incorporated}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="result-area" ref={resultRef}>
        {checkMessage ? (
          <p className={checkIsError ? "check-result error" : "check-result"}>{checkMessage}</p>
        ) : null}
        {card ? <RiskCard data={card} /> : null}
      </div>
    </>
  );
}
