// /screen — check a whole customer list at once.
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import BulkScreen from "./BulkScreen";
import { PrintHeader } from "./CompanyPage";
import { settingsForRequest, useSettings } from "./settings";

export default function ScreenPage() {
  const { goodSettings } = useSettings();
  const navigate = useNavigate();

  useEffect(() => {
    document.title = "Screen a list · RedFlag";
  }, []);

  return (
    <>
      <header className="page-head">
        <h1>Screen a customer list</h1>
        <p className="muted">
          Paste your customers&apos; company numbers to see who is risky, what terms to offer each one, and what bad
          debt to expect.
        </p>
      </header>
      <PrintHeader />
      <BulkScreen
        settings={settingsForRequest(goodSettings)}
        onSelect={(number) => navigate(`/company/${encodeURIComponent(number)}`)}
      />
    </>
  );
}
