// Company search with live suggestions (↑/↓/Enter/Esc). Choosing a company opens /company/<number>.
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Examples from "./Examples";
import { formatDate, formatStatus, isCompanyNumber, normaliseNumber } from "./format";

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

export default function SearchBox({ large = false, showExamples = false }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [noMatch, setNoMatch] = useState("");
  const request = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || isCompanyNumber(q)) return undefined;
    const timer = setTimeout(() => runSearch(q, true), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  function openCompany(number) {
    request.current += 1;
    setOpen(false);
    setResults([]);
    setActiveIndex(-1);
    setMessage("");
    setNoMatch("");
    navigate(`/company/${encodeURIComponent(normaliseNumber(number))}`);
  }

  function onChange(value) {
    setQuery(value);
    setMessage("");
    setNoMatch("");
    const q = value.trim();
    if (q.length < 2 || isCompanyNumber(q)) {
      request.current += 1;
      setResults([]);
      setOpen(false);
    }
  }

  function runSearch(q, live) {
    const id = ++request.current;
    if (!live) setMessage("Searching…");
    fetch(`/api/search?q=${encodeURIComponent(q)}`)
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then(({ ok, data }) => {
        if (id !== request.current) return;
        setActiveIndex(-1);
        setMessage("");
        if (!ok || !Array.isArray(data)) {
          setMessage("Search isn't working right now. Please try again.");
          setResults([]);
          setOpen(false);
          return;
        }
        if (data.length === 0) {
          setNoMatch(q);
          setResults([]);
          setOpen(false);
          return;
        }
        setNoMatch("");
        setResults(data);
        setOpen(true);
      })
      .catch(() => {
        if (id !== request.current) return;
        setMessage("Search isn't working right now. Please try again.");
        setOpen(false);
      });
  }

  function onSubmit(event) {
    event.preventDefault();
    const q = query.trim();
    if (isCompanyNumber(q)) {
      openCompany(q);
      return;
    }
    if (open && activeIndex >= 0) {
      openCompany(results[activeIndex].company_number);
      return;
    }
    if (q.length < 2) {
      setMessage("Type at least 2 letters of the name, or the company number.");
      return;
    }
    runSearch(q, false);
  }

  function onKeyDown(event) {
    if (!open || results.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  const showList = open && results.length > 0;

  return (
    <div className={large ? "searchbox searchbox-large" : "searchbox"}>
      <form onSubmit={onSubmit} role="search">
        <label htmlFor={large ? "search-main" : "search-top"} className="visually-hidden">
          Search a company by name or number
        </label>
        <div className="searchbox-field">
          <Search size={large ? 22 : 18} aria-hidden="true" className="searchbox-icon" />
          <input
            id={large ? "search-main" : "search-top"}
            type="search"
            placeholder={large ? "Search a restaurant, café, pub or takeaway, by name or number" : "Search another company"}
            autoComplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showList ? "true" : "false"}
            aria-controls="search-results"
            aria-activedescendant={showList && activeIndex >= 0 ? "search-option-" + activeIndex : undefined}
            value={query}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => results.length > 0 && setOpen(true)}
            onBlur={() => setOpen(false)}
          />
          <button type="submit" className="button button-primary">
            Check
          </button>
        </div>
      </form>
      {showList ? (
        <ul className="search-results" id="search-results" role="listbox" aria-label="Matching companies">
          {results.map((item, index) => (
            <li key={item.company_number} id={"search-option-" + index} role="option" aria-selected={index === activeIndex}>
              <button
                type="button"
                tabIndex={-1}
                className={index === activeIndex ? "result-button active" : "result-button"}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => openCompany(item.company_number)}
              >
                <strong>
                  <Highlight text={item.company_name} query={query} />
                </strong>
                <span className="result-meta">
                  {item.company_number} · {formatStatus(item.status_today)} · since {formatDate(item.incorporated)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div aria-live="polite">
        {message ? <p className="message muted">{message}</p> : null}
        {noMatch ? (
          <p className="message">
            We don&apos;t have &ldquo;{noMatch}&rdquo; yet. RedFlag currently covers 228 UK restaurants, cafés, pubs
            and takeaways.
          </p>
        ) : null}
      </div>
      {showExamples || noMatch ? (
        <Examples onSelect={openCompany} title={noMatch ? "Try one of these:" : "Or try an example:"} />
      ) : null}
    </div>
  );
}
