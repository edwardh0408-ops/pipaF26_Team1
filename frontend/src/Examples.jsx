// PRD-16: "Try an example" chips. Each example is looked up with /api/search, so the chip shows the
// company's real name and status; an example that is not in the database is simply not shown.
// Edit EXAMPLES to change which companies appear (a company number or a unique part of the name).
import { useEffect, useState } from "react";
import { formatStatus } from "./format";

const EXAMPLES = ["12033759", "toppolis", "SC507869", "11199560"];

async function lookUp(query) {
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data) && data.length > 0 ? data[0] : null;
  } catch {
    return null;
  }
}

export default function Examples({ onSelect, title = "Try an example:" }) {
  const [companies, setCompanies] = useState([]);

  useEffect(() => {
    let cancelled = false;

    Promise.all(EXAMPLES.map(lookUp)).then((found) => {
      if (cancelled) return;
      const seen = new Set();
      setCompanies(found.filter((c) => c && !seen.has(c.company_number) && seen.add(c.company_number)));
    });

    return () => {
      cancelled = true;
    };
  }, []);

  if (companies.length === 0) return null;

  return (
    <div className="examples">
      <span className="muted small">{title}</span>
      <ul>
        {companies.map((c) => (
          <li key={c.company_number}>
            <button type="button" className="example-chip" onClick={() => onSelect(c.company_number)}>
              <span className="example-name">{c.company_name}</span>
              <span className={c.status_today === "active" ? "chip-status" : "chip-status chip-status-failed"}>
                {formatStatus(c.status_today)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}