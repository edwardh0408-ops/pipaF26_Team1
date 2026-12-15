// PRD-11: app shell — nav bar on every page, routes, footer. Flask returns index.html for any
// non-/api path, so these URLs also work on refresh in production.
import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes } from "react-router-dom";
import logo from "./assets/logo.svg";
import CheckPage from "./CheckPage";
import Home from "./Home";
import HowItWorks from "./HowItWorks";
import ScreenPage from "./ScreenPage";
import { SettingsProvider } from "./SettingsPanel";

const NAV = [
  ["/check", "Check a company"],
  ["/screen", "Screen a list"],
  ["/how-it-works", "How it works"],
];

function NavBar() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <header className="nav">
      <Link to="/" onClick={close} className="nav-brand">
        <img src={logo} alt="" width="28" height="28" />
        <span>RedFlag</span>
      </Link>
      <button
        type="button"
        className="nav-toggle"
        aria-expanded={open ? "true" : "false"}
        aria-controls="nav-links"
        onClick={() => setOpen((o) => !o)}
      >
        Menu
      </button>
      <nav id="nav-links" className={open ? "nav-links nav-open" : "nav-links"} aria-label="Main">
        {NAV.map(([to, label]) => (
          <NavLink key={to} to={to} onClick={close} className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
            {label}
          </NavLink>
        ))}
        <Link to="/check" onClick={close} className="button button-primary nav-cta">
          Check a company →
        </Link>
      </nav>
    </header>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <p>
        RedFlag · PPAI Team 1 (Kashish, Edward, Rania) ·{" "}
        <a href="https://github.com/edwardh0408-ops/pipaF26_Team1" target="_blank" rel="noopener noreferrer">
          App code
        </a>{" "}
        ·{" "}
        <a
          href="https://github.com/edwardh0408-ops/PIPAIF26_Team1_Model_v1"
          target="_blank"
          rel="noopener noreferrer"
        >
          Model code
        </a>
      </p>
      <p className="muted small">
        Data: Companies House (public records). Decision support, not financial advice.
      </p>
    </footer>
  );
}

function NotFound() {
  useEffect(() => {
    document.title = "Page not found · RedFlag";
  }, []);
  return (
    <>
      <h1 className="page-title">Page not found</h1>
      <p>
        <Link to="/">Go to the home page</Link>
      </p>
    </>
  );
}

export default function App() {
  const [modelInfo, setModelInfo] = useState(null);

  useEffect(() => {
    fetch("/api/model")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data && data.track_record) setModelInfo(data);
      })
      .catch(() => {
        // Track record unavailable: sections that use it stay hidden.
      });
  }, []);

  return (
    <SettingsProvider>
      <NavBar />
      <main className="page">
        <Routes>
          <Route path="/" element={<Home modelInfo={modelInfo} />} />
          <Route path="/check" element={<CheckPage modelInfo={modelInfo} />} />
          <Route path="/screen" element={<ScreenPage />} />
          <Route path="/how-it-works" element={<HowItWorks modelInfo={modelInfo} />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
    </SettingsProvider>
  );
}
