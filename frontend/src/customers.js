// "Your customers": companies the user has saved, kept in this browser (no login for the demo).
import { createContext, useContext } from "react";

const KEY = "redflag-customers";

export function loadCustomers() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export function saveCustomers(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Private window or storage full: the list just isn't remembered.
  }
}

/** The fields we keep from a /api/predict result. */
export function toCustomer(data) {
  return {
    company_number: data.company_number,
    company_name: data.company_name,
    status_today: data.status_today,
    band: data.band,
    monthly_order_gbp: data.settings ? data.settings.monthly_order_gbp : undefined,
    display_band: data.display_band === undefined ? data.band : data.display_band,
    override: data.override || null,
    probability: data.probability,
    decision: data.decision,
    checked_at: new Date().toISOString(),
  };
}

/** Riskiest first: already failed, then never filed, then by chance of failing. */
export function riskOrder(a, b) {
  const rank = (c) => (c.override === "not_trading" ? 0 : c.override === "never_filed" ? 1 : 2);
  return rank(a) - rank(b) || b.probability - a.probability;
}

/** Customers to look at first: already failed, never filed, or upfront payment only. */
export function needsAttention(c) {
  return c.override === "not_trading" || c.override === "never_filed" || c.decision === "Ask for payment upfront";
}

export const CustomersContext = createContext(null);

/** { customers, isSaved(number), save(data), saveMany(list), remove(number), refresh(data) } */
export function useCustomers() {
  return useContext(CustomersContext);
}
