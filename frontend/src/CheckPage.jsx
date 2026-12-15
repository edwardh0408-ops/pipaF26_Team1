// PRD-11: /check — single company search and risk card. /check?company=12033759 opens that company.
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Examples from "./Examples";
import { formatDate, formatStatus, isCompanyNumber, normaliseNumber } from "./format";
import RiskCard from "./RiskCard";
import { SettingsStrip } from "./SettingsPanel";
import { settingsForRequest, useSettings } from "./settings";

const SEARCH_DELAY_MS = 300;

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

export default function CheckPage({ modelInfo }) {
  const { goodSettings } = useSettings();
  const [searchParams, setSearchParams] = useSearchParams();
  const companyParam = searchParams.get("company") || "";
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
  const shownCompany = useRef(null);
  const resultRef = useRef(null);
  const searchRequest = useRef(0);
  const predictRequest = useRef(0);
  const lastSettings = useRef(goodSettings);
  const coverage = modelInfo
    ? `${modelInfo.training_companies} UK hospitality businesses`
    : "a sample of UK hospitality businesses";

  useEffect(() => {
    document.title = "Check a company · RedFlag";
  }, []);

  const cardNumber = card ? card.company_number : null;
  useEffect(() => {
    if (cardNumber) {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [cardNumber]);

  // Deep link: ?company=… runs the model for that company (also used by examples and the list screener).
  useEffect(() => {
    if (companyParam) runModel(companyParam, goodSettings);
  }, [companyParam]);

  // New valid numbers: re-run the shown company and keep its card on screen meanwhile.
  useEffect(() => {
    if (lastSettings.current === goodSettings) return;
    lastSettings.current = goodSettings;
    if (shownCompany.current) runModel(shownCompany.current, goodSettings, { keepCard: true });
  }, [goodSettings]);

  // PRD-15: search as you type (debounced). Company numbers wait for Enter / Search.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || isCompanyNumber(q)) {
      return undefined;
    }
    const timer = setTimeout(() => runSearch(q, { live: true }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  function openCompany(number) {
    const normalised = normaliseNumber(number);
    if (normalised === companyParam) {
      runModel(normalised, goodSettings);
    } else {
      setSearchParams({ company: normalised });
    }
  }

  function onQueryChange(value) {
    setQuery(value);
    setSearchIsError(false);
    setNoMatch("");
    const q = value.trim();
    if (q.length < 2 || isCompanyNumber(q)) {
      searchRequest.current += 1;
      setResults([]);
      setListOpen(false);
      setSearchMessage("");
    }
  }

  function runModel(number, useSettings, { keepCard = false } = {}) {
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
      openCompany(q);
      return;
    }
    if (companyParam) setSearchParams({});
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
    openCompany(companyNumber);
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
      <h1 className="page-title">Check a UK restaurant, café, pub or takeaway</h1>
      <p className="muted small coverage">
        Currently covers {coverage} from our research sample. Live coverage of all UK companies is on our roadmap.
      </p>
      <SettingsStrip />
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
    </>
  );
}
