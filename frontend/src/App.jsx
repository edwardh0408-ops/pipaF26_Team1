// App shell: left sidebar on every page, routes, and "Your numbers" drawer.
import { BookOpen, LayoutDashboard, ListChecks, Menu, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useSearchParams } from "react-router-dom";
import logo from "./assets/logo.svg";
import CompanyPage from "./CompanyPage";
import CustomersProvider from "./CustomersProvider";
import Dashboard from "./Dashboard";
import HowItWorks from "./HowItWorks";
import ScreenPage from "./ScreenPage";
import { SettingsDrawer, SettingsProvider } from "./SettingsPanel";
import { useSettings } from "./settings";

const NAV = [
  ["/", "Dashboard", LayoutDashboard],
  ["/screen", "Screen a list", ListChecks],
  ["/how-it-works", "How it works", BookOpen],
];
const POUNDS = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

function NavItems({ items, onClick }) {
  return items.map(([to, label, Icon]) => (
    <NavLink
      key={to}
      to={to}
      end={to === "/"}
      onClick={onClick}
      className={({ isActive }) => (isActive ? "side-link active" : "side-link")}
    >
      <Icon size={16} aria-hidden="true" />
      {label}
    </NavLink>
  ));
}

function Sidebar({ onOpenSettings }) {
  const [open, setOpen] = useState(false);
  const { goodSettings } = useSettings();
  const close = () => setOpen(false);

  return (
    <aside className={open ? "sidebar sidebar-open" : "sidebar"}>
      <div className="sidebar-top">
        <Link to="/" className="brand" onClick={close}>
          <img src={logo} alt="" width="28" height="28" />
          <span>RedFlag</span>
        </Link>
        <button
          type="button"
          className="menu-toggle"
          aria-expanded={open ? "true" : "false"}
          aria-controls="sidebar-nav"
          onClick={() => setOpen((current) => !current)}
        >
          <Menu size={18} aria-hidden="true" />
          <span className="visually-hidden">Menu</span>
        </button>
      </div>

      <nav id="sidebar-nav" className="sidebar-nav" aria-label="Main">
        <div className="nav-group">
          <p className="nav-label">Check</p>
          <NavItems items={NAV.slice(0, 2)} onClick={close} />
        </div>

        <div className="nav-group">
          <p className="nav-label">Learn</p>
          <NavItems items={NAV.slice(2)} onClick={close} />
        </div>

        <button
          type="button"
          className="side-link side-settings"
          onClick={() => {
            close();
            onOpenSettings();
          }}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span>
            Your numbers
            <span className="side-sub">
              £{POUNDS.format(goodSettings.monthly_order_gbp)}/mo · {goodSettings.gross_margin_pct}% margin
            </span>
          </span>
        </button>

        <p className="sidebar-foot">Data: Companies House. Decision support, not financial advice.</p>
      </nav>
    </aside>
  );
}

/** Old links like /check?company=123 still work. */
function LegacyCheck() {
  const [params] = useSearchParams();
  const company = params.get("company");
  return <Navigate to={company ? `/company/${encodeURIComponent(company)}` : "/"} replace />;
}

function NotFound() {
  useEffect(() => {
    document.title = "Page not found · RedFlag";
  }, []);

  return (
    <div className="empty-state">
      <p>
        <strong>Page not found.</strong>
      </p>
      <Link to="/" className="button">
        Go to the dashboard
      </Link>
    </div>
  );
}

function Shell() {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="shell">
      <Sidebar onOpenSettings={() => setSettingsOpen(true)} />
      <main className="main">
        <div className="main-panel">
          <header className="app-topbar">
            <span className="topbar-title">Credit workspace</span>
            <Link to="/" className="button button-primary app-check-button">
              Check a company
            </Link>
          </header>

          <div className="main-inner">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/company/:number" element={<CompanyPage />} />
              <Route path="/screen" element={<ScreenPage />} />
              <Route path="/how-it-works" element={<HowItWorks />} />
              <Route path="/check" element={<LegacyCheck />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </div>
        </div>
      </main>
      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <SettingsProvider>
      <CustomersProvider>
        <Shell />
      </CustomersProvider>
    </SettingsProvider>
  );
}