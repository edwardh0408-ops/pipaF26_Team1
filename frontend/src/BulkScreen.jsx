import { Download, FileDown, Plus, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useCustomers } from "./customers";
import GradeBadge from "./GradeBadge";
import { formatStatus, isCompanyNumber, normaliseNumber } from "./format";

const MAX_COMPANIES = 200; // PRD-17: one /api/predict_batch request
const SAMPLE_LIST = [
  "04390457", "04204789", "04412972", "04502475", "05251111",
  "05256814", "04027065", "SC507869", "03906682", "00693279",
];
const GRADES = ["A", "B", "C", "D", "E"];
const FILTERS = [
  ["all", "All"],
  ["attention", "Need attention"],
  ["ok", "OK for credit terms"],
];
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

/** PRD-17: read a CSV with a company_number column (or numbers in the first column)
 * and an optional monthly_order_gbp column. Returns { text, orders }. */
function parseCsv(content) {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return { text: "", orders: {} };
  const split = (line) => line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
  const header = split(lines[0]).map((h) => h.toLowerCase());
  const hasHeader = !isCompanyNumber(header[0] || "");
  let numberCol = hasHeader ? header.findIndex((h) => h.includes("company") && h.includes("number")) : 0;
  if (numberCol < 0) numberCol = 0;
  const orderCol = hasHeader ? header.findIndex((h) => h.includes("monthly") || h.includes("order")) : -1;
  const numbers = [];
  const orders = {};
  for (const line of hasHeader ? lines.slice(1) : lines) {
    const cells = split(line);
    const raw = cells[numberCol] || "";
    if (!raw) continue;
    numbers.push(raw);
    const order = orderCol >= 0 ? Number(String(cells[orderCol] || "").replace(/[£,\s]/g, "")) : NaN;
    if (isCompanyNumber(raw) && Number.isFinite(order) && order >= 100 && order <= 1000000) {
      orders[normaliseNumber(raw)] = order;
    }
  }
  return { text: numbers.join("\n"), orders };
}

async function checkBatch(numbers, settings, orders) {
  const companies = numbers.map((n) => (orders[n] ? { company_number: n, monthly_order_gbp: orders[n] } : n));
  const response = await fetch("/api/predict_batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ companies, settings }),
  });
  if (!response.ok) throw new Error("batch failed");
  const body = await response.json();
  const byNumber = Object.fromEntries(body.results.map((d) => [d.company_number, d]));
  return numbers.map((number) =>
    byNumber[number] ? { number, status: "ok", data: byNumber[number] } : { number, status: "not_found" },
  );
}

function needsAttention(d) {
  return d.override === "not_trading" || d.override === "never_filed" || d.decision === "Ask for payment upfront";
}

/** PRD-17: how the list splits by grade, as one stacked bar with a labelled legend. */
function GradeMix({ rows }) {
  const found = rows.filter((r) => r.status === "ok").map((r) => r.data);
  if (found.length === 0) return null;
  const groups = [
    ...GRADES.map((g) => ({ key: g, label: `Grade ${g}`, cls: `band-${g}`, n: found.filter((d) => d.display_band === g).length })),
    {
      key: "none",
      label: "No grade (too little data)",
      cls: "band-none",
      n: found.filter((d) => d.display_band === null && d.override !== "not_trading").length,
    },
    { key: "failed", label: "Already failed", cls: "mix-failed", n: found.filter((d) => d.override === "not_trading").length },
  ].filter((g) => g.n > 0);

  return (
    <section className="card grade-mix">
      <h2 className="grade-mix-title">How your list splits</h2>
      <div className="mix-bar" role="img" aria-label={groups.map((g) => `${g.label}: ${g.n}`).join(", ")}>
        {groups.map((g) => (
          <div
            key={g.key}
            className={`mix-seg ${g.cls}`}
            style={{ flexGrow: g.n }}
            title={`${g.label}: ${g.n} of ${found.length}`}
          >
            {g.n / found.length >= 0.08 ? (g.key.length === 1 ? g.key : g.n) : ""}
          </div>
        ))}
      </div>
      <ul className="mix-legend">
        {groups.map((g) => (
          <li key={g.key}>
            <span className={`mix-swatch ${g.cls}`} aria-hidden="true" />
            {g.label} <strong>{g.n}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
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
  const [orders, setOrders] = useState({});
  const [filter, setFilter] = useState("all");
  const fileInput = useRef(null);

  async function screen(listText = text, orderSizes = orders) {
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

    setFilter("all");
    setProgress(`Checking ${numbers.length} ${numbers.length === 1 ? "company" : "companies"}…`);

    let results;
    try {
      results = await checkBatch(numbers, settings, orderSizes);
    } catch {
      setError("Couldn't check the list right now. Please try again in a moment.");
      setProgress("");
      setRunning(false);
      return;
    }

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
    setOrders({});
    screen(sample, {});
  }

  function uploadCsv(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsv(String(reader.result || ""));
      setText(parsed.text);
      setOrders(parsed.orders);
      screen(parsed.text, parsed.orders);
    };
    reader.readAsText(file);
  }

  function downloadCsv() {
    const quote = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["company_number", "company_name", "grade", "chance_pct", "recommended_terms", "monthly_order_gbp", "status"].join(",")];

    for (const r of rows) {
      if (r.status === "ok") {
        const d = r.data;
        const grade = d.display_band === null ? "" : d.display_band || d.band;
        lines.push(
          [d.company_number, d.company_name, grade, Math.round(d.probability * 100), d.decision, d.settings.monthly_order_gbp, formatStatus(d.status_today)]
            .map(quote)
            .join(","),
        );
      } else {
        lines.push(
          [r.number, r.status === "not_found" ? "Not covered yet" : "Could not check", "", "", "", "", ""]
            .map(quote)
            .join(","),
        );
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
  const hasOrders = Object.keys(orders).length > 0;
  const visible = rows.filter((r) => {
    if (filter === "all") return true;
    if (r.status !== "ok") return false;
    return filter === "attention" ? needsAttention(r.data) : !needsAttention(r.data);
  });

  return (
    <>
      <section className="card bulk-input-card no-print">
        <label htmlFor="bulk-input">Company numbers, one per line or separated by commas (up to 200)</label>
        <textarea
          id="bulk-input"
          rows="5"
          placeholder={"10195922\nSC507869\n11199560"}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (Object.keys(orders).length > 0) setOrders({});
          }}
        />
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={() => screen()} disabled={running}>
            Check list
          </button>
          <button type="button" className="button" onClick={trySample} disabled={running}>
            Try a sample list
          </button>
          <button type="button" className="button" onClick={() => fileInput.current?.click()} disabled={running}>
            <Upload size={16} aria-hidden="true" /> Upload CSV
          </button>
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={uploadCsv} />
        </div>
        <p className="muted small">
          CSV: a <code>company_number</code> column, and optionally <code>monthly_order_gbp</code> so each customer
          uses its own order size.
        </p>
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
              <span className="stat-label">
                {saving >= 0 ? "You save by following RedFlag" : "Extra cost of following RedFlag"}
              </span>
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

      {rows.length > 0 ? <GradeMix rows={rows} /> : null}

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
          <div className="filter-row no-print" role="group" aria-label="Show">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? "filter-chip active" : "filter-chip"}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="table-card">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Grade</th>
                  <th>Company</th>
                  <th className="num">Chance</th>
                  {hasOrders ? <th className="num hide-sm">Monthly order</th> : null}
                  <th>Recommended terms</th>
                  <th className="hide-sm">Status</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) =>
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
                      {hasOrders ? (
                        <td className="num hide-sm">{pounds(r.data.settings.monthly_order_gbp)}</td>
                      ) : null}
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
                      <td colSpan={hasOrders ? 4 : 3} className="muted">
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