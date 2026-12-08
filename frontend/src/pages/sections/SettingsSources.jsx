import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import SettingsNav, { OLD_HASHES, canManage } from "../../components/SettingsNav";
import SalesTeam from "../../components/SalesTeam";

const ROLE = { sales_agent: ["Sales agent", "Leads assigned to them"], channel_partner: ["Channel partner", "Leads they introduced"] };
const host = (url) => String(url || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
function ago(iso) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return "";
  if (minutes < 60) return `${Math.max(minutes, 1)} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} day${Math.round(minutes / 1440) === 1 ? "" : "s"} ago`;
}

export default function SettingsSources() {
  const { ws, shell } = useOutletContext();
  const { user } = useAuth();
  const navigate = useNavigate();
  const base = `/app/w/${ws.id}`;
  const owner = canManage(ws, user);
  const [sheet, setSheet] = useState(null);
  const [forms, setForms] = useState(null);
  const [people, setPeople] = useState([]);
  const [access, setAccess] = useState({ items: [], invitations: [] });
  const [managing, setManaging] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [invite, setInvite] = useState({ person: "", email: "", link: "", busy: false });

  useEffect(() => { const to = OLD_HASHES[window.location.hash.slice(1)]; if (to) navigate(`${base}/${to}${window.location.hash}`, { replace: true }); }, [base, navigate]);
  useEffect(() => {
    api.get(`/google/workspaces/${ws.id}`).then(({ data }) => setSheet(data)).catch(() => setSheet({ connected: false }));
    api.get(`/workspaces/${ws.id}/lead-forms`).then(({ data }) => setForms(data.items || [])).catch(() => setForms([]));
  }, [ws.id]);
  useEffect(() => {
    if (!owner) return undefined;
    let live = true;
    const load = () => {
      api.get(`/workspaces/${ws.id}/crm/sales-team`).then(({ data }) => { if (live) setPeople(data.items || []); }).catch(() => {});
      api.get(`/workspaces/${ws.id}/members`).then(({ data }) => { if (live) setAccess({ items: [], invitations: [], ...data }); }).catch(() => {});
    };
    load();
    window.addEventListener("crm:sales-team-updated", load);
    return () => { live = false; window.removeEventListener("crm:sales-team-updated", load); };
  }, [ws.id, owner]);

  const bound = Boolean(sheet?.connected && sheet.spreadsheet_id);
  const mapped = Object.values(sheet?.column_map || {}).filter(Boolean).length;
  const liveForms = (forms || []).filter((form) => form.status === "active").length;
  const metaText = !sheet ? "Checking…" : bound ? ["Via Google Sheet", sheet.spreadsheet_name, sheet.last_sheet_import_at && `last lead ${ago(sheet.last_sheet_import_at)}`].filter(Boolean).join(" · ")
    : "Meta ad leads arrive through a Google Sheet";
  const sheetText = !sheet ? "Checking…" : bound ? [sheet.spreadsheet_name, sheet.google_email].filter(Boolean).join(" · ") || "Sheet connected"
    : sheet.connected ? `Google connected as ${sheet.google_email || "your account"} · choose the sheet` : "Any sheet where new leads land";
  const canInvite = people.filter((person) => person.active && !access.items.some((item) => item.sales_person_id === person.id && item.active));
  const createLink = async (event) => {
    event.preventDefault();
    setInvite((now) => ({ ...now, busy: true }));
    try {
      const { data } = await api.post(`/workspaces/${ws.id}/members/invite`, { sales_person_id: invite.person, email: invite.email });
      setInvite((now) => ({ ...now, busy: false, link: `${window.location.origin}${data.invite_path}` }));
      window.dispatchEvent(new Event("crm:sales-team-updated"));
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); setInvite((now) => ({ ...now, busy: false })); }
  };
  const copyLink = async () => { try { await navigator.clipboard.writeText(invite.link); toast.success("Invite link copied"); } catch { toast.error("Select the link and copy it"); } };
  const status = (person) => {
    if (!person.active) return ["Inactive", ""];
    const member = access.items.find((item) => item.sales_person_id === person.id);
    if (member) return member.active ? ["Active", "ok"] : ["Access revoked", ""];
    return access.invitations.some((item) => item.sales_person_id === person.id) ? ["Invite sent", "warn"] : ["No login yet", ""];
  };
  const plan = shell?.plan;
  const seats = plan?.limits?.team ? `${plan.usage.team} of ${plan.limits.team} seats used` : people.length ? `${people.filter((person) => person.active).length} team member${people.filter((person) => person.active).length === 1 ? "" : "s"}` : "";

  return <div className="sm st">
    <SettingsNav ws={ws} current="sources" />
    <div className="st-two">
      <section className="st-card"><div className="st-head"><h2>Lead sources</h2><Link to={`${base}/settings/sources/add`}>+ Add source</Link></div>
        <ul className="st-list">
          <li><span><b>Meta lead ads</b><span>{metaText}</span></span>
            <span className="st-pill" data-tone={bound ? "ok" : undefined}>{bound ? "Connected" : "Not connected"}</span>
            <Link className="st-btn" to={`${base}/settings/sources/meta-sheet`}>{bound ? "Manage" : "Connect"}</Link></li>
          <li><span><b>Website form</b><span>{forms === null ? "Checking…" : liveForms ? `${liveForms} live form${liveForms === 1 ? "" : "s"}${ws.website_url ? ` · ${host(ws.website_url)}` : ""} · SalesMars form` : "A SalesMars form for your website or landing page"}</span></span>
            <span className="st-pill" data-tone={liveForms ? "ok" : undefined}>{liveForms ? "Connected" : "Not connected"}</span>
            <Link className="st-btn" to={`${base}/settings/sources/forms`}>{liveForms ? "Get code" : "Create form"}</Link></li>
          <li><span><b>Google Sheet</b><span>{sheetText}</span></span>
            <span className="st-pill" data-tone={bound ? "ok" : sheet?.connected ? "warn" : undefined}>{bound ? "Connected" : sheet?.connected ? "Sheet not chosen" : "Not connected"}</span>
            <Link className="st-btn" to={`${base}/settings/sources/meta-sheet`}>{bound ? "Change sheet" : sheet?.connected ? "Choose sheet" : "Connect"}</Link></li>
          <li><span><b>Lead source mapping</b><span>Match your form fields to lead fields</span></span>
            <span className="st-pill">{mapped} field{mapped === 1 ? "" : "s"} mapped</span>
            <Link className="st-btn" to={`${base}/settings/sources/meta-sheet`}>Edit</Link></li>
        </ul></section>
      <section className="st-card"><div className="st-head"><h2>Team & access</h2>{seats && <span>{seats}</span>}</div>
        {!owner ? <p className="st-muted">Only the workspace owner can invite people and change who sees which leads.</p> : <>
          <div className="st-scroll"><table className="st-people"><thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Sees</th><th scope="col"><span className="sr-only">Status</span></th></tr></thead>
            <tbody>
              {ws.access_role !== "sales_agent" && <tr><td>{!ws.access_role || ws.access_role === "owner" ? user?.name || user?.email : "Workspace owner"}</td><td>Owner</td><td>All leads</td><td><span className="st-pill" data-tone="amber">Owner</span></td></tr>}
              {people.map((person) => { const [text, tone] = status(person); return <tr key={person.id}><td>{person.name}</td><td>{ROLE[person.role]?.[0] || person.role}</td><td>{ROLE[person.role]?.[1] || "Shared leads"}</td><td><span className="st-pill" data-tone={tone || undefined}>{text}</span></td></tr>; })}
            </tbody></table></div>
          <div className="st-foot"><button type="button" className="st-btn" data-kind="primary" aria-expanded={inviting} onClick={() => { setInviting(!inviting); setInvite({ person: "", email: "", link: "", busy: false }); }}>{inviting ? "Close" : "Create invite link"}</button>
            <button type="button" className="st-btn" aria-expanded={managing} onClick={() => setManaging(!managing)}>{managing ? "Hide team" : "Manage team"}</button>
            <span>Links expire after 7 days. Copy and send it yourself.</span></div>
          {inviting && <div className="st-invite">
            {!canInvite.length ? <p className="st-muted" style={{ marginTop: 0 }}>{people.length ? "Everyone on the team already has a login." : "Add a sales agent or channel partner first, then create their link."} <button type="button" className="st-mini" onClick={() => setManaging(true)}>Manage team</button></p>
              : invite.link ? <><div className="st-inline st-link" style={{ marginTop: 0 }}><input className="sm-input" aria-label="Invite link" readOnly value={invite.link} onFocus={(event) => event.target.select()} /><button type="button" className="st-btn" data-kind="primary" onClick={copyLink}>Copy link</button></div>
                <p className="st-muted">Send this link to {invite.email}. It works once and expires in 7 days.</p></>
              : <form className="st-add" onSubmit={createLink}>
                <select className="sm-input" aria-label="Person to invite" required value={invite.person} onChange={(event) => setInvite({ ...invite, person: event.target.value, email: people.find((person) => person.id === event.target.value)?.email || "" })}><option value="" label="Choose a person" />{canInvite.map((person) => <option key={person.id} value={person.id} label={`${person.name} (${ROLE[person.role]?.[0] || person.role})`} />)}</select>
                <input className="sm-input" aria-label="Their login email" type="email" required placeholder="Their login email" value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} />
                <button className="st-btn" data-kind="primary" disabled={invite.busy || !invite.person}>{invite.busy ? "Creating…" : "Create link"}</button></form>}
          </div>}</>}
      </section>
    </div>
    {managing && owner && <SalesTeam wsId={ws.id} invite={false} />}
  </div>;
}
