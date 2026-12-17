import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CalendarCheck, FileSpreadsheet, FileUp, Globe, MessageSquare, UserPlus, Webhook } from "lucide-react";
import api, { formatError } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import SupportCard from "../../components/SupportCard";
import SettingsNav, { OLD_HASHES, canManage } from "../../components/SettingsNav";
import SalesTeam from "../../components/SalesTeam";
import Modal from "../../components/Modal";
import { apiBase } from "../../components/landingForms/InstallPanel";
import { ago } from "./LeadSourceSheet";
import "./LeadSources.css";
import { Tiles, Card } from "../../components/Skeleton";
import { cachedGet } from "../../lib/cache";

// The long set-ups and the two lead dialogs load only when their button is pressed.
const SheetSetup = lazy(() => import("./LeadSourceSheet"));
const FormsSetup = lazy(() => import("./LeadSourceForms"));
const BookingSetup = lazy(() => import("./BookingPages"));
const ChatSetup = lazy(() => import("./WebsiteChatSetup"));
const AddLead = lazy(() => import("./Leads").then((module) => ({ default: module.AddLead })));
const ImportCsv = lazy(() => import("./Leads").then((module) => ({ default: module.ImportCsv })));

const ROLE = { sales_agent: ["Sales agent", "Leads assigned to them"], channel_partner: ["Channel partner", "Leads they introduced"] };
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const loading = <div className="sk-stack" role="status" aria-label="Loading"><Tiles count={3} height={96} /><Card height={260} lines={6} /></div>;

function Source({ icon: Icon, name, text, facts, pill, tone, action, primary, onAction }) {
  return <li className="ls-src">
    <span className="ls-src-icon" aria-hidden="true"><Icon size={18} /></span>
    <div className="ls-src-main"><p className="ls-src-name">{name}{pill && <span className="st-pill" data-tone={tone || undefined}>{pill}</span>}</p>
      <p>{text}</p>{facts && <p className="ls-src-facts">{facts}</p>}</div>
    <button type="button" className="st-btn" data-kind={primary ? "primary" : undefined} onClick={onAction}>{action}</button>
  </li>;
}

function Copy({ label, value }) {
  const copy = async () => { try { await navigator.clipboard.writeText(value); toast.success(`${label} copied`); } catch { toast.error("Select the text and copy it"); } };
  return <div className="ls-copy"><p>{label}</p><div><code>{value}</code><button type="button" className="st-btn" onClick={copy}>Copy</button></div></div>;
}

/** The address and key your own system posts leads to. Each website form has its own. */
function ApiAccess({ forms, onClose, onForms }) {
  const [id, setId] = useState(forms[0]?.id || "");
  const form = forms.find((item) => item.id === id) || forms[0];
  if (!form) return <Modal title="Send leads from your own system" onClose={onClose}
    footer={<><button type="button" className="st-btn" onClick={onClose}>Close</button><button type="button" className="st-btn" data-kind="primary" onClick={onForms}>Create a form</button></>}>
    <p className="st-muted">The address and key belong to a website form. Create one form first; you do not have to put it on a page.</p></Modal>;
  const url = `${apiBase()}/public/forms/${form.form_key}/submit`;
  const sample = `curl -X POST "${url}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"full_name":"Priya Sharma","phone":"9876543210","country_code":"IN","utm_source":"partner"}'`;
  return <Modal title="Send leads from your own system" subtitle="One request per lead, from your CRM, Zapier, Make or your own code." size="lg" onClose={onClose}
    footer={<button type="button" className="st-btn" data-kind="primary" onClick={onClose}>Done</button>}>
    {forms.length > 1 && <label className="ls-field">Leads arrive as if from this form
      <select className="sm-input" value={form.id} onChange={(event) => setId(event.target.value)}>{forms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    <p className="st-muted">Leads sent here get the stage, tags, owner and repeat-enquiry rule of “{form.name}”{form.status === "active" ? "." : ". This form is paused, so requests are refused until you switch it on."}</p>
    <Copy label="Address (POST)" value={url} />
    <Copy label="Form key" value={form.form_key} />
    <Copy label="Example request" value={sample} />
    <p className="st-muted">Phone is required. To change the key or limit which websites may send, open the form and use Get code.</p>
  </Modal>;
}

function InviteLink({ wsId, people, onClose, onManage }) {
  const [invite, setInvite] = useState({ person: "", email: "", link: "", busy: false });
  const create = async (event) => {
    event.preventDefault();
    setInvite((now) => ({ ...now, busy: true }));
    try {
      const { data } = await api.post(`/workspaces/${wsId}/members/invite`, { sales_person_id: invite.person, email: invite.email });
      setInvite((now) => ({ ...now, busy: false, link: `${window.location.origin}${data.invite_path}` }));
      window.dispatchEvent(new Event("crm:sales-team-updated"));
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); setInvite((now) => ({ ...now, busy: false })); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(invite.link); toast.success("Invite link copied"); } catch { toast.error("Select the link and copy it"); } };
  if (!people.length) return <Modal title="Create invite link" onClose={onClose}
    footer={<><button type="button" className="st-btn" onClick={onClose}>Close</button><button type="button" className="st-btn" data-kind="primary" onClick={onManage}>Manage team</button></>}>
    <p className="st-muted">Everyone on the team already has a login, or nobody has been added yet. Add a sales agent or channel partner first, then create their link.</p></Modal>;
  if (invite.link) return <Modal title="Invite link ready" subtitle={`Send it to ${invite.email}. It works once and expires in 7 days.`} onClose={onClose}
    footer={<><button type="button" className="st-btn" onClick={onClose}>Done</button><button type="button" className="st-btn" data-kind="primary" onClick={copy}>Copy link</button></>}>
    <input className="sm-input" aria-label="Invite link" readOnly value={invite.link} onFocus={(event) => event.target.select()} /></Modal>;
  return <Modal as="form" title="Create invite link" subtitle="The link gives one person a login that shows only their leads. You send it yourself." onClose={onClose} locked={invite.busy} onSubmit={create}
    footer={<><button type="button" className="st-btn" onClick={onClose} disabled={invite.busy}>Cancel</button><button className="st-btn" data-kind="primary" disabled={invite.busy || !invite.person}>{invite.busy ? "Creating…" : "Create link"}</button></>}>
    <label className="ls-field">Person
      <select className="sm-input" aria-label="Person to invite" required value={invite.person} onChange={(event) => setInvite({ ...invite, person: event.target.value, email: people.find((person) => person.id === event.target.value)?.email || "" })}><option value="" label="Choose a person" />{people.map((person) => <option key={person.id} value={person.id} label={`${person.name} (${ROLE[person.role]?.[0] || person.role})`} />)}</select></label>
    <label className="ls-field">Their login email
      <input className="sm-input" aria-label="Their login email" type="email" required placeholder="name@company.com" value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} /></label>
  </Modal>;
}

/** Settings > Lead sources & team: every way a lead reaches the workspace, and who can see the leads. */
export default function SettingsSources() {
  const { ws, shell } = useOutletContext();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const base = `/app/w/${ws.id}`;
  const owner = canManage(ws, user);
  const [sheet, setSheet] = useState(null);
  const [sheetOn, setSheetOn] = useState(false);
  const [forms, setForms] = useState(null);
  const [booking, setBooking] = useState(null);
  const [chats, setChats] = useState(null);
  const [fields, setFields] = useState(null);
  const [people, setPeople] = useState([]);
  const [access, setAccess] = useState({ items: [], invitations: [] });
  const formsDirty = useRef(false);
  const open = params.get("source") || "";   // sheet | forms | booking | chat | api | csv | add | invite | team

  useEffect(() => { const to = OLD_HASHES[window.location.hash.slice(1)]; if (to) navigate(`${base}/${to}${window.location.hash}`, { replace: true }); }, [base, navigate]);
  const loadSources = useCallback(() => {
    cachedGet(`/google/workspaces/${ws.id}`, undefined, setSheet).catch(() => setSheet({ connected: false }));
    api.get(`/workspaces/${ws.id}/lead-forms`).then(({ data }) => setForms(data.items || [])).catch(() => setForms([]));
    api.get(`/workspaces/${ws.id}/booking-pages`).then(({ data }) => setBooking(data.items || [])).catch(() => setBooking([]));
    api.get(`/workspaces/${ws.id}/website-chat`).then(({ data }) => setChats(data.items || [])).catch(() => setChats([]));
    api.get(`/workspaces/${ws.id}/workflows`).then(({ data }) => setSheetOn((data || []).some((flow) => flow.kind === "ads_to_crm" && flow.status === "published"))).catch(() => {});
  }, [ws.id]);
  useEffect(() => { loadSources(); }, [loadSources]);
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
  // The add and import dialogs need the workspace's lead fields.
  useEffect(() => {
    if (!["add", "csv"].includes(open) || fields) return;
    api.get(`/workspaces/${ws.id}/crm/settings`).then(({ data }) => setFields(data.fields || [])).catch(() => setFields([]));
  }, [open, fields, ws.id]);

  const show = (key) => setParams(key ? { source: key } : {}, { replace: true });
  const close = () => {
    if (open === "forms" && formsDirty.current && !window.confirm("Close without saving the form?")) return;
    formsDirty.current = false;
    show(""); loadSources();
  };
  const setDirty = useCallback((dirty) => { formsDirty.current = dirty; }, []);

  const bound = Boolean(sheet?.connected && sheet.spreadsheet_id);
  const mapped = Object.values(sheet?.column_map || {}).filter(Boolean).length;
  const liveForms = (forms || []).filter((form) => form.status === "active").length;
  const formLeads = (forms || []).reduce((sum, form) => sum + (form.stats?.leads || 0), 0);
  const lastForm = (forms || []).map((form) => form.stats?.last_submission_at).filter(Boolean).sort().pop();
  // One source, one state: Meta ad leads and any other sheet arrive through the same Google Sheet connection.
  const sheetPill = !sheet ? ["Checking…"] : bound && sheetOn ? ["Connected", "ok"] : bound ? ["Paused", "warn"] : sheet.connected ? ["Sheet not chosen", "warn"] : ["Not connected"];
  const sheetFacts = !sheet ? "" : bound ? [[sheet.spreadsheet_name, sheet.sheet_name].filter(Boolean).join(" › ") || "Sheet connected", sheet.google_email, `${plural(mapped, "field")} mapped`, sheet.last_sheet_import_at ? `last lead ${ago(sheet.last_sheet_import_at)}` : "no lead yet"].filter(Boolean).join(" · ")
    : sheet.connected ? `Google connected as ${sheet.google_email || "your account"} · no sheet chosen yet, so no leads arrive` : "";
  const formsPill = forms === null ? ["Checking…"] : liveForms ? [`${plural(liveForms, "form")} live`, "ok"] : forms.length ? ["No form live", "warn"] : ["Not set up"];
  const formsFacts = forms?.length ? [`${plural(forms.length, "form")}`, `${plural(formLeads, "lead")} received`, lastForm ? `last submission ${ago(lastForm)}` : "no submission yet"].join(" · ") : "";
  const liveBooking = (booking || []).filter((page) => page.status === "active").length;
  const bookings = (booking || []).reduce((sum, page) => sum + (page.stats?.bookings || 0), 0);
  const bookingPill = booking === null ? ["Checking…"] : liveBooking ? [`${plural(liveBooking, "page")} live`, "ok"] : booking.length ? ["Paused", "warn"] : ["Not set up"];
  const liveChats = (chats || []).filter((chat) => chat.status === "active").length;
  const chatLeads = (chats || []).reduce((sum, chat) => sum + (chat.stats?.leads || 0), 0);
  const chatTalks = (chats || []).reduce((sum, chat) => sum + (chat.stats?.conversations || 0), 0);
  const chatPill = chats === null ? ["Checking…"] : liveChats ? ["On", "ok"] : chats.length ? ["Off", "warn"] : ["Not set up"];
  const canInvite = people.filter((person) => person.active && !access.items.some((item) => item.sales_person_id === person.id && item.active));
  const status = (person) => {
    if (!person.active) return ["Inactive", ""];
    const member = access.items.find((item) => item.sales_person_id === person.id);
    if (member) return member.active ? ["Active", "ok"] : ["Access revoked", ""];
    return access.invitations.some((item) => item.sales_person_id === person.id) ? ["Invite sent", "warn"] : ["No login yet", ""];
  };
  const plan = shell?.plan;
  const activePeople = people.filter((person) => person.active).length;
  const seats = plan?.limits?.team ? `${plan.usage.team} of ${plan.limits.team} seats used` : people.length ? plural(activePeople, "team member") : "";
  const crmBase = `/workspaces/${ws.id}/crm`;

  return <div className="sm st">
    <SettingsNav ws={ws} current="sources" />
    <div className="ls-main">
      <section className="st-card"><div className="st-head"><h2>Lead sources</h2></div>
        <p className="st-muted ls-lead">Every way a lead reaches this workspace. Switching a source off never deletes its leads.</p>
        <ul className="ls-srcs" aria-label="Connected sources">
          <Source icon={Globe} name="Website form" pill={formsPill[0]} tone={formsPill[1]}
            text="A form for your website or landing page. Each submission becomes a lead, with the campaign (UTM) it came from."
            facts={formsFacts} action={forms?.length ? "Manage forms" : "Create form"} primary={forms !== null && !forms.length} onAction={() => show("forms")} />
          <Source icon={CalendarCheck} name="Meeting booking" pill={bookingPill[0]} tone={bookingPill[1]}
            text="A calendar for your website or a link to share. Visitors pick a free time; each booking becomes a lead with a confirmed meeting."
            facts={booking?.length ? `${plural(booking.length, "booking page")} · ${plural(bookings, "booking")}` : ""} action={booking?.length ? "Manage" : "Create page"} onAction={() => show("booking")} />
          <Source icon={MessageSquare} name="Website chat" pill={chatPill[0]} tone={chatPill[1]}
            text="An AI chat bubble on your website. It answers visitors from your Business brain, books meetings and saves a lead when someone leaves a phone number or email."
            facts={chats?.length ? `${plural(chatTalks, "conversation")} · ${plural(chatLeads, "lead")}` : ""} action={chats?.length ? "Manage" : "Create chat"} onAction={() => show("chat")} />
          <Source icon={FileSpreadsheet} name="Google Sheet (Meta lead ads or any sheet)" pill={sheetPill[0]} tone={sheetPill[1]}
            text="Meta writes each ad lead to a Google Sheet, or use any sheet where new leads land. SalesMars reads the new rows and creates the leads."
            facts={sheetFacts} action={bound ? "Manage" : sheet?.connected ? "Choose sheet" : "Connect"} primary={Boolean(sheet) && !bound} onAction={() => show("sheet")} />
          <Source icon={Webhook} name="Your own system (API or webhook)" pill={forms === null ? "Checking…" : forms.length ? "Ready" : "Needs a form"} tone={forms?.length ? "ok" : undefined}
            text="Post leads from another CRM, Zapier, Make or your own code with one request."
            action="Get address and key" onAction={() => show("api")} />
        </ul>
        <h3 className="ls-sub-head">Add leads yourself</h3>
        <ul className="ls-srcs" aria-label="Add leads yourself">
          <Source icon={FileUp} name="Import a CSV file" text="Upload a list once, such as old leads or an event sheet. Columns are matched to your lead fields by name." action="Import CSV" onAction={() => show("csv")} />
          <Source icon={UserPlus} name="Add one lead" text="Type in a single lead and choose whether the AI should call it." action="Add lead" onAction={() => show("add")} />
        </ul>
      </section>
      <section className="st-card"><div className="st-head"><h2>Team & access</h2>{seats && <span>{seats}</span>}</div>
        {!owner ? <p className="st-muted">Only the workspace owner can invite people and change who sees which leads.</p> : <>
          <div className="st-scroll"><table className="st-people"><thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Sees</th><th scope="col"><span className="sr-only">Status</span></th></tr></thead>
            <tbody>
              {ws.access_role !== "sales_agent" && <tr><td>{!ws.access_role || ws.access_role === "owner" ? user?.name || user?.email : "Workspace owner"}</td><td>Owner</td><td>All leads</td><td><span className="st-pill" data-tone="amber">Owner</span></td></tr>}
              {people.map((person) => { const [text, tone] = status(person); return <tr key={person.id}><td>{person.name}</td><td>{ROLE[person.role]?.[0] || person.role}</td><td>{ROLE[person.role]?.[1] || "Shared leads"}</td><td><span className="st-pill" data-tone={tone || undefined}>{text}</span></td></tr>; })}
            </tbody></table></div>
          <div className="st-foot"><button type="button" className="st-btn" data-kind="primary" onClick={() => show("invite")}>Create invite link</button>
            <button type="button" className="st-btn" onClick={() => show("team")}>Manage team</button>
            <span>Links expire after 7 days. Copy and send it yourself.</span></div></>}
      </section>
      <SupportCard />
    </div>

    {open === "sheet" && <Modal title="Google Sheet (Meta lead ads or any sheet)" subtitle="Connect Google, choose the sheet, map its columns, then turn it on. One sheet per workspace." size="full" data-wide="" onClose={close}>
      <Suspense fallback={loading}><SheetSetup /></Suspense></Modal>}
    {open === "forms" && <Modal title="Website forms" subtitle="Build a form, put it on your page, and every submission becomes a lead." size="full" data-wide="" onClose={close}>
      <Suspense fallback={loading}><FormsSetup onDirtyChange={setDirty} /></Suspense></Modal>}
    {open === "booking" && <Modal title="Meeting booking" subtitle="Visitors pick a date and a free time on your website; each booking becomes a lead with a confirmed meeting." size="full" data-wide="" onClose={close}>
      <Suspense fallback={loading}><BookingSetup /></Suspense></Modal>}
    {open === "chat" && <Modal title="Website chat" subtitle="An AI chat on your website, answered by the Website chat agent of your AI crew. Leads and meetings land in SalesMars." size="full" data-wide="" onClose={close}>
      <Suspense fallback={loading}><ChatSetup /></Suspense></Modal>}
    {open === "api" && forms && <ApiAccess forms={forms} onClose={close} onForms={() => show("forms")} />}
    {(open === "csv" || open === "add") && (fields === null ? <Modal title={open === "csv" ? "Import leads from a CSV file" : "Add lead"} onClose={close}>{loading}</Modal>
      : <Suspense fallback={null}>{open === "csv"
        ? <ImportCsv base={crmBase} fields={fields} onClose={close} onDone={() => toast.success("Import finished. The leads are on the Leads page.")} />
        : <AddLead base={crmBase} fields={fields} onClose={close} onSaved={() => { toast.success("Lead added", { action: { label: "Open Leads", onClick: () => navigate(`${base}/leads`) } }); close(); }} />}</Suspense>)}
    {open === "invite" && owner && <InviteLink wsId={ws.id} people={canInvite} onClose={close} onManage={() => show("team")} />}
    {open === "team" && owner && <Modal title="Manage team" size="lg" onClose={close}>
      <SalesTeam wsId={ws.id} invite={false} /></Modal>}
  </div>;
}
