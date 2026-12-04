import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { SalesMarsMark } from "./AuthLayout";
import "../styles/salesmars.css";
import "./AdminLayout.css";

// The admin sidebar from the design. Pages without a path are not built yet.
const NAV = [["Product metrics"], ["Coupons & offers", "/app/admin/coupons"], ["Region pricing", "/app/admin/pricing"], ["Partners"], ["Plan limits"], ["Setup quotes"], ["Invoices & GST"], ["Workspaces"]];

/** Arevei admin shell: sidebar, page title and actions. Only Arevei admins see the content. */
export default function AdminLayout({ current, title, subtitle, actions, children }) {
  const { user } = useAuth();
  useEffect(() => {
    const previous = document.title;
    document.title = `SalesMars Admin — ${title}`;
    return () => { document.title = previous; };
  }, [title]);
  return <div className="sm al">
    <aside className="al-side">
      <div className="al-brand"><Link className="sm-logo" to="/app" aria-label="Back to the app"><SalesMarsMark />SalesMars</Link><span>AREVEI ADMIN</span></div>
      <nav aria-label="Admin" className="al-nav">{NAV.map(([label, to]) => (to
        ? <Link key={label} to={to} aria-current={current === label ? "page" : undefined}>{label}</Link>
        : <span key={label} aria-disabled="true" title="Not built yet">{label}</span>))}</nav>
      <Link className="al-back" to="/app">← Back to the app</Link>
    </aside>
    <div className="al-pad">
      {user?.role !== "admin" ? <p role="alert" className="sm-alert">This area is for the Arevei team only.</p> : <>
        <header className="al-head"><div><h1>{title}</h1><p>{subtitle}</p></div>{actions && <div className="al-actions">{actions}</div>}</header>
        {children}
      </>}
    </div>
  </div>;
}
