// PRD-11: /screen — screen a customer list. Clicking a company opens /check?company=….
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import BulkScreen from "./BulkScreen";
import { SettingsStrip } from "./SettingsPanel";
import { settingsForRequest, useSettings } from "./settings";

export default function ScreenPage() {
  const { goodSettings } = useSettings();
  const navigate = useNavigate();

  useEffect(() => {
    document.title = "Screen a list · RedFlag";
  }, []);

  return (
    <>
      <h1 className="page-title">Screen a customer list</h1>
      <p className="muted">
        Paste your customers&apos; company numbers to see who is risky, what terms to offer each one, and what bad
        debt to expect across the list.
      </p>
      <SettingsStrip />
      <BulkScreen
        settings={settingsForRequest(goodSettings)}
        onSelect={(number) => navigate(`/check?company=${encodeURIComponent(number)}`)}
      />
    </>
  );
}
