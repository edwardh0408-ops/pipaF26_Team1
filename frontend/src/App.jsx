import { useEffect, useRef, useState } from "react";
import logo from "./assets/logo.svg";
import BulkScreen from "./BulkScreen";
import Examples from "./Examples";
import { formatDate, formatStatus, isCompanyNumber, normaliseNumber } from "./format";

const SETTINGS_KEY = "redflag-settings";
const DEFAULT_SETTINGS = { monthly_order_gbp: 4500, gross_margin_pct: 28, walkaway_pct: 30 };
const SETTING_FIELDS = [
  {
    key: "monthly_order_gbp",
    label: "Typical monthly order from this customer (£)",
    min: 100,
    max: 1000000,
    step: 100,
    error: "Enter an amount between £100 and £1,000,000.",
  },
  {
    key: "gross_margin_pct",
    label: "Your gross margin (%)",
    min: 1,
    max: 90,
    step: 1,
    error: "Enter a percentage between 1 and 90.",
  },
  {
    key: "walkaway_pct",
    label: "Chance a good customer leaves if you ask for payment upfront (%)",
    min: 0,
    max: 100,
    step: 1,
    error: "Enter a percentage between 0 and 100.",
  },
];
const SEARCH_DELAY_MS = 300;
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

/** PRD-15: plain-English error for each invalid field, checked before calling the API. */
function settingErrors(settings) {
  const errors = {};
  for (const field of SETTING_FIELDS) {
    const value = settings[field.key];
    const ok = typeof value === "number" && Number.isFinite(value) && value >= field.min && value <= field.max;
    if (!ok) errors[field.key] = field.error;
  }
  return errors;
}

function settingsForRequest(settings) {
  const out = {};
  for (const field of SETTING_FIELDS) {
    out[field.key] = Number(settings[field.key]);
  }
  return out;
}

/** Bold the part of the name that matches what was typed. */
function Highlight({ text, query }) {
  const q = query.trim();
  const index = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + q.length)}</mark>
      {text.slice(index + q.length)}
    </>
  );
}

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

function RiskCard({ data }) {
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
          stricter terms drive them away. Uses your numbers above.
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

export default function App() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [listOpen, setListOpen] = useState(false);
  const [searchMessage, setSearchMessage] = useState("");
  const [searchIsError, setSearchIsError] = useState(false);
  const [noMatch, setNoMatch] = useState("");
  const [checkMessage, setCheckMessage] = useState("");
  const [checkIsError, setCheckIsError] = useState(false);
  const [card, setCard] = useState(null);
  const [settings, setSettings] = useState(loadSettings);
  // PRD-15: the last settings that passed validation. Only these are sent to the API.
  const [goodSettings, setGoodSettings] = useState(() =>
    Object.keys(settingErrors(settings)).length === 0 ? settings : { ...DEFAULT_SETTINGS },
  );
  const firstSettingsRender = useRef(true);
  const shownCompany = useRef(null);
  const resultRef = useRef(null);
  const searchRequest = useRef(0);
  const predictRequest = useRef(0);
  const [modelInfo, setModelInfo] = useState(null);
  const errors = settingErrors(settings);
  const coverage = modelInfo ? `${modelInfo.training_companies} UK hospitality businesses` : "a sample of UK hospitality businesses";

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

  const cardNumber = card ? card.company_number : null;
  useEffect(() => {
    if (cardNumber) {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [cardNumber]);

  useEffect(() => {
    saveSettings(settings);
    if (firstSettingsRender.current) {
      firstSettingsRender.current = false;
      return undefined;
    }
    // Invalid numbers: show the inline error and keep the last good card on screen.
    if (Object.keys(settingErrors(settings)).length > 0) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setGoodSettings(settings);
      const companyNumber = shownCompany.current;
      if (companyNumber) runModel(companyNumber, settings, { keepCard: true });
    }, 400);
    return () => clearTimeout(timer);
  }, [settings]);

  // PRD-15: search as you type (debounced). Company numbers wait for Enter / Search.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || isCompanyNumber(q)) {
      return undefined;
    }
    const timer = setTimeout(() => runSearch(q, { live: true }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  function onQueryChange(value) {
    setQuery(value);
    setSearchIsError(false);
    setNoMatch("");
    const q = value.trim();
    if (q.length < 2 || isCompanyNumber(q)) {
      // Too short, or a company number (checked on Enter): no live list.
      searchRequest.current += 1;
      setResults([]);
      setListOpen(false);
      setSearchMessage("");
    }
  }

  function updateSetting(key, value) {
    setSettings((current) => ({ ...current, [key]: value === "" ? "" : Number(value) }));
  }

  function runModel(number, useSettings = goodSettings, { keepCard = false } = {}) {
    const companyNumber = normaliseNumber(number);
    if (companyNumber === "") {
      setCard(null);
      setCheckIsError(true);
      setCheckMessage("Enter a company number.");
      return;
    }

    const requestId = ++predictRequest.current;
    if (companyNumber !== shownCompany.current) {
      shownCompany.current = null;
    }
    if (!keepCard) setCard(null);
    setCheckIsError(false);
    setCheckMessage(keepCard ? "Updating with your new numbers…" : "Running model…");

    fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_number: companyNumber, settings: settingsForRequest(useSettings) }),
    })
      .then((response) => response.json().then((data) => ({ ok: response.ok, status: response.status, data })))
      .then((result) => {
        if (requestId !== predictRequest.current) {
          return;
        }
        if (!result.ok) {
          setCheckIsError(true);
          setCheckMessage(
            result.status === 404
              ? `We don't have company ${companyNumber} in our sample yet. RedFlag currently covers ${coverage}.`
              : "Something went wrong checking this company. Please try again.",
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

  function runSearch(q, { live = false } = {}) {
    const requestId = ++searchRequest.current;
    if (!live) {
      setSearchIsError(false);
      setSearchMessage("Searching…");
    }

    fetch(`/api/search?q=${encodeURIComponent(q)}`)
      .then((response) =>
        response.json().then((data) => ({ ok: response.ok, status: response.status, data })),
      )
      .then((result) => {
        if (requestId !== searchRequest.current) {
          return;
        }
        setActiveIndex(-1);
        if (result.status === 400) {
          setSearchIsError(true);
          setSearchMessage("Type at least 2 characters.");
          setResults([]);
          setListOpen(false);
          return;
        }
        if (!result.ok || !Array.isArray(result.data)) {
          setSearchIsError(true);
          setSearchMessage("Search failed. Please try again.");
          setResults([]);
          setListOpen(false);
          return;
        }
        if (result.data.length === 0) {
          // PRD-16: say honestly what we cover, then offer examples.
          setSearchIsError(false);
          setSearchMessage("");
          setNoMatch(q);
          setResults([]);
          setListOpen(false);
          return;
        }
        setSearchIsError(false);
        setSearchMessage("");
        setNoMatch("");
        setResults(result.data);
        setListOpen(true);
      })
      .catch(() => {
        if (requestId !== searchRequest.current) {
          return;
        }
        setSearchIsError(true);
        setSearchMessage("Search failed. Please try again.");
        setResults([]);
        setListOpen(false);
      });
  }

  function onSearch(event) {
    event.preventDefault();
    const q = query.trim();
    // PRD-15: a new search clears the old card so it never sits under "No companies found".
    predictRequest.current += 1;
    shownCompany.current = null;
    setCard(null);
    setCheckMessage("");
    setCheckIsError(false);

    setNoMatch("");
    if (isCompanyNumber(q)) {
      searchRequest.current += 1;
      setResults([]);
      setListOpen(false);
      setSearchMessage("");
      setSearchIsError(false);
      runModel(q);
      return;
    }
    if (q.length < 2) {
      searchRequest.current += 1;
      setResults([]);
      setListOpen(false);
      setSearchIsError(true);
      setSearchMessage("Type at least 2 characters.");
      return;
    }
    runSearch(q);
  }

  function chooseCompany(companyNumber) {
    searchRequest.current += 1;
    setNoMatch("");
    setResults([]);
    setListOpen(false);
    setActiveIndex(-1);
    setSearchMessage("");
    setSearchIsError(false);
    runModel(companyNumber);
  }

  function onSearchKeyDown(event) {
    if (!listOpen || results.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      chooseCompany(results[activeIndex].company_number);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setListOpen(false);
      setActiveIndex(-1);
    }
  }

  const showList = listOpen && results.length > 0;

  return (
    <>
      <header className="page-header">
        <img src={logo} alt="RedFlag" width="32" height="32" />
        <h1>RedFlag</h1>
      </header>
      <p className="tagline">Check a UK restaurant, café, pub or takeaway before you give it credit.</p>
      <h2>Check a UK restaurant, café, pub or takeaway</h2>
      <p className="muted small coverage">
        Currently covers {coverage} from our research sample. Live coverage of all UK companies is on our roadmap.
      </p>
      <details className="settings">
        <summary>Your numbers (used for the recommended terms)</summary>
        {SETTING_FIELDS.map((field) => (
          <div key={field.key} className="setting-field">
            <label htmlFor={"setting-" + field.key}>
              {field.label}
              <input
                id={"setting-" + field.key}
                type="number"
                inputMode="decimal"
                min={field.min}
                max={field.max}
                step={field.step}
                value={settings[field.key]}
                aria-invalid={errors[field.key] ? "true" : "false"}
                aria-describedby={errors[field.key] ? "setting-error-" + field.key : undefined}
                onChange={(event) => updateSetting(field.key, event.target.value)}
              />
            </label>
            {errors[field.key] ? (
              <p id={"setting-error-" + field.key} className="field-error" role="alert">
                {errors[field.key]}
              </p>
            ) : null}
          </div>
        ))}
        {Object.keys(errors).length > 0 ? (
          <p className="muted small">Until this is fixed, results use your last valid numbers.</p>
        ) : null}
        <p className="muted small">
          RedFlag weighs the chance of an unpaid bill against the profit you&apos;d lose if a good customer walks
          away, and picks the cheapest option.
        </p>
        <button type="button" onClick={() => setSettings({ ...DEFAULT_SETTINGS })}>
          Reset to defaults
        </button>
      </details>
      <form className="search-form" onSubmit={onSearch} role="search">
        <label htmlFor="company-search">Company name or number</label>
        <div className="search-row">
          <input
            id="company-search"
            type="search"
            placeholder="e.g. pizza, or 10195922"
            autoComplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showList ? "true" : "false"}
            aria-controls="search-results"
            aria-activedescendant={showList && activeIndex >= 0 ? "search-option-" + activeIndex : undefined}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={onSearchKeyDown}
            onFocus={() => results.length > 0 && setListOpen(true)}
            onBlur={() => setListOpen(false)}
          />
          <button type="submit">Search</button>
        </div>
      </form>
      <div aria-live="polite">
        {searchMessage ? (
          <p className={searchIsError ? "message error" : "message"}>{searchMessage}</p>
        ) : null}
        {noMatch ? (
          <p className="message">
            We don&apos;t have &ldquo;{noMatch}&rdquo; in our sample yet. RedFlag currently covers {coverage}.
          </p>
        ) : null}
      </div>
      {!card ? (
        <Examples onSelect={chooseCompany} title={noMatch ? "Try one of these:" : "Try an example:"} />
      ) : null}
      {showList ? (
        <ul className="search-results" id="search-results" role="listbox" aria-label="Matching companies">
          {results.map((item, index) => (
            <li
              key={item.company_number}
              id={"search-option-" + index}
              role="option"
              aria-selected={index === activeIndex}
            >
              <button
                type="button"
                tabIndex={-1}
                className={index === activeIndex ? "result-button active" : "result-button"}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => chooseCompany(item.company_number)}
              >
                <strong>
                  <Highlight text={item.company_name} query={query} />
                </strong>
                <span className="result-meta">
                  {item.company_number} · {formatStatus(item.status_today)} · incorporated{" "}
                  {formatDate(item.incorporated)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="result-area" ref={resultRef}>
        <div aria-live="polite">
          {checkMessage ? (
            <p className={checkIsError ? "check-result error" : "check-result"}>{checkMessage}</p>
          ) : null}
        </div>
        {card ? <RiskCard data={card} /> : null}
      </div>
      <BulkScreen settings={settingsForRequest(goodSettings)} onSelect={chooseCompany} />
      {modelInfo ? <TrackRecord info={modelInfo} /> : null}
    </>
  );
}
