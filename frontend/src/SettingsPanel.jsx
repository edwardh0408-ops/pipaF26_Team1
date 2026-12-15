// PRD-11: settings provider, the "Using: …" strip and the editable panel.
import { useEffect, useState } from "react";
import {
  DEFAULT_SETTINGS,
  SETTING_FIELDS,
  SettingsContext,
  loadSettings,
  saveSettings,
  settingErrors,
  useSettings,
} from "./settings";

const POUNDS = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(loadSettings);
  const [goodSettings, setGoodSettings] = useState(() =>
    Object.keys(settingErrors(settings)).length === 0 ? settings : { ...DEFAULT_SETTINGS },
  );
  const errors = settingErrors(settings);

  useEffect(() => {
    saveSettings(settings);
    if (Object.keys(settingErrors(settings)).length > 0) return undefined;
    const timer = setTimeout(() => setGoodSettings(settings), 400);
    return () => clearTimeout(timer);
  }, [settings]);

  return (
    <SettingsContext.Provider value={{ settings, setSettings, goodSettings, errors }}>
      {children}
    </SettingsContext.Provider>
  );
}

function SettingsPanel() {
  const { settings, setSettings, errors } = useSettings();

  function updateSetting(key, value) {
    setSettings((current) => ({ ...current, [key]: value === "" ? "" : Number(value) }));
  }

  return (
    <div className="settings" id="settings-panel">
      {SETTING_FIELDS.map((field) => (
        <div key={field.key} className="setting-field">
          <label htmlFor={"setting-" + field.key}>
            {field.label}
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
              onChange={(event) => updateSetting(field.key, event.target.value)}
            />
          </label>
          {errors[field.key] ? (
            <p id={"setting-error-" + field.key} className="field-error" role="alert">
              {errors[field.key]}
            </p>
          ) : null}
        </div>
      ))}
      {Object.keys(errors).length > 0 ? (
        <p className="muted small">Until this is fixed, results use your last valid numbers.</p>
      ) : null}
      <p className="muted small">
        RedFlag weighs the chance of an unpaid bill against the profit you&apos;d lose if a good customer walks away,
        and picks the cheapest option.
      </p>
      <button type="button" onClick={() => setSettings({ ...DEFAULT_SETTINGS })}>
        Reset to defaults
      </button>
    </div>
  );
}

/** "Using: £4,500/month · 28% margin · 30% walk-away — Edit", opens the panel below it. */
export function SettingsStrip() {
  const { goodSettings } = useSettings();
  const [open, setOpen] = useState(false);
  return (
    <div className="settings-strip-wrap">
      <p className="settings-strip">
        <span className="muted">Using:</span> £{POUNDS.format(goodSettings.monthly_order_gbp)}/month ·{" "}
        {goodSettings.gross_margin_pct}% margin · {goodSettings.walkaway_pct}% walk-away{" "}
        <button
          type="button"
          className="link-button"
          aria-expanded={open ? "true" : "false"}
          aria-controls="settings-panel"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? "Done" : "Edit"}
        </button>
      </p>
      {open ? <SettingsPanel /> : null}
    </div>
  );
}
