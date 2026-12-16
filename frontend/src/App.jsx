// App shell: left sidebar on every page, routes, and "Your numbers" drawer.
import { BookOpen, LayoutDashboard, ListChecks, Menu, SlidersHorizontal, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useSearchParams } from "react-router-dom";
import CompanyPage from "./CompanyPage";
import CustomersPage from "./CustomersPage";
import CustomersProvider from "./CustomersProvider";
import { useCustomers } from "./customers";
import Dashboard from "./Dashboard";
import HowItWorks from "./HowItWorks";
import ScreenPage from "./ScreenPage";
import { SettingsDrawer, SettingsProvider } from "./SettingsPanel";
import { useSettings } from "./settings";

const NAV = [
  ["/", "Dashboard", LayoutDashboard],
  ["/screen", "Screen a list", ListChecks],
  ["/customers", "All customers", Users],
  ["/how-it-works", "How it works", BookOpen],
];
const POUNDS = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

function NavItems({ items, onClick, badges = {} }) {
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
      {badges[to] ? <span className="nav-badge">{badges[to]}</span> : null}
    </NavLink>
  ));
}

function Sidebar({ onOpenSettings }) {
  const [open, setOpen] = useState(false);
  const { goodSettings } = useSettings();
  const { customers } = useCustomers();
  const close = () => setOpen(false);

  return (
    <aside className={open ? "sidebar sidebar-open" : "sidebar"}>
      <div className="sidebar-top">
        <Link to="/" className="brand" onClick={close}>
          <svg className="brand-logo" viewBox="0 0 40 40" aria-hidden="true">
            <path
              d="M20 2.5l14.5 5.2v11.1c0 9.3-6.2 15.6-14.5 18.7C11.7 34.4 5.5 28.1 5.5 18.8V7.7z"
              fill="#e5484d"
            />
            <path d="M15 29V11.5" stroke="#18181b" strokeWidth="2.8" strokeLinecap="round" />
            <path d="M16 12h11l-3 4.3 3 4.3H16z" fill="#fff" />
          </svg>
          <span className="brand-text">
            RedFlag
            <span className="brand-tag">Credit checks for hospitality</span>
          </span>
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
          <p className="nav-label">My customers</p>
          <NavItems items={NAV.slice(2, 3)} onClick={close} badges={{ "/customers": customers.length }} />
        </div>

        <div className="nav-group">
          <p className="nav-label">Learn</p>
          <NavItems items={NAV.slice(3)} onClick={close} />
        </div>

        <button
          type="button"
          className="side-link side-settings"
          onClick={() => {
            close();
            onOpenSettings();
          }}
        >
          <span className="side-settings-icon" aria-hidden="true">
            <SlidersHorizontal size={15} />
          </span>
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

function pageTitle(pathname) {
  if (pathname === "/") return "Dashboard";
  if (pathname.startsWith("/screen")) return "Screen a list";
  if (pathname.startsWith("/customers")) return "All customers";
  if (pathname.startsWith("/how-it-works")) return "How it works";
  if (pathname.startsWith("/company")) return "Company check";
  return "RedFlag";
}

function Shell() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { pathname } = useLocation();

  return (
    <div className="shell">
      <Sidebar onOpenSettings={() => setSettingsOpen(true)} />
      <main className="main">
        <div className="main-panel">
          <header className="app-topbar">
            <span className="topbar-title">{pageTitle(pathname)}</span>
            <span className="topbar-note">Companies House data · 8,777 UK hospitality businesses</span>
          </header>

          <div className="main-inner">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/company/:number" element={<CompanyPage />} />
              <Route path="/screen" element={<ScreenPage />} />
              <Route path="/customers" element={<CustomersPage />} />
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