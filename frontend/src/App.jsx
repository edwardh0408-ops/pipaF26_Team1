import { useEffect, useRef, useState } from "react";
import logo from "./assets/logo.svg";
import BulkScreen from "./BulkScreen";

const COMPANY_NUMBER = /^[A-Za-z]{0,2}\d{6,8}$/;

const SETTINGS_KEY = "redflag-settings";
const DEFAULT_SETTINGS = { monthly_order_gbp: 4500, gross_margin_pct: 28, walkaway_pct: 30 };
const SETTING_FIELDS = [
  { key: "monthly_order_gbp", label: "Typical monthly order from this customer (£)", min: 100, max: 1000000, step: 100 },
  { key: "gross_margin_pct", label: "Your gross margin (%)", min: 1, max: 90, step: 1 },
  {
    key: "walkaway_pct",
    label: "Chance a good customer leaves if you ask for payment upfront (%)",
    min: 0,
    max: 100,
    step: 1,
  },
];
const THOUSANDS = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

function TrackRecord({ info }) {
  const t = info.track_record;
  return (
    <details className="track-record">
      <summary>How accurate is RedFlag?</summary>
      <p>
        We tested RedFlag on companies it had never seen: each of our {t.evaluated_companies} UK hospitality companies
        was hidden from the model in turn, five times over.
      </p>
      <ul>
        <li>
          It was right about <strong>{(t.v2_accuracy * 100).toFixed(1)}%</strong> of companies. Always offering terms
          is right about {(t.baseline_accuracy * 100).toFixed(1)}%, but only because most companies don&apos;t fail,
          and it never catches a single bad debt.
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
      </ul>
      <p className="muted small">
        Limits: trained on {info.training_companies} UK hospitality companies, mostly restaurants, so it is less
        reliable for other industries. The model should be retrained every 6–12 months as failure rates change.
      </p>
    </details>
  );
}

const GBP = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    if (saved && typeof saved === "object") {
      const settings = { ...DEFAULT_SETTINGS };
      for (const field of SETTING_FIELDS) {
        const value = saved[field.key];
        if (value === "" || typeof value === "number") {
          settings[field.key] = value;
        }
      }
      return settings;
    }
  } catch {
    // localStorage unavailable or invalid JSON: use the defaults.
  }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // localStorage unavailable (e.g. private window): settings just aren't remembered.
  }
}

function settingsForRequest(settings) {
  const out = {};
  for (const field of SETTING_FIELDS) {
    const value = settings[field.key];
    if (value !== "" && value !== null && value !== undefined && Number.isFinite(Number(value))) {
      out[field.key] = Number(value);
    }
  }
  return out;
}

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
      <section className="terms">
        <h4>Recommended terms</h4>
        <p className="recommendation">{data.decision}</p>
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
          stricter terms drive them away. Uses your numbers above.
        </p>
      </section>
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
  const [settings, setSettings] = useState(loadSettings);
  const firstSettingsRender = useRef(true);
  const shownCompany = useRef(null);
  const resultRef = useRef(null);
  const searchRequest = useRef(0);
  const predictRequest = useRef(0);
  const [modelInfo, setModelInfo] = useState(null);

  useEffect(() => {
    fetch("/api/model")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data && data.track_record) setModelInfo(data);
      })
      .catch(() => {
        // Track record unavailable: the section stays hidden.
      });
  }, []);

  useEffect(() => {
    if (card) {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [card]);

  useEffect(() => {
    saveSettings(settings);
    if (firstSettingsRender.current) {
      firstSettingsRender.current = false;
      return undefined;
    }
    const companyNumber = shownCompany.current;
    if (!companyNumber) {
      return undefined;
    }
    const timer = setTimeout(() => runModel(companyNumber), 400);
    return () => clearTimeout(timer);
  }, [settings]);

  function updateSetting(key, value) {
    setSettings((current) => ({ ...current, [key]: value === "" ? "" : Number(value) }));
  }

  function runModel(number) {
    const trimmed = String(number ?? "").trim();
    if (trimmed === "") {
      setCard(null);
      setCheckIsError(true);
      setCheckMessage("Enter a company number.");
      return;
    }

    const requestId = ++predictRequest.current;
    if (trimmed.toUpperCase() !== shownCompany.current) {
      shownCompany.current = null;
    }
    setCard(null);
    setCheckIsError(false);
    setCheckMessage("Running model…");

    fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_number: trimmed, settings: settingsForRequest(settings) }),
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
        shownCompany.current = result.data.company_number;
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
      <details className="settings">
        <summary>Your numbers (used for the recommended terms)</summary>
        {SETTING_FIELDS.map((field) => (
          <label key={field.key} htmlFor={"setting-" + field.key}>
            {field.label}
            <input
              id={"setting-" + field.key}
              type="number"
              inputMode="decimal"
              min={field.min}
              max={field.max}
              step={field.step}
              value={settings[field.key]}
              onChange={(event) => updateSetting(field.key, event.target.value)}
            />
          </label>
        ))}
        <p className="muted small">
          RedFlag weighs the chance of an unpaid bill against the profit you&apos;d lose if a good customer walks
          away, and picks the cheapest option.
        </p>
        <button type="button" onClick={() => setSettings({ ...DEFAULT_SETTINGS })}>
          Reset to defaults
        </button>
      </details>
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
      <BulkScreen settings={settingsForRequest(settings)} onSelect={chooseCompany} />
      {modelInfo ? <TrackRecord info={modelInfo} /> : null}
    </>
  );
}
