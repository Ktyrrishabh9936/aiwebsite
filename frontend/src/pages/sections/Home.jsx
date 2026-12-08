import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { cachedGet } from "../../lib/cache";
import { useAuth } from "../../context/AuthContext";
import { useAiStatus, aiErrorMessage } from "../../components/AiStatus";
import { ChatText } from "../../components/ChatText";
import { conversationId, loadManagerConversation, newManagerId } from "../../lib/managerAgent";
import { ProposalCard, SavedPills, withRunEvent } from "../../components/ManagerProposal";
import "../../styles/salesmars.css";
import "./Home.css";

const SUGGESTIONS = ["Plan my day", "Move cold leads to Lost", "How is this month going?"];
const spark = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FF9A30" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>;
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const dayKey = (value, zone) => new Date(value).toLocaleDateString("en-CA", { timeZone: zone });
// The app adds "[Workspace section: …]" to messages sent from other pages; the chat shows only what was typed.
const withoutContext = (text = "") => text.replace(/^(\[(Workspace section|Viewing lead id):[^\]]*\]\s*)+/, "");
// The pipeline card shows the five design stages when the workspace has them, whatever else it added.
const PIPELINE = [/^new$/i, /qualified/i, /meeting/i, /proposal/i, /^won$|customer/i];

export function pipelineStages(states) {
  const open = states.filter((state) => state.key !== "lost");
  const found = PIPELINE.map((pattern) => open.find((state) => pattern.test(state.key))).filter(Boolean);
  return found.length >= 3 ? [...new Set(found)] : open.slice(0, 5);
}

/** Phone: one compact card per email, and one card for all the calls that wait (HomePhone board). */
function PhoneApprovals({ waiting, time, busy, to, onApprove, onSkip }) {
  const emails = waiting.filter((item) => item.kind === "email").slice(0, 2);
  const calls = waiting.filter((item) => item.kind === "call");
  if (emails.length + calls.length === 0) return null;
  const at = calls[0]?.scheduled_for ? ` AT ${time(calls[0].scheduled_for).toUpperCase()}` : "";
  return <div className="hm-phone-approvals">
    {emails.map((item) => <div key={item.id} className="hm-papproval">
      <p>APPROVE · EMAIL TO {(item.lead_name || "LEAD").toUpperCase()}</p><p>{item.payload?.subject || "Email"}</p>
      <div><button type="button" className="hm-btn" data-kind="primary" disabled={busy} onClick={() => onApprove([item])}>Approve</button><Link className="hm-btn" to={to}>Review</Link></div>
    </div>)}
    {calls.length > 0 && <div className="hm-papproval">
      <p>APPROVE · CALL {calls.length === 1 ? (calls[0].lead_name || "LEAD").toUpperCase() : `${calls.length} LEADS`}{at}</p>
      <p data-muted>{calls.length === 1 ? calls[0].reason || calls[0].purpose_label || "AI call" : `${calls.slice(0, 4).map((item) => item.lead_name).join(", ")}${calls.length > 4 ? ` and ${calls.length - 4} more` : ""}`}</p>
      <div><button type="button" className="hm-btn" data-kind="primary" disabled={busy} onClick={() => onApprove(calls)}>{calls.length === 1 ? "Yes, schedule the call" : "Yes, call them"}</button>
        <button type="button" className="hm-btn" disabled={busy} onClick={() => onSkip(calls)}>Not now</button></div>
    </div>}
  </div>;
}

function AiMessage({ label, children }) {
  return <div className="hm-ai"><span className="hm-ai-mark">{spark}</span><div className="hm-ai-body">{label && <p className="hm-ai-label">{label}</p>}{children}</div></div>;
}

/** One action of today's plan that waits for the owner. */
function Approval({ item, time, busy, onApprove, onSkip, editTo }) {
  const email = item.kind === "email";
  const body = email ? (item.payload?.body || "").replace(/\s+/g, " ").trim() : item.reason;
  return <div className="hm-approval">
    <div className="hm-approval-head"><span>NEEDS YOUR APPROVAL · {email ? "EMAIL" : "CALL"}</span><span>{email ? "To " : ""}{item.lead_name}</span></div>
    <p className="hm-approval-title">{email ? item.payload?.subject || "Email" : `${item.purpose_label || "Call"}${time ? ` at ${time}` : ""}`}</p>
    {body && <p className="hm-approval-text">{email ? `“${body.length > 180 ? `${body.slice(0, 180).trimEnd()}…` : body}”` : body}</p>}
    <div className="hm-approval-actions">
      <button type="button" className="hm-btn" data-kind="primary" disabled={busy} onClick={onApprove}>{email ? "Approve and send" : "Yes, schedule the call"}</button>
      <Link className="hm-btn" to={editTo}>{email ? "Edit" : "Review"}</Link>
      <button type="button" className="hm-btn" data-kind="ghost" disabled={busy} onClick={onSkip}>{email ? "Skip" : "Not now"}</button>
    </div>
  </div>;
}

export default function Home() {
  const { ws, shell } = useOutletContext();
  const { user } = useAuth();
  const aiStatus = useAiStatus(ws);
  const base = `/app/w/${ws.id}`;
  const [plan, setPlan] = useState(null);
  const [states, setStates] = useState([]);
  const [busy, setBusy] = useState("");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [conversation] = useState(() => conversationId(ws.id));
  const feed = useRef(null);
  const zone = plan?.settings?.timezone || shell?.zone || "UTC";

  const load = useCallback(() => cachedGet(`/workspaces/${ws.id}/ai-ops/today`, undefined, (data) => setPlan(data)).catch(() => setPlan((current) => current || { actions: [], meetings: [] })), [ws.id]);
  useEffect(() => { load(); const timer = setInterval(() => { if (!document.hidden) load(); }, 30000); return () => clearInterval(timer); }, [load]);
  useEffect(() => { cachedGet(`/workspaces/${ws.id}/crm/settings`, undefined, (data) => setStates(data.states || [])).catch(() => {}); }, [ws.id]);
  useEffect(() => { if (messages.length) feed.current?.scrollTo?.(0, feed.current.scrollHeight); }, [messages]);
  // The same conversation continues from AI mode and the chat on other pages.
  useEffect(() => {
    let live = true;
    Promise.resolve(loadManagerConversation(ws.id, conversation)).then((data) => {
      if (live && data?.messages?.length) setMessages((current) => (current.length ? current : data.messages.slice(-20).map((message) => ({ role: message.role, content: withoutContext(message.content) }))));
    }).catch(() => { /* A fresh conversation still works. */ });
    return () => { live = false; };
  }, [ws.id, conversation]);

  const time = useCallback((value) => (value ? new Date(value).toLocaleTimeString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }) : ""), [zone]);
  const view = useMemo(() => {
    const actions = (plan?.actions || []).filter((action) => action.status !== "superseded");
    const today = dayKey(new Date(), zone);
    const meetings = (plan?.meetings || []).filter((meeting) => meeting.status !== "cancelled" && meeting.start && dayKey(meeting.start, zone) === today);
    const byAgent = new Map();
    actions.filter((action) => ["call", "email"].includes(action.kind) && ["scheduled", "awaiting_approval"].includes(action.status))
      .forEach((action) => { const key = `${action.agent_name || "AI Manager"}|${action.kind}`; byAgent.set(key, [...(byAgent.get(key) || []), action]); });
    return {
      waiting: actions.filter((action) => action.status === "awaiting_approval" && ["call", "email"].includes(action.kind)),
      requests: actions.filter((action) => action.status === "awaiting_admin"),
      meetings,
      agentLines: [...byAgent.entries()].slice(0, 3).map(([key, rows]) => {
        const [agent, kind] = key.split("|");
        return `${agent} ${kind === "call" ? "calls" : "emails"} ${plural(rows.length, "lead")}${rows[0].scheduled_for ? ` from ${time(rows[0].scheduled_for)}` : ""}`;
      }),
    };
  }, [plan, zone, time]);
  const needs = view.waiting.length + view.requests.length;

  const counts = shell?.analytics?.status_counts || {};
  const stages = pipelineStages(states.length ? states : [{ key: "new", label: "New" }]).map((state) => ({ ...state, count: counts[state.key] || 0 }));
  const top = Math.max(1, ...stages.map((stage) => stage.count));
  const qualified = stages.filter((stage) => /qualified/i.test(stage.key)).reduce((sum, stage) => sum + stage.count, 0);
  const newToday = shell?.analytics?.today_totals?.leads || 0;

  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: zone, hour: "2-digit", hour12: false }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = (user?.name || "").trim().split(" ")[0];
  const runToday = plan?.run?.created_at && dayKey(plan.run.created_at, zone) === dayKey(new Date(), zone);

  const act = async (key, request, success) => {
    setBusy(key);
    try { await request(); if (success) toast.success(success); await load(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    finally { setBusy(""); }
  };

  const actAll = (rows, verb, success) => act(`${verb}-all`, async () => { for (const row of rows) await api.post(`/workspaces/${ws.id}/ai-ops/actions/${row.id}/${verb}`); }, success);

  const send = async (text) => {
    const message = (text ?? input).trim();
    if (!message || streaming || aiStatus.state === "checking") return;
    const history = messages.slice(-6).map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: "user", content: message }, { role: "assistant", content: "" }]);
    setInput(""); setStreaming(true);
    const reply = (content) => setMessages((current) => [...current.slice(0, -1), { ...current.at(-1), role: "assistant", content }]);
    const onEvent = (event) => setMessages((current) => [...current.slice(0, -1), withRunEvent(current.at(-1), event)]);
    try {
      await aiStatus.run(message, history, reply, { agentMode: true, conversationId: conversation, requestId: newManagerId(), onEvent });
      load(); shell?.reloadCounts?.();
    } catch (e) { reply(aiErrorMessage(e)); }
    finally { setStreaming(false); }
  };

  // A request handed over from another page (?ask=…) is sent once, then taken out of the address so a reload does not send it again.
  const [params, setParams] = useSearchParams();
  const ask = params.get("ask");
  const asked = useRef("");
  useEffect(() => {
    if (!ask) { asked.current = ""; return; }
    if (asked.current === ask || streaming || aiStatus.state === "checking") return;
    asked.current = ask;
    setParams((current) => { const next = new URLSearchParams(current); next.delete("ask"); return next; }, { replace: true });
    send(ask);
  });

  return <div className="sm hm">
    <div className="hm-main">
      <section className="hm-chat" aria-label="Chat with your AI Manager">
        <div className="hm-feed" ref={feed}>
          <ul className="hm-tiles" aria-label="Today">
            <li><p>NEW</p><p>{counts.new || 0}</p></li><li><p>QUALIFIED</p><p>{qualified}</p></li><li><p>MEETINGS</p><p>{view.meetings.length}</p></li>
          </ul>
          <p className="hm-stamp">Today, {time(runToday ? plan.run.created_at : new Date())}</p>
          <AiMessage label={<>AI MANAGER<span className="hm-brief-kind"> · {hour < 12 ? "MORNING BRIEF" : "TODAY’S BRIEF"}</span></>}>
            {!plan ? <p className="hm-text"><Loader2 size={16} className="sm-spin" /> Reading today’s plan…</p> : <p className="hm-text">
              {greeting}{firstName ? `, ${firstName}` : ""}. {newToday > 0 ? `${plural(newToday, "new lead")} came in today.` : "No new leads have come in yet today."}{" "}
              <b>{qualified} {qualified === 1 ? "is" : "are"} qualified</b> in your pipeline and <b>{plural(view.meetings.length, "meeting")}</b> {view.meetings.length === 1 ? "is" : "are"} booked for today.{" "}
              {needs > 0 ? `I need you for ${plural(needs, "thing")}.` : runToday ? "Nothing needs your approval right now." : <>Today’s plan isn’t prepared yet. <Link to={`${base}/daily-plan`}>Open today’s plan</Link> to prepare it.</>}
            </p>}
            {view.waiting.slice(0, 2).map((item) => <Approval key={item.id} item={item} time={time(item.scheduled_for)} busy={Boolean(busy)} editTo={`${base}/daily-plan`}
              onApprove={() => act(`approve-${item.id}`, () => api.post(`/workspaces/${ws.id}/ai-ops/actions/${item.id}/approve`), item.kind === "email" ? "Approved. The email goes out at its planned time." : "Approved. The call is scheduled.")}
              onSkip={() => act(`cancel-${item.id}`, () => api.post(`/workspaces/${ws.id}/ai-ops/actions/${item.id}/cancel`), "Skipped for today.")} />)}
            <PhoneApprovals waiting={view.waiting} time={time} busy={Boolean(busy)} to={`${base}/daily-plan`}
              onApprove={(rows) => actAll(rows, "approve", rows.length > 1 ? `Approved. ${plural(rows.length, "call")} scheduled.` : rows[0].kind === "email" ? "Approved. The email goes out at its planned time." : "Approved. The call is scheduled.")}
              onSkip={(rows) => actAll(rows, "cancel", "Skipped for today.")} />
            {(view.waiting.length > 2 || view.requests.length > 0) && <p className="hm-text hm-more">
              {[view.waiting.length > 2 && `${plural(view.waiting.length - 2, "more approval")}`, view.requests.length > 0 && `${plural(view.requests.length, "lead request")} to answer`].filter(Boolean).join(" and ")} in <Link to={`${base}/daily-plan`}>today’s plan</Link>.</p>}
          </AiMessage>
          {messages.map((message, index) => message.role === "user"
            ? <div key={index} className="hm-user">{message.content}</div>
            : <AiMessage key={index}>{message.content ? <div className="hm-text hm-reply"><ChatText text={message.content} /></div> : <p className="hm-text"><Loader2 size={16} className="sm-spin" /> Working on it…</p>}
              {message.proposal && message.content && <ProposalCard chips groups={message.proposal} busy={streaming} onReply={index === messages.length - 1 ? send : null} />}
              {message.content && <SavedPills message={message} />}</AiMessage>)}
        </div>
        <form className="hm-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
          <div className="hm-chips">{SUGGESTIONS.map((text) => <button key={text} type="button" onClick={() => send(text)} disabled={streaming}>{text}</button>)}</div>
          <div className="hm-input"><label><span className="hm-hidden">Message your AI Manager</span>
            <input type="text" value={input} onChange={(event) => setInput(event.target.value)} placeholder="Ask, update leads in bulk, or tell it what to do…" data-short="Ask your AI Manager…" /></label>
            <button type="submit" aria-label="Send" disabled={streaming || !input.trim()}>{streaming ? <Loader2 size={18} className="sm-spin" /> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#100806" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>}</button></div>
        </form>
      </section>

      <aside className="hm-glance" aria-label="Today at a glance">
        <section className="hm-card">
          <div className="hm-card-head"><h2>Today’s plan</h2><Link to={`${base}/daily-plan`}>Open</Link></div>
          <ul className="hm-plan">
            {needs > 0 && <li data-tone="warn"><span><b>{plural(needs, "approval")}</b> waiting for you</span></li>}
            {view.agentLines.map((line, index) => <li key={line} data-tone={index === 0 ? "hot" : undefined}><span>{line}</span></li>)}
            {plan && needs === 0 && view.agentLines.length === 0 && <li><span>{runToday ? "Nothing else is planned for today." : "No plan yet for today."}</span></li>}
          </ul>
        </section>
        <section className="hm-card">
          <div className="hm-card-head"><h2>Pipeline</h2><Link to={`${base}/leads?view=pipeline`}>View board</Link></div>
          <div className="hm-pipe">{stages.map((stage) => <div key={stage.key}><span>{stage.label}</span><span className="hm-bar"><span style={{ width: `${Math.round((stage.count / top) * 100)}%` }} /></span><span>{stage.count}</span></div>)}</div>
        </section>
        <section className="hm-card">
          <div className="hm-card-head"><h2>Meetings today</h2></div>
          {view.meetings.length === 0 ? <p className="hm-empty">No meetings today.</p> : <ul className="hm-meetings">{view.meetings.map((meeting) => <li key={meeting.id}>
            <span><b>{meeting.lead_name}</b><br /><span>{[meeting.topic, meeting.status === "confirmed" ? "confirmed" : "to confirm"].filter(Boolean).join(" · ")}</span></span>
            <span>{new Date(meeting.start).toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" })}</span></li>)}</ul>}
        </section>
      </aside>
    </div>
  </div>;
}
