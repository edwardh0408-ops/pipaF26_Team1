import { Download, FileDown, Plus } from "lucide-react";
import { useState } from "react";
import { useCustomers } from "./customers";
import GradeBadge from "./GradeBadge";
import { formatStatus, isCompanyNumber, normaliseNumber } from "./format";
const MAX_COMPANIES = 50;
const SAMPLE_LIST = [
  "12033759", "10195922", "SC507869", "11199560", "NI656894",
  "NI667102", "SC649769", "12325682", "11837902", "11562953",
];
const PARALLEL = 4;
const SIXTY_DAY = "Offer 60-day terms";
const COUNT_LABELS = [
  ["Ask for payment upfront", "upfront"],
  ["Take a 50% deposit, 30 days on the rest", "deposit"],
  ["Offer 30-day terms", "30-day"],
  [SIXTY_DAY, "60-day"],
];
const POUNDS = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

function pounds(value) {
  return "£" + POUNDS.format(Math.round(value));
}

/**
 * PRD-15: one number per line or comma. "sc 507869" counts as one number; a line that is not
 * a number as a whole is split on spaces. Invalid text is echoed as typed, not in capitals.
 */
function parseList(text) {
  const seen = new Set();
  const valid = [];
  const invalid = [];
  const tokens = [];
  for (const piece of text.split(/[\n,;]+/)) {
    const trimmed = piece.trim();
    if (trimmed === "") continue;
    if (isCompanyNumber(trimmed)) tokens.push(trimmed);
    else tokens.push(...trimmed.split(/\s+/));
  }
  for (const raw of tokens) {
    if (isCompanyNumber(raw)) {
      const number = normaliseNumber(raw);
      if (seen.has(number)) continue;
      seen.add(number);
      valid.push(number);
    } else if (!invalid.includes(raw)) {
      invalid.push(raw);
    }
  }
  return { valid, invalid };
}

function optionCost(data, label) {
  const option = data.options.find((o) => o.option === label);
  return option ? option.expected_cost_gbp : 0;
}

function summarise(rows) {
  // PRD-13: companies that have already failed are listed separately and left out of the money figures.
  const found = rows.filter((r) => r.status === "ok").map((r) => r.data);
  const ok = found.filter((d) => d.override !== "not_trading");
  const failed = found.length - ok.length;
  const noGrade = ok.filter((d) => d.override === "never_filed").length;
  let expected = 0;
  let variance = 0;
  let cost60 = 0;
  let costRedFlag = 0;
  const counts = Object.fromEntries(COUNT_LABELS.map(([label]) => [label, 0]));
  for (const d of ok) {
    const p = d.probability;
    const owed = 2 * d.settings.monthly_order_gbp;
    expected += p * owed;
    variance += p * (1 - p) * owed * owed;
    cost60 += optionCost(d, SIXTY_DAY);
    costRedFlag += optionCost(d, d.decision);
    if (d.decision in counts) counts[d.decision] += 1;
  }
  return {
    n: ok.length,
    failed,
    noGrade,
    expected,
    badCase: expected + 1.2816 * Math.sqrt(variance),
    cost60,
    costRedFlag,
    counts,
  };
}

async function checkOne(number, settings) {
  try {
    const response = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_number: number, settings }),
    });
    if (response.status === 404) return { number, status: "not_found" };
    if (!response.ok) return { number, status: "error" };
    return { number, status: "ok", data: await response.json() };
  } catch {
    return { number, status: "error" };
  }
}

export default function BulkScreen({ settings, onSelect }) {
  const { saveMany } = useCustomers();
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [notices, setNotices] = useState([]);
  const [error, setError] = useState("");
  const [rows, setRows] = useState([]);
  const [added, setAdded] = useState(false);

  async function screen(listText = text) {
    const { valid, invalid } = parseList(listText);
    const newNotices = [];
    if (invalid.length > 0) newNotices.push(`Not recognised as company numbers: ${invalid.join(", ")}`);
    if (valid.length === 0) {
      setNotices(newNotices);
      setError("Paste at least one company number.");
      setRows([]);
      return;
    }
    if (valid.length > MAX_COMPANIES) newNotices.push(`Only the first ${MAX_COMPANIES} were checked.`);
    const numbers = valid.slice(0, MAX_COMPANIES);
    setNotices(newNotices);
    setError("");
    setRows([]);
    setAdded(false);
    setRunning(true);

    const results = new Array(numbers.length);
    let next = 0;
    let done = 0;
    setProgress(`Checked 0 of ${numbers.length}…`);
    async function worker() {
      while (next < numbers.length) {
        const index = next++;
        results[index] = await checkOne(numbers[index], settings);
        done += 1;
        setProgress(`Checked ${done} of ${numbers.length}…`);
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL, numbers.length) }, worker));

    // Already failed first, then riskiest.
    const rank = (d) => (d.override === "not_trading" ? 0 : 1);
    const ok = results
      .filter((r) => r.status === "ok")
      .sort((a, b) => rank(a.data) - rank(b.data) || b.data.probability - a.data.probability);
    setRows([...ok, ...results.filter((r) => r.status !== "ok")]);
    setProgress("");
    setRunning(false);
  }

  function trySample() {
    const sample = SAMPLE_LIST.join("\n");
    setText(sample);
    screen(sample);
  }

  function downloadCsv() {
    const quote = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["company_number", "company_name", "grade", "chance_pct", "recommended_terms", "status"].join(",")];
    for (const r of rows) {
      if (r.status === "ok") {
        const d = r.data;
        const grade = d.display_band === null ? "" : d.display_band || d.band;
        lines.push([d.company_number, d.company_name, grade, Math.round(d.probability * 100), d.decision, formatStatus(d.status_today)].map(quote).join(","));
      } else {
        lines.push([r.number, r.status === "not_found" ? "Not covered yet" : "Could not check", "", "", "", ""].map(quote).join(","));
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "redflag-screening.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function addAll() {
    saveMany(rows.filter((r) => r.status === "ok").map((r) => r.data));
    setAdded(true);
  }

  const summary = rows.length > 0 ? summarise(rows) : null;
  const saving = summary ? summary.cost60 - summary.costRedFlag : 0;
  const found = rows.filter((r) => r.status === "ok").length;

  return (
    <>
      <section className="card no-print">
        <label htmlFor="bulk-input">Company numbers, one per line or separated by commas (up to 50)</label>
        <textarea
          id="bulk-input"
          rows="5"
          placeholder={"10195922\nSC507869\n11199560"}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => screen()} disabled={running}>
            Check list
          </button>
          <button type="button" className="button" onClick={trySample} disabled={running}>
            Try a sample list
          </button>
        </div>
        <div aria-live="polite">
          {progress ? <p className="message muted">{progress}</p> : null}
          {notices.map((notice) => (
            <p key={notice} className="message muted">
              {notice}
            </p>
          ))}
          {error ? <p className="message error">{error}</p> : null}
        </div>
      </section>

      {summary ? (
        <section className="section">
          <div className="stats">
            <div className="stat">
              <span className="stat-label">Expected bad debt if everyone gets 60-day terms</span>
              <strong className="stat-value">{pounds(summary.expected)}</strong>
              <span className="muted small">Bad year (1 in 10): {pounds(summary.badCase)}</span>
            </div>
            <div className="stat">
              <span className="stat-label">{saving >= 0 ? "You save by following RedFlag" : "Extra cost of following RedFlag"}</span>
              <strong className="stat-value text-good">{pounds(Math.abs(saving))}</strong>
              <span className="muted small">
                {COUNT_LABELS.map(([label, short]) => `${summary.counts[label]} ${short}`).join(" · ")}
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">Already failed: do not trade</span>
              <strong className={summary.failed > 0 ? "stat-value text-bad" : "stat-value"}>{summary.failed}</strong>
              <span className="muted small">Left out of the money figures</span>
            </div>
          </div>
        </section>
      ) : null}

      {rows.length > 0 ? (
        <section className="section">
          <div className="section-head no-print">
            <h2>
              {found} of {rows.length} companies checked
            </h2>
            <div className="button-row">
              <button type="button" className="button button-primary" onClick={addAll} disabled={added || found === 0}>
                <Plus size={16} aria-hidden="true" /> {added ? "Added to your customers" : "Add all to my customers"}
              </button>
              <button type="button" className="button" onClick={downloadCsv}>
                <Download size={16} aria-hidden="true" /> Download CSV
              </button>
              <button type="button" className="button" onClick={() => window.print()}>
                <FileDown size={16} aria-hidden="true" /> Export PDF
              </button>
            </div>
          </div>
          <div className="table-card">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Grade</th>
                  <th>Company</th>
                  <th className="num">Chance</th>
                  <th>Recommended terms</th>
                  <th className="hide-sm">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) =>
                  r.status === "ok" ? (
                    <tr
                      key={r.number}
                      className={r.data.override === "not_trading" ? "row-attention clickable" : "clickable"}
                      onClick={() => onSelect(r.data.company_number)}
                    >
                      <td>
                        <GradeBadge grade={r.data.display_band === undefined ? r.data.band : r.data.display_band} />
                      </td>
                      <td>
                        <span className="row-link">{r.data.company_name}</span>
                        <span className="muted small block">{r.data.company_number}</span>
                      </td>
                      <td className="num">
                        {r.data.override === "not_trading" ? "—" : `${Math.round(r.data.probability * 100)}%`}
                      </td>
                      <td className={r.data.override === "not_trading" ? "text-bad strong" : undefined}>{r.data.decision}</td>
                      <td className="hide-sm">
                        <span className={r.data.status_today === "active" ? "pill pill-good" : "pill pill-bad"}>
                          {formatStatus(r.data.status_today)}
                        </span>
                      </td>
                    </tr>
                  ) : (
                    <tr key={r.number}>
                      <td>
                        <GradeBadge grade={null} />
                      </td>
                      <td>{r.number}</td>
                      <td colSpan="3" className="muted">
                        {r.status === "not_found" ? "Not covered yet" : "Could not check"}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Estimates come from a sample where failures are common, so treat money figures as an upper estimate.
          </p>
        </section>
      ) : null}
    </>
  );
}
