import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import AdminLayout, { shortDay, useAdminData } from "../components/AdminLayout";
import "../styles/salesmars.css";
import "./AdminCoupons.css";
import "./AdminPricing.css";
import "./AdminMetrics.css";

const COMPANY = { agency: "Agency", real_estate: "Real estate", other: "Other" };

export default function AdminWorkspaces() {
  const [data, error] = useAdminData("/admin/workspaces");
  const [search, setSearch] = useState("");
  const [plan, setPlan] = useState("");
  const [hideTeam, setHideTeam] = useState(true);
  const needle = search.trim().toLowerCase();
  const list = (data?.workspaces || []).filter((row) => (!hideTeam || !row.team) && (!plan || row.plan === plan)
    && (!needle || [row.name, row.owner_name, row.owner_email].some((text) => String(text).toLowerCase().includes(needle))));

  return <AdminLayout current="Workspaces" title="Workspaces" subtitle="Every customer workspace, its owner, plan and how much it is used.">
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!data && !error && <p className="ad-info"><Loader2 size={16} className="sm-spin" /> Loading workspaces…</p>}
    {data && <>
      <div className="ac-stats"><div><p>Workspaces</p><p>{data.totals.workspaces}</p></div><div><p>Customer workspaces</p><p>{data.totals.customers}</p></div>
        <div><p>Paying accounts</p><p>{data.totals.paying_accounts}</p></div><div><p>Active in the last 30 days</p><p>{data.totals.active_30_days}</p></div></div>
      <div className="ax-bar"><div><input className="sm-input ax-search" type="search" aria-label="Search workspaces" placeholder="Search workspace, owner or email" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
        <div><select className="ax-tab" aria-label="Plan" value={plan} onChange={(event) => setPlan(event.target.value)}><option value="">Plan: All</option><option value="free">Plan: Free</option><option value="growth">Plan: Growth</option><option value="growth_pro">Plan: Growth Pro</option></select>
          <button type="button" className="ax-tab" aria-pressed={hideTeam} onClick={() => setHideTeam(!hideTeam)}>Hide Arevei team workspaces{hideTeam ? " ✓" : ""}</button></div></div>
      <section className="ax-wide"><div className="ax-scroll"><table>
        <thead><tr><th scope="col">Workspace</th><th scope="col">Owner</th><th scope="col">Plan</th><th scope="col">Leads</th><th scope="col">AI calls</th><th scope="col">Team</th><th scope="col">Created</th><th scope="col">Last key action</th><th scope="col"><span className="ad-hidden">Open</span></th></tr></thead>
        <tbody>{list.map((row) => <tr key={row.id}>
          <th scope="row">{row.name || "Untitled"}<small>{COMPANY[row.company]}{row.team ? " · Arevei team" : ""}</small></th>
          <td>{row.owner_name || "—"}<small>{row.owner_email || "No owner account"}</small></td>
          <td><span className="ac-pill" data-status={row.plan !== "free" ? "active" : undefined}>{row.plan_name}</span>{row.period_end && <small>until {shortDay(row.period_end)}</small>}</td>
          <td>{row.leads.toLocaleString()}<small>{row.leads_this_month.toLocaleString()} this month</small></td>
          <td>{row.ai_calls.toLocaleString()}</td><td>{row.members}</td><td>{shortDay(row.created_at)}</td><td>{row.last_active ? shortDay(row.last_active) : "None recorded"}</td>
          <td><Link className="ad-edit" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }} to={`/app/w/${row.id}`} aria-label={`Open ${row.name || "workspace"}`}>Open</Link></td></tr>)}</tbody>
      </table></div>{list.length === 0 && <p className="ax-empty">No workspace matches.</p>}</section>
      <p className="ad-foot">“Last key action” counts approvals, follow-ups and AI Manager chats; lead edits are not logged per day yet. Open works for Arevei admins, who can enter any workspace.</p>
    </>}
  </AdminLayout>;
}
