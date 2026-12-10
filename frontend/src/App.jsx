import { useRef, useState } from "react";
import logo from "./assets/logo.svg";

const COMPANY_NUMBER = /^[A-Za-z]{0,2}\d{6,8}$/;

export default function App() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searchMessage, setSearchMessage] = useState("");
  const [searchIsError, setSearchIsError] = useState(false);
  const [checkMessage, setCheckMessage] = useState("");
  const [checkIsError, setCheckIsError] = useState(false);
  const searchRequest = useRef(0);
  const predictRequest = useRef(0);

  function runModel(number) {
    const trimmed = String(number ?? "").trim();
    if (trimmed === "") {
      setCheckIsError(true);
      setCheckMessage("Enter a company number.");
      return;
    }

    const requestId = ++predictRequest.current;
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
        const data = result.data;
        setCheckIsError(false);
        setCheckMessage(
          `${data.company_name}: risk band ${data.band} (${Math.round(data.probability * 100)}% chance of insolvency or strike-off, data as of ${data.as_of_date}). Decision: ${data.decision}.`,
        );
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
        <img src={logo} alt="Company Health Tracker" width="32" height="32" />
        <h1>Company Health Tracker</h1>
      </header>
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
      <div className="result-area">
        {checkMessage ? (
          <p className={checkIsError ? "check-result error" : "check-result"}>{checkMessage}</p>
        ) : null}
      </div>
    </>
  );
}
