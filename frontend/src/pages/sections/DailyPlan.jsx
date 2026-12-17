import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { inputToUtc, zonedInput } from "../../lib/timezone";
import DailyAiSettings from "../../components/DailyAiSettings";
import Modal from "../../components/Modal";
import useLiveRefresh from "../../hooks/useLiveRefresh";
import "../../styles/salesmars.css";
import "./DailyPlan.css";
import { Bone, Card } from "../../components/Skeleton";

const KIND = { call: "AI call", email: "Email", task: "Reminder for me", lead_request: "Lead request" };
const STATUS = {
  running: ["Working", "info"], in_progress: ["On the call", "info"], done: ["Done", "ok"], failed: ["Failed", "error"],
  skipped: ["Skipped", "muted"], cancelled: ["Removed", "muted"], scheduled: ["Approved", "ok"], suggested: ["Suggested", "muted"],
};
const EDITABLE = ["awaiting_approval", "scheduled"];
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const dayKey = (value, zone) => new Date(value).toLocaleDateString("en-CA", { timeZone: zone });

/**
 * Three or more AI actions of the same kind, by the same agent, at the same minute and in the same state
 * show as one row ("Email · 12 leads"); the row opens to the single actions.
 */
export function groupRows(rows) {
  const keyOf = (item) => (["call", "email"].includes(item.kind) && item.status !== "suggested" && item.scheduled_for
    ? [item.kind, item.agent_name || "AI Manager", item.status, String(item.scheduled_for).slice(0, 16)].join("|") : "");
  const sizes = rows.reduce((map, item) => { const key = keyOf(item); if (key) map.set(key, (map.get(key) || 0) + 1); return map; }, new Map());
  const out = [], made = new Map();
  rows.forEach((item) => {
    const key = keyOf(item);
    if (!key || sizes.get(key) < 3) { out.push(item); return; }
    if (!made.has(key)) { const entry = { key, kind: item.kind, agent: item.agent_name || "AI Manager", status: item.status, items: [] }; made.set(key, entry); out.push(entry); }
    made.get(key).items.push(item);
  });
  return out;
}

/** Which agents may do this kind of action for this planned item. */
function agentsFor(agents, item, kind) {
  return agents.filter((agent) => agent.enabled && agent.actions.includes(kind)
    && (agent.stages.length ? agent.stages.includes(item.stage) : agent.categories.includes(item.category)));
}

export default function DailyPlan() {
  const { wsId } = useParams();
  const [params] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [drafts, setDrafts] = useState({});
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [left, setLeft] = useState(() => new Set()); // actions unticked before approving
  const [opened, setOpened] = useState(() => new Set()); // grouped rows shown lead by lead

  const load = useCallback(() => api.get(`/workspaces/${wsId}/ai-ops/today`)
    .then(({ data: next }) => { setData(next); setError(""); })
    .catch((err) => setError(formatError(err.response?.data?.detail))), [wsId]);

  const working = ["strategy", "ready"].includes(data?.run?.status);
  // While the plan is being written or an action (a call, an email) is under way: 3s, 5s, 10s, 30s, then each minute.
  // Otherwise every 5 minutes at most, and at once after a change made here or by the AI Manager.
  const running = working || (data?.actions || []).some((action) => action.status === "in_progress");
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(load, { busy: running, idleMs: 300000, events: ["arevei:manager-changed", "arevei:follow-up-changed"] });
  useEffect(() => {
    // Email links point at one meeting or request: bring it into view once loaded.
    const target = params.get("meeting") || params.get("request");
    if (data && target) document.getElementById(`item-${target}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [data, params]);

  const zone = data?.settings?.timezone || "UTC";
  const clock = useCallback((value) => (value ? new Date(value).toLocaleTimeString("en-GB", { timeZone: zone, hour: "numeric", minute: "2-digit" }).replace(/^0/, "") : ""), [zone]);
  const when = useCallback((value) => {
    if (!value) return "";
    const today = dayKey(new Date(), zone);
    const day = dayKey(value, zone) === today ? "Today" : new Date(value).toLocaleDateString("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short" });
    return `${day} ${clock(value)}`;
  }, [zone, clock]);
  const act = async (key, request, success) => {
    setBusy(key);
    try { const result = await request(); if (success) toast.success(typeof success === "function" ? success(result) : success); await load(); return result; }
    catch (err) { toast.error(formatError(err.response?.data?.detail)); return null; }
    finally { setBusy(""); }
  };
  const draft = (id, patch) => setDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }));
  const action = (id, verb, body) => act(`${verb}-${id}`, () => api.post(`/workspaces/${wsId}/ai-ops/actions/${id}/${verb}`, body), null);

  const groups = useMemo(() => {
    const actions = (data?.actions || []).filter((a) => a.status !== "superseded");
    const plan = actions.filter((a) => ["call", "email"].includes(a.kind));
    const suggestions = actions.filter((a) => a.status === "suggested");
    const rows = [...plan, ...suggestions.filter((a) => !plan.includes(a))]
      .sort((a, b) => String(a.scheduled_for || "9999").localeCompare(String(b.scheduled_for || "9999")));
    return {
      requests: actions.filter((a) => a.status === "awaiting_admin"),
      rows, waiting: plan.filter((a) => a.status === "awaiting_approval"),
      meetings: (data?.meetings || []).filter((m) => m.status !== "cancelled"),
    };
  }, [data]);

  if (error && !data) return <div className="sm dp"><p role="alert" className="sm-alert">{error}</p></div>;
  if (!data) return <div className="sm dp" role="status" aria-label="Loading today’s plan"><div className="dp-wait" aria-hidden="true"><Bone w={260} h={26} r={6} /><Bone w={380} h={13} /><Card height={150} lines={2} /><Card height={320} lines={6} /></div></div>;
  const { settings, run } = data;
  const agents = data.agents || [];
  const base = `/app/w/${wsId}`;
  const leadLink = (id) => `${base}/leads/${id}`;
  const preparing = run && ["strategy", "ready"].includes(run.status);
  const approval = run?.approval?.status;
  const pending = approval === "pending" && groups.waiting.length > 0;
  const today = new Date().toLocaleDateString("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "long" }).replace(/^(\w+) /, "$1, ");
  const runNow = <button type="button" className="dp-btn" data-size="lg" disabled={busy === "run" || preparing} onClick={() => act("run", () => api.post(`/workspaces/${wsId}/ai-ops/run`), "Reading your CRM. The plan appears here in a minute or two.")}>
    {(busy === "run" || preparing) && <Loader2 size={16} className="sm-spin" />}{preparing ? "Preparing plan…" : "Run now"}</button>;
  const header = <header className="dp-head">
    <div><h1>Today’s plan</h1><p>{today} · prepared by your AI Manager</p></div>
    <div className="dp-head-actions"><Link className="dp-btn" data-size="lg" to={base}>← AI Manager</Link>{settings.enabled && runNow}</div>
  </header>;

  if (!settings.enabled) {
    return <div className="sm dp">{header}
      <section className="dp-card dp-setup"><h2>Switch on your daily plan</h2><p>Choose a time. Every day your AI Manager reads the CRM, decides which leads need attention, gives each to the right agent and emails you the plan to approve.</p>
        <DailyAiSettings wsId={wsId} submitLabel="Switch on the daily AI run" onSaved={load} /></section>
    </div>;
  }

  const included = groups.waiting.filter((item) => !left.has(item.id));
  const count = (kind) => included.filter((item) => item.kind === kind).length;
  const reminders = groups.rows.filter((item) => item.status === "suggested").length;
  const breakdown = [count("call") && plural(count("call"), "AI call"), count("email") && plural(count("email"), "email"), reminders && plural(reminders, "reminder")].filter(Boolean).join(", ");
  const approve = () => act("approve-plan", () => api.post(`/workspaces/${wsId}/ai-ops/plan/approve`, { skip: [...left].filter((id) => groups.waiting.some((item) => item.id === id)) }),
    (r) => `Plan approved. ${plural(r.data.approved, "action")} will run at the planned times.`).then((result) => { if (result) setLeft(new Set()); });
  const toggle = (id) => setLeft((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const addButton = !preparing && run && <button type="button" className="dp-btn" aria-haspopup="dialog" onClick={() => setAdding(true)}>Add to the plan</button>;
  const planner = agents.find((agent) => /strateg|planner|manager/i.test(agent.role || ""))?.name || "Your AI Manager";

  const toggleMany = (items) => setLeft((current) => {
    const next = new Set(current), allOut = items.every((item) => next.has(item.id));
    items.forEach((item) => { if (allOut) next.delete(item.id); else next.add(item.id); });
    return next;
  });
  const openGroup = (key) => setOpened((current) => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const display = groupRows(groups.rows);
  // One row of the plan: a tick box while the plan waits for approval, and a single Edit button (DailyPlan board).
  const row = (item) => {
    const open = EDITABLE.includes(item.status);
    const suggestion = item.status === "suggested";
    const [label, tone] = STATUS[item.status] || [];
    const kind = suggestion ? "task" : item.kind;
    const quick = [
      open && item.status === "awaiting_approval" && !pending && { label: "Approve", primary: true, run: () => action(item.id, "approve") },
      suggestion && { label: "Mark done", primary: true, run: () => action(item.id, "done", { note: "" }) },
      suggestion && { label: "Dismiss", run: () => action(item.id, "cancel") },
    ].filter(Boolean);
    return <li key={item.id} data-off={item.status === "cancelled" || left.has(item.id) || undefined}>
      <div className="dp-item">
        {pending && item.status === "awaiting_approval"
          ? <input type="checkbox" checked={!left.has(item.id)} onChange={() => toggle(item.id)} aria-label={`Include ${item.lead_name} in the plan`} />
          : <span className="dp-tick" data-tone={tone} aria-hidden="true">{item.status === "done" || item.status === "scheduled" ? "✓" : ""}</span>}
        <span className="dp-time">{clock(item.scheduled_for) || "—"}</span>
        <span className="dp-what">
          <span className="dp-line"><span className="dp-pill" data-kind={kind}>{KIND[kind] || KIND.task}</span>
            <Link to={leadLink(item.lead_id)}>{item.lead_name}</Link><span className="dp-agent">· {suggestion ? "You" : item.agent_name || "AI Manager"}{!suggestion && item.purpose_label && item.purpose_label !== KIND[item.kind] ? ` · ${item.purpose_label}` : ""}</span>
            {label && !(pending && item.status === "awaiting_approval") && item.status !== "suggested" && <span className="dp-pill" data-tone={tone}>{label}</span>}</span>
          <span className="dp-why">{item.result ? item.result : `Why: ${item.reason || "Planned by your AI Manager."}`}</span>
          {item.kind === "email" && open && editing !== item.id && item.payload?.subject && <span className="dp-why">Email: {item.payload.subject}</span>}
        </span>
        <span className="dp-item-actions">
          {(open || suggestion) && <button type="button" className="dp-mini" aria-haspopup="dialog" aria-label={`Edit action for ${item.lead_name}`} onClick={() => setEditing(item.id)}>Edit</button>}
        </span>
      </div>
      {editing === item.id && <Modal size="lg" title={`Edit action for ${item.lead_name}`} onClose={() => setEditing(null)}><ActionEditor key={item.updated_at} item={item} agents={agents} wsId={wsId} zone={zone} act={act} quick={quick} busy={busy} onClose={() => setEditing(null)}
        onRemove={open ? () => action(item.id, "cancel").then(() => setEditing(null)) : null} /></Modal>}
    </li>;
  };

  return <div className="sm dp">
    {header}

    {!run && <section className="dp-banner"><div><p className="dp-banner-title">No plan yet</p><p className="dp-banner-text">Your first plan arrives at {settings.run_time} ({zone.replaceAll("_", " ")}). Choose “Run now” to see one straight away.</p></div></section>}
    {run && pending && <section className="dp-banner" role="status">
      <div><p className="dp-banner-title">Today’s plan is waiting for your approval</p>
        <p className="dp-banner-text">{plural(included.length + reminders, "action")}{breakdown ? ` · ${breakdown}` : ""}. Untick anything you want left out. Nothing runs until you approve.</p></div>
      <div className="dp-banner-actions">{addButton}<button type="button" className="dp-btn" data-kind="primary" data-size="lg" disabled={busy === "approve-plan" || included.length === 0} onClick={approve}>{busy === "approve-plan" && <Loader2 size={16} className="sm-spin" />}Approve plan</button></div>
    </section>}
    {run && !pending && <section className="dp-banner" data-tone={run.status === "failed" ? "error" : undefined} role="status">
      <div><p className="dp-banner-title">{preparing ? "Your AI Manager is preparing today’s plan" : run.status === "failed" ? "Today’s run failed" : approval === "approved" ? "Today’s plan is approved" : "Today’s plan"}</p>
        <p className="dp-banner-text">{preparing ? "Reading your CRM and writing today’s strategy. Actions appear here in a minute or two."
          : run.status === "failed" ? "Choose “Run now” to try again."
          : approval === "approved" ? `Approved${run.approval.by ? ` by ${run.approval.by}` : ""} at ${clock(run.approval.at)}. Your agents are working through it.`
          : groups.rows.length ? "Your agents are working through it." : "No calls or emails are planned for today."}</p></div>
      <div className="dp-banner-actions">{addButton}</div>
    </section>}
    {adding && <Modal title="Add to the plan" onClose={() => setAdding(false)}><AddLead wsId={wsId} agents={agents} act={act} onDone={() => setAdding(false)} /></Modal>}

    <div className="dp-split">
      <div className="dp-col">
        {groups.requests.map((item) => <section key={item.id} id={`item-${item.id}`} className="dp-card dp-request">
          <p className="dp-eyebrow">NEEDS YOU · LEAD REQUEST</p>
          <p className="dp-request-title"><Link to={leadLink(item.lead_id)}>{item.lead_name}</Link> asked: {(item.payload?.requests || []).length === 1 ? `“${item.payload.requests[0]}”` : ""}</p>
          {(item.payload?.requests || []).length > 1 && <ul className="dp-request-list">{item.payload.requests.map((text) => <li key={text}>“{text}”</li>)}</ul>}
          <p className="dp-request-help">Write your answer. It is emailed to the lead.</p>
          <label><span className="dp-hidden">Your answer to {item.lead_name}</span>
            <textarea rows={2} className="dp-input" value={drafts[item.id]?.message || ""} onChange={(e) => draft(item.id, { message: e.target.value })} placeholder="Write your answer here…" /></label>
          <div className="dp-row-actions">
            <button type="button" className="dp-btn" data-kind="primary" disabled={busy === `reply-${item.id}` || (drafts[item.id]?.message || "").trim().length < 2} onClick={() => action(item.id, "reply", { message: drafts[item.id].message })}>{busy === `reply-${item.id}` && <Loader2 size={14} className="sm-spin" />}Send answer</button>
            <button type="button" className="dp-btn" onClick={() => action(item.id, "done", { note: "Handled outside the app." })}>I handled it myself</button>
          </div>
        </section>)}

        <section aria-label="Today’s actions" className="dp-card dp-actions">
          <div className="dp-actions-head"><h2>For you and your team</h2><span>Edit an action to change it, give it to another agent, or mark it done</span></div>
          {groups.rows.length === 0 ? <p className="dp-empty">{preparing ? "Actions appear here once the strategy is written." : run ? "No calls, emails or reminders in this plan." : "Nothing is planned yet."}</p> : <ol>
            {display.map((entry) => (entry.items ? <li key={entry.key} data-off={entry.items.every((item) => left.has(item.id)) || undefined}>
              <div className="dp-item">
                {pending && entry.status === "awaiting_approval"
                  ? <input type="checkbox" checked={entry.items.some((item) => !left.has(item.id))} onChange={() => toggleMany(entry.items)} aria-label={`Include these ${entry.items.length} leads in the plan`} />
                  : <span className="dp-tick" data-tone={(STATUS[entry.status] || [])[1]} aria-hidden="true">{entry.status === "done" || entry.status === "scheduled" ? "✓" : ""}</span>}
                <span className="dp-time">{clock(entry.items[0].scheduled_for) || "—"}</span>
                <span className="dp-what">
                  <span className="dp-line"><span className="dp-pill" data-kind={entry.kind}>{KIND[entry.kind]}</span><b>{entry.items.length} leads</b><span className="dp-agent">· {entry.agent}</span>
                    {STATUS[entry.status] && !(pending && entry.status === "awaiting_approval") && <span className="dp-pill" data-tone={STATUS[entry.status][1]}>{STATUS[entry.status][0]}</span>}</span>
                  <span className="dp-why">{entry.items.slice(0, 4).map((item) => item.lead_name).join(", ")}{entry.items.length > 4 ? ` and ${entry.items.length - 4} more` : ""}</span>
                </span>
                <span className="dp-item-actions"><button type="button" className="dp-mini" aria-expanded={opened.has(entry.key)} aria-label={`Edit these ${entry.items.length} actions`} onClick={() => openGroup(entry.key)}>{opened.has(entry.key) ? "Close" : "Edit"}</button></span>
              </div>
              {opened.has(entry.key) && <ol className="dp-group">{entry.items.map(row)}</ol>}
            </li> : row(entry)))}
          </ol>}
        </section>
      </div>

      <div className="dp-col">
        <section className="dp-card">
          <div className="dp-card-head"><h2>Meetings</h2>{data.connectors?.calendar?.connected ? null : <Link to={`${base}/settings/voice`}>Connect a calendar</Link>}</div>
          {groups.meetings.length === 0 ? <p className="dp-muted">When a lead asks for a meeting on a call, it is arranged and shown here.</p>
            : <ul className="dp-meetings">{groups.meetings.map((meeting) => <MeetingRow key={meeting.id} meeting={meeting} wsId={wsId} zone={zone} when={when} act={act} busy={busy} leadLink={leadLink} />)}</ul>}
        </section>
        <section className="dp-card">
          <div className="dp-card-head"><h2>How today’s plan was made</h2></div>
          {!run ? <p className="dp-muted">Every day at {settings.run_time} your AI Manager reads the CRM — yesterday’s calls, replies and follow-ups — writes the day’s strategy and emails you the plan to approve.</p> : <>
            <p className="dp-muted">{planner} read your CRM at {clock(run.created_at)}{run.trigger === "manual" ? " (run by you)" : ""} — yesterday’s calls, replies and follow-ups — and {run.strategy ? "wrote today’s strategy." : "is writing today’s strategy."}{" "}
              {run.report?.sent ? `The plan was also emailed to ${run.report.to}; you can approve it from the email.` : run.status === "completed" && run.report?.error ? `The email could not be sent: ${run.report.error}` : ""}
              {run.strategy_source === "rules" && " The AI model was unavailable, so this plan was built from your CRM rules."}</p>
            {run.strategy && <div className="dp-strategy"><p className="dp-strategy-title">{run.strategy.headline}</p><p className="dp-muted">{run.strategy.summary}</p>
              {run.strategy.focus?.length > 0 && <ul>{run.strategy.focus.map((text) => <li key={text}>{text}</li>)}</ul>}
              {run.strategy.risks?.length > 0 && <ul data-tone="warn">{run.strategy.risks.map((text) => <li key={text}>{text}</li>)}</ul>}</div>}
            {(run.stats?.resting > 0 || run.deferred > 0) && <p className="dp-muted dp-small">{run.stats?.resting > 0 && `${plural(run.stats.resting, "lead")} left alone today. `}{run.deferred > 0 && `${plural(run.deferred, "lead")} moved to tomorrow because of today’s limits or calling hours.`}</p>}
          </>}
          <p className="dp-small"><Link to={`${base}/agents/autonomy`}>Change the run time</Link> · <Link to={`${base}/agents`}>AI crew</Link></p>
        </section>
      </div>
    </div>
  </div>;
}

/** Change how, by whom and when a planned action is done, and what its email says. */
export function ActionEditor({ item, agents, wsId, zone, act, onClose, onRemove, quick = [], busy = "" }) {
  const kinds = (item.allowed?.length ? item.allowed : [item.kind]).filter((kind) => kind === "task" || agentsFor(agents, item, kind).length > 0 || kind === item.kind);
  const [kind, setKind] = useState(item.kind);
  const [agentId, setAgentId] = useState(item.agent_id || "");
  const [when, setWhen] = useState(item.scheduled_for ? zonedInput(item.scheduled_for, zone) : "");
  const [subject, setSubject] = useState(item.payload?.subject || "");
  const [body, setBody] = useState(item.payload?.body || "");
  const choices = kind === "task" ? [] : agentsFor(agents, item, kind);

  const save = async () => {
    const changes = {};
    if (kind !== item.kind) changes.kind = kind;
    const chosen = kind === "task" ? "" : (choices.some((agent) => agent.id === agentId) ? agentId : choices[0]?.id || "");
    if (chosen && chosen !== (item.agent_id || "")) changes.agent_id = chosen;
    if (kind !== "task" && when && when !== (item.scheduled_for ? zonedInput(item.scheduled_for, zone) : "")) {
      try { changes.scheduled_for = inputToUtc(when, zone); } catch (err) { toast.error(err.message); return; }
    }
    if (kind === "email" && item.kind === "email") {
      if (subject.trim() && subject !== item.payload?.subject) changes.subject = subject;
      if (body.trim() && body !== item.payload?.body) changes.body = body;
    }
    if (!Object.keys(changes).length) { onClose(); return; }
    if (await act(`edit-${item.id}`, () => api.patch(`/workspaces/${wsId}/ai-ops/actions/${item.id}`, changes), "Plan updated")) onClose();
  };

  // A reminder that can only stay a reminder has nothing to change: it can be marked done or dismissed.
  const fixed = item.status === "suggested" && kinds.every((value) => value === "task");
  const quickRow = quick.length > 0 && <div className="dp-row-actions dp-quick">{quick.map((entry) => <button key={entry.label} type="button" className="dp-btn" data-kind={entry.primary ? "primary" : undefined} disabled={Boolean(busy)} onClick={entry.run}>{entry.label}</button>)}
    {fixed && <button type="button" className="dp-btn" onClick={onClose}>Close</button>}</div>;
  if (fixed) return <div className="dp-editor">{quickRow}</div>;

  return <div className="dp-editor">
    {quickRow}
    <div className="dp-fields">
      <label className="dp-field">Action
        <select className="dp-input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Action type">
          {kinds.map((value) => <option key={value} value={value}>{value === "task" ? "Leave it to me (no AI action)" : KIND[value]}</option>)}
        </select></label>
      {kind !== "task" && <label className="dp-field">Agent
        <select className="dp-input" value={choices.some((agent) => agent.id === agentId) ? agentId : choices[0]?.id || ""} onChange={(e) => setAgentId(e.target.value)} aria-label="Agent">
          {choices.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </select></label>}
      {kind !== "task" && <label className="dp-field">Time ({zone.replaceAll("_", " ")})
        <input className="dp-input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Planned time" /></label>}
    </div>
    {kind === "email" && item.kind === "email" && <>
      <input className="dp-input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} aria-label="Email subject" />
      <textarea className="dp-input" rows={7} value={body} onChange={(e) => setBody(e.target.value)} maxLength={3000} aria-label="Email message" />
    </>}
    {kind === "email" && item.kind !== "email" && <p className="dp-muted dp-small">A standard email is prepared. Open the action again to edit its wording.</p>}
    <div className="dp-row-actions"><button type="button" className="dp-btn" data-kind="primary" onClick={save}>Save changes</button><button type="button" className="dp-btn" onClick={onClose}>Cancel</button>
      {onRemove && <button type="button" className="dp-btn" data-kind="ghost" onClick={onRemove}>Remove from the plan</button>}</div>
  </div>;
}

/** Put a lead the AI did not pick into today's plan. */
function AddLead({ wsId, agents, act, onDone }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [lead, setLead] = useState(null);
  const [kind, setKind] = useState("call");
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return undefined; }
    let live = true;
    const timer = setTimeout(() => api.get(`/workspaces/${wsId}/crm/leads`, { params: { search: query.trim(), page: 1, limit: 6 } })
      .then(({ data }) => { if (live) setResults(data.items || []); }).catch(() => { if (live) setResults([]); }), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [query, wsId]);

  const name = (item) => item.field_values?.full_name || item.field_values?.email || item.field_values?.phone || "Unnamed lead";
  const add = async () => {
    const saved = await act("add-lead", () => api.post(`/workspaces/${wsId}/ai-ops/plan/actions`, { lead_id: lead.id, kind, reason }), `${name(lead)} added to the plan`);
    if (saved) onDone();
  };

  return <section className="dp-card dp-add" aria-label="Add to the plan">
    {!lead ? <>
      <label className="dp-field">Find a lead
        <input className="dp-input" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, phone or email" /></label>
      {results.length > 0 && <ul className="dp-results">{results.map((item) => <li key={item.id}><button type="button" onClick={() => setLead(item)}><span>{name(item)}</span><span>{item.status_label || item.status}</span></button></li>)}</ul>}
      {query.trim().length >= 2 && results.length === 0 && <p className="dp-muted dp-small">No leads match.</p>}
      <div className="dp-row-actions"><button type="button" className="dp-btn" onClick={onDone}>Cancel</button></div>
    </> : <>
      <p className="dp-add-lead"><b>{name(lead)}</b><button type="button" className="sm-link" onClick={() => setLead(null)}>Choose another</button></p>
      <div className="dp-fields" data-cols="2">
        <label className="dp-field">Action
          <select className="dp-input" value={kind} onChange={(e) => setKind(e.target.value)}><option value="call">AI call</option><option value="email">Email</option><option value="task">Reminder for me</option></select></label>
        <label className="dp-field">Why (optional)
          <input className="dp-input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="For example: met at the expo, wants a call back" /></label>
      </div>
      {kind !== "task" && agents.every((agent) => !agent.enabled || !agent.actions.includes(kind)) && <p className="dp-small dp-warn">No active agent can do this. Switch one on in AI crew first.</p>}
      <div className="dp-row-actions"><button type="button" className="dp-btn" data-kind="primary" onClick={add}>Add to the plan</button><button type="button" className="dp-btn" onClick={onDone}>Cancel</button></div>
    </>}
  </section>;
}

function MeetingRow({ meeting, wsId, zone, when, act, busy, leadLink }) {
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const [time, setTime] = useState(meeting.start ? zonedInput(meeting.start, zone) : "");
  const [note, setNote] = useState("");
  const [callLead, setCallLead] = useState(true);
  const confirmed = meeting.status === "confirmed";
  const save = async (useNewTime) => {
    let start;
    try { start = useNewTime ? inputToUtc(time, zone) : undefined; } catch (err) { toast.error(err.message); return; }
    const result = await act(`meeting-${meeting.id}`, () => api.post(`/workspaces/${wsId}/ai-ops/meetings/${meeting.id}/confirm`, { start, note, call_lead: callLead }),
      (r) => (r.data.conflict ? "Saved, but this time overlaps something else in your calendar"
        : r.data.lead_call === "queued" ? `Saved. The lead ${r.data.lead_notified ? "has been emailed and " : ""}will be called to agree the new time.`
        : r.data.lead_notified ? "Saved. The lead has been emailed." : "Saved. The lead has no email, so tell them by phone."));
    if (result) setChanging(false);
  };
  const contact = [meeting.lead_phone, meeting.lead_email].filter(Boolean).join(" · ");
  const replyText = meeting.lead_reply === "accepted" ? "The lead agreed to this time on a call."
    : meeting.lead_reply === "declined" ? "On a call the lead said they no longer want this meeting. Cancel it if you agree."
    : meeting.lead_reply === "other_time" ? `On a call the lead asked for a different time${meeting.lead_reply_text ? `: “${meeting.lead_reply_text}”` : "."}` : "";
  const sub = [meeting.start ? when(meeting.start) : meeting.status === "link_sent" ? "Waiting for the lead to pick a time" : "No time chosen yet", meeting.topic].filter(Boolean).join(" · ");
  return <li id={`item-${meeting.id}`}>
    <div className="dp-meeting">
      <span><b><Link to={leadLink(meeting.lead_id)}>{meeting.lead_name}</Link></b><span>{sub}</span></span>
      {confirmed ? <span className="dp-pill" data-tone="ok">Confirmed</span>
        : meeting.start ? <button type="button" className="dp-btn" data-kind="primary" disabled={busy === `meeting-${meeting.id}`} onClick={() => save(false)}>Confirm this time</button>
        : <span className="dp-pill" data-tone="warn">{meeting.status === "link_sent" ? "Booking link sent" : "Needs a time"}</span>}
    </div>
    <button type="button" className="sm-link dp-small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide details" : "Details and changes"}</button>
    {open && <div className="dp-meeting-more">
      {meeting.start && <p>{meeting.duration_minutes} min{contact ? ` · ${contact}` : ""}{meeting.lead_stage ? ` · ${meeting.lead_stage}` : ""}</p>}
      {meeting.call_summary && <p>From the call: {meeting.call_summary}</p>}
      {meeting.requested_text && <p>The lead said: “{meeting.requested_text}”</p>}
      {meeting.awaiting_lead_reply && <p className="dp-warn">The Follow-up Agent is calling the lead to agree this time. You will be emailed their answer.</p>}
      {!meeting.awaiting_lead_reply && replyText && <p>{replyText}</p>}
      {meeting.call_note && <p>{meeting.call_note}</p>}
      {meeting.meeting_link && <p><a href={meeting.meeting_link} target="_blank" rel="noreferrer">Join link</a></p>}
      {meeting.slot_note && <p>{meeting.slot_note}</p>}
      {meeting.calendar_error && <p role="alert" className="dp-warn">{meeting.calendar_error}</p>}
      {confirmed && <p>{meeting.lead_notified ? "The lead has been emailed this time." : "The lead has not been emailed (no email address). Confirm by phone."}{meeting.calendar_link && <> · <a href={meeting.calendar_link} target="_blank" rel="noreferrer">Open in calendar</a></>}</p>}
      {changing && <div className="dp-fields" data-cols="1">
        <label className="dp-field">New time ({zone.replaceAll("_", " ")})<input className="dp-input" type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="dp-field">Note for the lead (optional)<input className="dp-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
        <label className="dp-check"><input type="checkbox" checked={callLead} onChange={(e) => setCallLead(e.target.checked)} /><span>Also have the Follow-up Agent call the lead to agree the new time. If they ask for another time, you are emailed and decide.</span></label>
      </div>}
      <div className="dp-row-actions">{changing
        ? <><button type="button" className="dp-btn" data-kind="primary" disabled={!time || busy === `meeting-${meeting.id}`} onClick={() => save(true)}>{callLead ? "Save, email and call the lead" : "Save and email the lead"}</button><button type="button" className="dp-btn" onClick={() => setChanging(false)}>Back</button></>
        : <><button type="button" className="dp-btn" onClick={() => setChanging(true)}>{meeting.start ? "Choose a different time" : meeting.status === "link_sent" ? "Set the time myself" : "Choose a time"}</button>
          <button type="button" className="dp-btn" data-kind="ghost" onClick={() => act(`cancel-${meeting.id}`, () => api.post(`/workspaces/${wsId}/ai-ops/meetings/${meeting.id}/cancel`, { notify_lead: true }), "Meeting cancelled")}>Cancel meeting</button></>}</div>
    </div>}
  </li>;
}
