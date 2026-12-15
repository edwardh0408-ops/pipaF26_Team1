// PRD-11: "Your numbers" shared by every page (still saved in localStorage).
import { createContext, useContext } from "react";

const SETTINGS_KEY = "redflag-settings";
export const DEFAULT_SETTINGS = {
  monthly_order_gbp: 4500,
  gross_margin_pct: 28,
  walkaway_pct: 30,
  // PRD-18: of the customers who'd leave over upfront payment, the share who'd also leave over these terms.
  walkaway_30day_share_pct: 33.3,
  walkaway_deposit_share_pct: 66.7,
};
export const SETTING_FIELDS = [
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
  {
    key: "walkaway_30day_share_pct",
    label: "Of those, how many would also leave over 30-day terms (%)",
    min: 0,
    max: 100,
    step: 0.1,
    error: "Enter a percentage between 0 and 100.",
  },
  {
    key: "walkaway_deposit_share_pct",
    label: "Of those, how many would also leave over a 50% deposit (%)",
    min: 0,
    max: 100,
    step: 0.1,
    error: "Enter a percentage between 0 and 100.",
  },
];

/** PRD-18: every assumption behind the cost table, in plain English. */
export function assumptionLines(s) {
  const pct = (v) => `${Math.round(Number(v) * 10) / 10}%`;
  const w = Number(s.walkaway_pct);
  return [
    `This customer orders about £${Number(s.monthly_order_gbp).toLocaleString("en-GB")} a month.`,
    `Your gross margin is ${pct(s.gross_margin_pct)}. Lost profit is counted over 12 months.`,
    "If the customer fails, you lose what they owe: 2 months of orders on 60-day terms, 1 month on 30-day terms, half a month with a 50% deposit, nothing if they pay upfront.",
    `Ask for payment upfront and ${pct(w)} of good customers go elsewhere.`,
    `Ask for 30-day terms and ${pct(s.walkaway_30day_share_pct)} of those leave (${pct((w * s.walkaway_30day_share_pct) / 100)} of good customers).`,
    `Ask for a 50% deposit and ${pct(s.walkaway_deposit_share_pct)} of those leave (${pct((w * s.walkaway_deposit_share_pct) / 100)} of good customers).`,
    "60-day terms lose no customers.",
  ];
}

export function loadSettings() {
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

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // localStorage unavailable (e.g. private window): settings just aren't remembered.
  }
}

/** PRD-15: plain-English error for each invalid field, checked before calling the API. */
export function settingErrors(settings) {
  const errors = {};
  for (const field of SETTING_FIELDS) {
    const value = settings[field.key];
    const ok = typeof value === "number" && Number.isFinite(value) && value >= field.min && value <= field.max;
    if (!ok) errors[field.key] = field.error;
  }
  return errors;
}

export function settingsForRequest(settings) {
  const out = {};
  for (const field of SETTING_FIELDS) {
    out[field.key] = Number(settings[field.key]);
  }
  return out;
}

export const SettingsContext = createContext(null);

/** { settings, setSettings, goodSettings, errors } — goodSettings are the last valid numbers. */
export function useSettings() {
  return useContext(SettingsContext);
}
