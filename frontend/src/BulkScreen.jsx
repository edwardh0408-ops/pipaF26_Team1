import { useState } from "react";
import { formatStatus, isCompanyNumber, normaliseNumber } from "./format";
const MAX_COMPANIES = 50;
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
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [notices, setNotices] = useState([]);
  const [error, setError] = useState("");
  const [rows, setRows] = useState([]);
  const [copied, setCopied] = useState(false);

  async function screen() {
    const { valid, invalid } = parseList(text);
    const newNotices = [];
    if (invalid.length > 0) newNotices.push(`Not recognised as company numbers: ${invalid.join(", ")}`);
    if (valid.length === 0) {
      setNotices(newNotices);
      setError("Paste at least one company number.");
      setRows([]);
      return;
    }
    if (valid.length > MAX_COMPANIES) newNotices.push(`Only the first ${MAX_COMPANIES} were screened.`);
    const numbers = valid.slice(0, MAX_COMPANIES);
    setNotices(newNotices);
    setError("");
    setRows([]);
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

    const ok = results.filter((r) => r.status === "ok").sort((a, b) => b.data.probability - a.data.probability);
    setRows([...ok, ...results.filter((r) => r.status !== "ok")]);
    setProgress("");
    setRunning(false);
  }

  async function copyTable() {
    const lines = [["company_number", "company_name", "band", "chance %", "decision", "status_today"].join("\t")];
    for (const r of rows) {
      if (r.status === "ok") {
        const d = r.data;
        lines.push([d.company_number, d.company_name, d.display_band === null ? "-" : d.display_band || d.band, Math.round(d.probability * 100), d.decision, formatStatus(d.status_today)].join("\t"));
      } else {
        lines.push([r.number, r.status === "not_found" ? "No data for this company" : "Could not check", "", "", "", ""].join("\t"));
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (e.g. insecure context): nothing to do.
    }
  }

  const summary = rows.length > 0 ? summarise(rows) : null;
  const difference = summary ? summary.cost60 - summary.costRedFlag : 0;

  return (
    <section className="bulk">
      <h2>Screen a customer list</h2>
      <label htmlFor="bulk-input">Paste company numbers, one per line or separated by commas (up to 50)</label>
      <textarea
        id="bulk-input"
        rows="5"
        placeholder={"10195922\nSC507869\n11199560"}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="button" onClick={screen} disabled={running}>
        Screen list
      </button>
      <div aria-live="polite">
        {progress ? <p className="message">{progress}</p> : null}
        {notices.map((notice) => (
          <p key={notice} className="message">
            {notice}
          </p>
        ))}
        {error ? <p className="message error">{error}</p> : null}
      </div>

      {summary ? (
        <div className="bulk-summary">
          <div>
            Expected bad debt if everyone gets 60-day terms: <strong>{pounds(summary.expected)}</strong>
          </div>
          <div>
            Bad case (1 year in 10): <strong>{pounds(summary.badCase)}</strong>
          </div>
          <div>
            Expected cost with 60-day terms for everyone: <strong>{pounds(summary.cost60)}</strong>
          </div>
          <div>
            Expected cost following RedFlag: <strong>{pounds(summary.costRedFlag)}</strong>
          </div>
          <div>
            {difference >= 0
              ? `RedFlag's terms save about ${pounds(difference)} on this list.`
              : `RedFlag's terms cost about ${pounds(-difference)} more on this list.`}
          </div>
          <div>
            {summary.n} trading companies screened:{" "}
            {COUNT_LABELS.map(([label, short]) => `${summary.counts[label]} ${short}`).join(", ")}.
            {summary.noGrade > 0 ? ` ${summary.noGrade} never filed accounts (no grade).` : ""}
          </div>
          {summary.failed > 0 ? (
            <div className="error">
              Already failed: do not trade ({summary.failed}). Left out of the figures above.
            </div>
          ) : null}
          <p className="muted small bulk-caveat">
            Estimates use RedFlag&apos;s chances, which come from a sample where failures are common. Treat them as an
            upper estimate and compare lists rather than reading them as exact.
          </p>
        </div>
      ) : null}

      {rows.length > 0 ? (
        <>
          <div style={{ overflowX: "auto" }}>
            <table className="bulk-table">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Band</th>
                  <th>Chance</th>
                  <th>Recommended terms</th>
                  <th>Status today</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) =>
                  r.status === "ok" ? (
                    <tr key={r.number}>
                      <td>
                        <button type="button" className="bulk-company" onClick={() => onSelect(r.data.company_number)}>
                          <strong>{r.data.company_name}</strong>
                          <span className="result-meta">{r.data.company_number}</span>
                        </button>
                      </td>
                      <td>
                        {r.data.display_band === null ? (
                          <span className="bulk-badge band-none" title="No grade: see the company card">
                            —
                          </span>
                        ) : (
                          <span className={"bulk-badge band-" + (r.data.display_band || r.data.band)}>
                            {r.data.display_band || r.data.band}
                          </span>
                        )}
                      </td>
                      <td>{Math.round(r.data.probability * 100)}%</td>
                      <td className={r.data.override === "not_trading" ? "error" : undefined}>{r.data.decision}</td>
                      <td>{formatStatus(r.data.status_today)}</td>
                    </tr>
                  ) : (
                    <tr key={r.number}>
                      <td>{r.number}</td>
                      <td colSpan="4" className="muted">
                        {r.status === "not_found" ? "No data for this company" : "Could not check"}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
          <button type="button" className="copy-button" onClick={copyTable}>
            {copied ? "Copied" : "Copy to clipboard"}
          </button>
        </>
      ) : null}
    </section>
  );
}
