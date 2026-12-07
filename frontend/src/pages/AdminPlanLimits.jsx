import { useState } from "react";
import { Loader2 } from "lucide-react";
import api, { formatError } from "../lib/api";
import AdminLayout, { useAdminData } from "../components/AdminLayout";
import "../styles/salesmars.css";
import "./AdminCoupons.css";
import "./AdminPricing.css";
import "./AdminMetrics.css";

const show = (value, none) => (value == null ? none : value.toLocaleString());

function LimitForm({ plan, onClose, onSaved }) {
  const [form, setForm] = useState({ team: plan.team, leads: plan.leads ?? "", workspaces: plan.workspaces ?? "", ai_credits: plan.ai_credits ?? 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError("");
    try { onSaved((await api.put("/admin/plan-limits", { plan: plan.plan, team: Number(form.team), leads: form.leads === "" ? null : Number(form.leads), workspaces: form.workspaces === "" ? null : Number(form.workspaces), ai_credits: Number(form.ai_credits) })).data); }
    catch (e) { setError(formatError(e.response?.data?.detail || e.message)); setBusy(false); }
  };
  return <div className="sm ad-veil" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="ad-dialog" role="dialog" aria-modal="true" aria-labelledby="ad-limit-title" onSubmit={submit}>
      <h2 id="ad-limit-title">{plan.name} limits</h2>
      <div className="ad-fields">
        <label className="sm-field">Team members<input className="sm-input" type="number" min="1" required value={form.team} onChange={set("team")} /></label>
        <label className="sm-field">Leads per month<input className="sm-input" type="number" min="1" placeholder="No limit" value={form.leads} onChange={set("leads")} /></label>
        <label className="sm-field">Workspaces<input className="sm-input" type="number" min="1" placeholder="Several" value={form.workspaces} onChange={set("workspaces")} /></label>
        <label className="sm-field">AI credits per month<input className="sm-input" type="number" min="0" step="100" required value={form.ai_credits} onChange={set("ai_credits")} /></label>
      </div>
      <p className="ad-note">Leave leads or workspaces empty for no limit. The change applies to every account on this plan within a minute; add-ons a customer bought are added on top. Built-in values: {plan.default.team} members, {show(plan.default.leads, "no limit on")} leads, {show(plan.default.workspaces, "several")} workspaces, {show(plan.default.ai_credits, "no")} AI credits.</p>
      {error && <p role="alert" className="sm-alert">{error}</p>}
      <div className="ad-actions"><button type="button" className="sm-sec" onClick={onClose}>Cancel</button><button type="submit" className="sm-pri" disabled={busy}>{busy ? <><Loader2 size={16} className="sm-spin" />Saving…</> : "Save limits"}</button></div>
    </form>
  </div>;
}

export default function AdminPlanLimits() {
  const [data, error, setData] = useAdminData("/admin/plan-limits");
  const [editing, setEditing] = useState(null);
  return <AdminLayout current="Plan limits" title="Plan limits" subtitle="What each plan includes. Edit a row to change it for every account on that plan.">
    <p className="ad-info">When an account goes over its monthly leads it gets a <b>{data?.grace_days ?? 15}-day grace period</b>; after that, leads that arrive later are not called by the AI until the customer adds leads or upgrades. Plan prices are set per country in Region pricing.</p>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!data && !error && <p className="ad-info"><Loader2 size={16} className="sm-spin" /> Loading limits…</p>}
    {data && <>
      <div className="ad-scroll"><table className="ad-table" style={{ minWidth: 860 }}>
        <thead><tr><th scope="col">Plan</th><th scope="col">Team members</th><th scope="col">Leads / month</th><th scope="col">Workspaces</th><th scope="col">AI credits / month</th><th scope="col">Automations</th><th scope="col">Paying accounts now</th><th scope="col"><span className="ad-hidden">Edit</span></th></tr></thead>
        <tbody>{data.plans.map((plan) => <tr key={plan.plan}><th scope="row">{plan.name}</th><td>{plan.team}</td><td>{show(plan.leads, "No limit")}</td><td>{show(plan.workspaces, "Several")}</td><td>{show(plan.ai_credits, "—")}</td><td title={plan.automation_note}>{show(plan.automations, "Unlimited")}</td><td>{plan.accounts == null ? "—" : plan.accounts}</td>
          <td><button type="button" className="ad-edit" aria-label={`Edit ${plan.name}`} onClick={() => setEditing(plan)}>Edit</button></td></tr>)}</tbody>
      </table></div>
      <div className="ad-scroll"><table className="ad-table" style={{ minWidth: 520 }}>
        <thead><tr><th scope="col">Add-on</th><th scope="col">For plan</th><th scope="col">India price / month</th></tr></thead>
        <tbody>{data.addons.map((addon) => <tr key={addon.id}><th scope="row">{addon.label}</th><td>{addon.plan_name}</td><td>₹{addon.price.toLocaleString("en-IN")}</td></tr>)}</tbody>
      </table></div>
      <p className="ad-foot">One AI credit is {(data.tokens_per_credit ?? 1000).toLocaleString()} tokens of AI work (AI Manager, business brain, daily plan, qualification), counted per calendar month across an owner’s workspaces. Credits are reported to the customer only: nothing is blocked or charged when they run out. The number of automations per plan is fixed in the product (Free 1, Growth 1, Growth Pro unlimited).</p>
      <p className="ad-foot">Add-ons are fixed here because each one is tied to an add-on product in Dodo Payments. Their prices in other countries follow the Growth price of that region.</p>
    </>}
    {editing && <LimitForm plan={editing} onClose={() => setEditing(null)} onSaved={(next) => { setData(next); setEditing(null); }} />}
  </AdminLayout>;
}
