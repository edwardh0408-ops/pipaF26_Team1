// PRD-15: shared helpers for company numbers, dates and Companies House statuses.

const COMPANY_NUMBER = /^[A-Z]{0,2}\d{6,8}$/;

/** "sc 507869" -> "SC507869"; "1234567" -> "01234567" (Companies House numbers are 8 characters). */
export function normaliseNumber(raw) {
  const compact = String(raw ?? "").replace(/\s+/g, "").toUpperCase();
  return /^\d{7}$/.test(compact) ? "0" + compact : compact;
}

/** True when the text (after normalising) looks like a company number. */
export function isCompanyNumber(raw) {
  return COMPANY_NUMBER.test(normaliseNumber(raw));
}

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "2025-11-18" -> "18 Nov 2025". Anything else is returned unchanged. */
export function formatDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value ?? "";
  const date = new Date(value + "T00:00:00Z");
  return Number.isNaN(date.getTime()) ? value : DATE.format(date);
}

const STATUS_NAMES = {
  active: "Active",
  dissolved: "Dissolved",
  liquidation: "In liquidation",
  administration: "In administration",
  receivership: "In receivership",
  "insolvency-proceedings": "Insolvency proceedings",
  "voluntary-arrangement": "Voluntary arrangement",
  "converted-closed": "Converted or closed",
  open: "Open",
  closed: "Closed",
};

/** "liquidation" -> "In liquidation"; unknown values are de-hyphenated and capitalised. */
export function formatStatus(value) {
  if (!value) return "Unknown";
  if (STATUS_NAMES[value]) return STATUS_NAMES[value];
  const text = String(value).replace(/-/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
