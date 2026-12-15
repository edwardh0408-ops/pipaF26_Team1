// "Your numbers": slide-out panel opened from the sidebar. Validated before use (PRD-15).
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  DEFAULT_SETTINGS,
  SETTING_FIELDS,
  assumptionLines,
  SettingsContext,
  loadSettings,
  saveSettings,
  settingErrors,
  useSettings,
} from "./settings";

const HELP = {
  monthly_order_gbp: "How much this kind of customer usually orders from you each month.",
  gross_margin_pct: "The profit you keep on each order. Used to work out what losing a customer costs you (over 12 months).",
  walkaway_pct: "If you ask a good customer to pay upfront, how likely are they to go elsewhere?",
  walkaway_30day_share_pct: "Stricter terms push more customers away. 30-day terms are milder than upfront payment: the default is a third.",
  walkaway_deposit_share_pct: "A 50% deposit is stricter than 30-day terms: the default is two thirds.",
};

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(loadSettings);
  const [goodSettings, setGoodSettings] = useState(() =>
    Object.keys(settingErrors(settings)).length === 0 ? settings : { ...DEFAULT_SETTINGS },
  );
  const errors = settingErrors(settings);

  useEffect(() => {
    saveSettings(settings);
    if (Object.keys(settingErrors(settings)).length > 0) return undefined;
    const timer = setTimeout(() => setGoodSettings(settings), 500);
    return () => clearTimeout(timer);
  }, [settings]);

  return (
    <SettingsContext.Provider value={{ settings, setSettings, goodSettings, errors }}>
      {children}
    </SettingsContext.Provider>
  );
}

export function SettingsDrawer({ open, onClose }) {
  const { settings, setSettings, errors } = useSettings();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function update(key, value) {
    setSettings((current) => ({ ...current, [key]: value === "" ? "" : Number(value) }));
  }

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-head">
          <h2 id="drawer-title">Your numbers</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <p className="muted small">
          RedFlag uses these to pick the payment terms that cost you least. Changes apply straight away.
        </p>

        {SETTING_FIELDS.map((field) => (
          <div key={field.key} className="setting-field">
            <label htmlFor={"setting-" + field.key}>{field.label}</label>
            <span className="muted small block">{HELP[field.key]}</span>
            <input
              id={"setting-" + field.key}
              type="number"
              inputMode="decimal"
              min={field.min}
              max={field.max}
              step={field.step}
              value={settings[field.key]}
              aria-invalid={errors[field.key] ? "true" : "false"}
              aria-describedby={errors[field.key] ? "setting-error-" + field.key : undefined}
              onChange={(event) => update(field.key, event.target.value)}
              autoFocus={field.key === "monthly_order_gbp"}
            />
            {errors[field.key] ? (
              <p id={"setting-error-" + field.key} className="field-error" role="alert">
                {errors[field.key]}
              </p>
            ) : null}
          </div>
        ))}

        {Object.keys(errors).length === 0 ? (
          <details className="see-why assumptions">
            <summary>What RedFlag assumes, in plain English</summary>
            <ul className="assumption-list">
              {assumptionLines(settings).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
        ) : null}

        {Object.keys(errors).length > 0 ? (
          <p className="muted small">Until this is fixed, RedFlag keeps using your last valid numbers.</p>
        ) : null}

        <div className="button-row">
          <button type="button" className="button button-primary" onClick={onClose}>
            Done
          </button>
          <button type="button" className="button" onClick={() => setSettings({ ...DEFAULT_SETTINGS })}>
            Reset to defaults
          </button>
        </div>
      </aside>
    </div>
  );
}