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
        <div className="page-eyebrow">PORTFOLIO SCREENING</div>
        <h1>Screen a customer list</h1>
        <p className="muted">
          Paste your customers&apos; company numbers to see who is risky, what terms to offer each one, and what bad
          debt to expect.
        </p>
      </header>
      <PrintHeader />
      <div className="screen-layout">
        <div className="screen-main">
          <BulkScreen
            settings={settingsForRequest(goodSettings)}
            onSelect={(number) => navigate(`/company/${encodeURIComponent(number)}`)}
          />
        </div>
        <aside className="screen-guide">
          <div className="guide-kicker">QUICK GUIDE</div>
          <h2>Screen your list in three steps</h2>
          <ol>
            <li>
              <div>
                <strong>Paste company numbers</strong>
                One number per line or separate them with commas.
              </div>
            </li>
            <li>
              <div>
                <strong>Review the results</strong>
                The riskiest companies appear first.
              </div>
            </li>
            <li>
              <div>
                <strong>Save or export</strong>
                Add the companies to your dashboard or download a report.
              </div>
            </li>
          </ol>
          <div className="screen-guide-note">RedFlag checks up to 200 companies at once. You can also upload a CSV.</div>
        </aside>
      </div>
    </>
  );
}