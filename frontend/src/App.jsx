import { useEffect, useState } from "react";
import logo from "./assets/logo.svg";

const STATUS_CLASS = {
  active: "status-active",
  liquidation: "status-liquidation",
  dissolved: "status-dissolved",
};

function cellText(value) {
  return value == null ? "" : String(value);
}

function statusClassName(status) {
  const key = cellText(status).trim().toLowerCase();
  return STATUS_CLASS[key] || undefined;
}

export default function App() {
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [companyNumber, setCompanyNumber] = useState("");
  const [checkMessage, setCheckMessage] = useState("");
  const [checkIsError, setCheckIsError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/items")
      .then((response) => {
        if (!response.ok) {
          throw new Error("Request failed");
        }
        return response.json();
      })
      .then((data) => {
        if (!Array.isArray(data)) {
          throw new Error("Unexpected response");
        }
        if (!cancelled) {
          setItems(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("Could not load companies. Please try again later.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function runModel() {
    const number = companyNumber.trim();
    if (number === "") {
      setCheckIsError(true);
      setCheckMessage("Enter a company number.");
      return;
    }

    setCheckIsError(false);
    setCheckMessage("Running model…");

    fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_number: number }),
    })
      .then((response) => response.json().then((data) => ({ ok: response.ok, data })))
      .then((result) => {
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
        setCheckIsError(true);
        setCheckMessage("Could not run the model. Please try again later.");
      });
  }

  return (
    <>
      <header className="page-header">
        <img src={logo} alt="Company Health Tracker" width="32" height="32" />
        <h1>Company Health Tracker</h1>
      </header>
      {loadError ? (
        <p className="message error">{loadError}</p>
      ) : items === null ? (
        <p className="message">Loading…</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Company number</th>
              <th>Company</th>
              <th>Incorporated</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.company_number}>
                <td>{cellText(item.company_number)}</td>
                <td>{cellText(item.company_name)}</td>
                <td>{cellText(item.incorporated)}</td>
                <td className={statusClassName(item.status_today)}>
                  {cellText(item.status_today)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <section className="check-section">
        <h2>Check a company before offering credit</h2>
        <label htmlFor="company-number">Company number</label>{" "}
        <input
          type="text"
          id="company-number"
          placeholder="e.g. 10195922"
          value={companyNumber}
          onChange={(event) => setCompanyNumber(event.target.value)}
        />{" "}
        <button type="button" onClick={runModel}>
          Run model
        </button>
        <p className={checkIsError ? "check-result error" : "check-result"}>{checkMessage}</p>
      </section>
    </>
  );
}
