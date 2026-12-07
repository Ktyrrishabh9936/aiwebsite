import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import api, { formatError } from "../lib/api";
import { SalesMarsMark } from "./AuthLayout";
import "../styles/salesmars.css";
import "./AdminLayout.css";

// The admin sidebar from the design.
const NAV = [["Product metrics", "/app/admin/metrics"], ["Coupons & offers", "/app/admin/coupons"], ["Region pricing", "/app/admin/pricing"], ["Partners", "/app/admin/partners"],
  ["Plan limits", "/app/admin/plan-limits"], ["Setup quotes", "/app/admin/setup-quotes"], ["Invoices & GST", "/app/admin/invoices"], ["Workspaces", "/app/admin/workspaces"]];

/** Loads one admin endpoint for Arevei admins only. Returns [data, error, setData]. */
export function useAdminData(url, params) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const key = JSON.stringify(params || {});
  const isAdmin = user?.role === "admin";
  useEffect(() => {
    if (!isAdmin) return undefined;
    let live = true;
    setError("");
    api.get(url, { params: JSON.parse(key) }).then((r) => { if (live) setData(r.data); }).catch((e) => { if (live) setError(formatError(e.response?.data?.detail || e.message)); });
    return () => { live = false; };
  }, [isAdmin, url, key]);
  return [data, error, setData];
}

/** Amounts per currency ({ INR: 5000, USD: 99 }) as one line of text. */
export const sums = (byCurrency) => Object.entries(byCurrency || {}).map(([currency, value]) => new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(value)).join(" · ") || "—";
export const shortDay = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

/** Arevei admin shell: sidebar, page title and actions. Only Arevei admins see the content. */
export default function AdminLayout({ current, title, subtitle, actions, children }) {
  const { user } = useAuth();
  const name = typeof title === "string" ? title : current;
  useEffect(() => {
    const previous = document.title;
    document.title = `SalesMars Admin — ${name}`;
    return () => { document.title = previous; };
  }, [name]);
  return <div className="sm al">
    <aside className="al-side">
      <div className="al-brand"><Link className="sm-logo" to="/app" aria-label="Back to the app"><SalesMarsMark />SalesMars</Link><span>AREVEI ADMIN</span></div>
      <nav aria-label="Admin" className="al-nav">{NAV.map(([label, to]) => <Link key={label} to={to} aria-current={current === label ? "page" : undefined}>{label}</Link>)}</nav>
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
