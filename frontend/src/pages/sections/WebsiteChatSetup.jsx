import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import { formatDateTime } from "../../lib/timezone";
import Modal from "../../components/Modal";
import { apiBase } from "../../components/landingForms/InstallPanel";
import "./LeadSources.css";
import { Rows, Card } from "../../components/Skeleton";
import CalendarConnect from "../../components/CalendarConnect";
import ThemePicker from "../../components/ThemePicker";

export const chatUrl = (key) => `${window.location.origin}/chat/${key}`;
const check = (label, checked, onChange, hint) => <label className="ls-field" style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
  <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} style={{ marginTop: 3 }} />
  <span>{label}{hint && <span className="ls-text" style={{ display: "block" }}>{hint}</span>}</span></label>;

const blank = () => ({ name: "Website chat", allowed_origins: [], booking_page_id: "", booking_enabled: true, voice_enabled: true, call_me_enabled: false, default_country: "IN",
  appearance: { title: "Chat with us", greeting: "Hi! How can I help you today?", mode: "auto", accent: "#FF5A1F", radius: "rounded", font: "inherit", position: "right" },
  defaults: { source_label: "Website chat", tags: [], trigger_ai_call: false }, status: "active" });

function Editor({ wsId, widget, pages, callingReady, onClose, onSaved }) {
  const [draft, setDraft] = useState(() => (widget ? JSON.parse(JSON.stringify(widget)) : blank()));
  const [origins, setOrigins] = useState((widget?.allowed_origins || []).join(", "));
  const [tags, setTags] = useState((widget?.defaults?.tags || []).join(", "));
  const [saving, setSaving] = useState(false);
  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const setIn = (group, patch) => setDraft((current) => ({ ...current, [group]: { ...current[group], ...patch } }));
  const save = async () => {
    setSaving(true);
    const split = (value) => value.split(",").map((item) => item.trim()).filter(Boolean);
    const body = { ...draft, allowed_origins: split(origins), defaults: { ...draft.defaults, tags: split(tags) } };
    ["id", "widget_key", "stats", "workspace_id", "created_at", "updated_at"].forEach((key) => delete body[key]);
    body.appearance = { ...body.appearance }; delete body.appearance.theme;
    try {
      const { data } = widget ? await api.patch(`/workspaces/${wsId}/website-chat/${widget.id}`, body) : await api.post(`/workspaces/${wsId}/website-chat`, body);
      toast.success(widget ? "Chat saved" : "Chat created"); onSaved(data);
    } catch (err) { toast.error(formatError(err.response?.data?.detail)); }
    finally { setSaving(false); }
  };
  return <Modal title={widget ? `Edit “${widget.name}”` : "New website chat"} size="lg" onClose={onClose} locked={saving}
    footer={<><button type="button" className="st-btn" onClick={onClose} disabled={saving}>Cancel</button>
      <button type="button" className="st-btn" data-kind="primary" onClick={save} disabled={saving}>{saving ? "Saving…" : widget ? "Save" : "Create chat"}</button></>}>
    <div className="ed-grid2">
      <label className="ls-field">Name (only you see it)<input className="sm-input" value={draft.name} maxLength={80} onChange={(event) => set({ name: event.target.value })} /></label>
      <label className="ls-field">Heading<input className="sm-input" value={draft.appearance.title} maxLength={60} onChange={(event) => setIn("appearance", { title: event.target.value })} /></label>
    </div>
    <label className="ls-field">First message<textarea className="sm-input" rows={2} value={draft.appearance.greeting} maxLength={300} onChange={(event) => setIn("appearance", { greeting: event.target.value })} /></label>

    <div className="ls-field">Look
      <ThemePicker kind="chat" value={draft.appearance} onChange={(patch) => setIn("appearance", patch)} /></div>

    {check("Book meetings in the chat", draft.booking_enabled, (value) => set({ booking_enabled: value }))}
    {draft.booking_enabled && <CalendarConnect wsId={wsId} why="So the chat offers only your free times and each meeting gets a Google Meet link and an invite." />}

    <details className="mo">
      <summary>More options</summary>
      <div className="mo-body">
        <div className="ed-grid2">
          {draft.booking_enabled && <label className="ls-field">Free times from
            <select className="sm-input" value={draft.booking_page_id} onChange={(event) => set({ booking_page_id: event.target.value })}>
              <option value="">My meeting hours</option>
              {pages.map((page) => <option key={page.id} value={page.id}>{`${page.name}${page.status !== "active" ? " (paused)" : ""}`}</option>)}
            </select></label>}
          <label className="ls-field">Bubble position<select className="sm-input" value={draft.appearance.position} onChange={(event) => setIn("appearance", { position: event.target.value })}><option value="right">Bottom right</option><option value="left">Bottom left</option></select></label>
        </div>
        {check("Voice: visitors can speak and hear the replies", draft.voice_enabled, (value) => set({ voice_enabled: value }), "Uses the visitor's browser. No extra cost.")}
        {check("“Call me now” button", draft.call_me_enabled, (value) => set({ call_me_enabled: value }), callingReady
          ? "Your AI calling agent calls the visitor straight away. Counts like any other AI call."
          : "Your AI calling agent is not set up yet: the number is saved and you get a notification to call back.")}
        <label className="ls-field">Allowed websites<input className="sm-input" value={origins} onChange={(event) => setOrigins(event.target.value)} placeholder="Any website (e.g. mysite.com, shop.mysite.com)" /></label>
        <div className="ed-grid2">
          <label className="ls-field">Source shown on the lead<input className="sm-input" value={draft.defaults.source_label} maxLength={60} onChange={(event) => setIn("defaults", { source_label: event.target.value })} /></label>
          <label className="ls-field">Tags (comma separated)<input className="sm-input" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="e.g. Website" /></label>
        </div>
        {check("Also give new leads the AI qualification call", draft.defaults.trigger_ai_call, (value) => setIn("defaults", { trigger_ai_call: value }))}
        <p className="ls-text">A lead is saved only when a visitor gives a phone number or email; the whole conversation is kept on it.</p>
      </div>
    </details>
  </Modal>;
}

function GetCode({ widget, onClose, onRotate }) {
  const script = `<!-- SalesMars website chat: ${widget.name} -->\n<script src="${apiBase()}/embed/chat.js" data-key="${widget.widget_key}" async></script>`;
  const copy = async (value, done) => { try { await navigator.clipboard.writeText(value); toast.success(done); } catch { toast.error("Select the text and copy it"); } };
  return <Modal title={`Put “${widget.name}” on your website`} subtitle="Paste the script once, just before </body>. A chat bubble appears in the corner of every page." size="lg" onClose={onClose}
    footer={<button type="button" className="st-btn" data-kind="primary" onClick={onClose}>Done</button>}>
    {widget.status !== "active" && <p className="ls-notice" data-tone="warn">This chat is switched off, so the bubble does not appear. Switch it on first.</p>}
    <div className="ls-code"><div className="ls-code-head"><p>Script</p><button type="button" className="st-btn" onClick={() => copy(script, "Copied to clipboard")}>Copy</button></div>
      <p>Works on any site that allows a script tag (WordPress, Webflow, Shopify, Wix custom code, your own HTML).</p><pre><code>{script}</code></pre></div>
    <div className="ls-code"><div className="ls-code-head"><p>Try it</p><a className="st-btn" href={chatUrl(widget.widget_key)} target="_blank" rel="noreferrer">Open the chat</a></div>
      <p>Opens the chat on its own page, as visitors see it. Messages you send there are real conversations.</p></div>
    <div className="ls-key"><div><p>Chat key</p><p>{widget.widget_key}</p></div><button type="button" className="st-btn" onClick={onRotate}>Change key</button></div>
    <p className="st-muted">Changing the key stops the old script straight away.</p>
  </Modal>;
}

function Conversations({ wsId, widget, onClose }) {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => {
    api.get(`/workspaces/${wsId}/website-chat/${widget.id}/conversations`).then(({ data }) => setRows(data.items || [])).catch(() => setRows([]));
  }, [wsId, widget.id]);
  const show = async (row) => {
    try { const { data } = await api.get(`/workspaces/${wsId}/website-chat/${widget.id}/conversations/${row.id}`); setOpen(data); }
    catch (err) { toast.error(formatError(err.response?.data?.detail)); }
  };
  if (open) {
    return <Modal title={open.contact?.name || "Visitor"} subtitle={[open.contact?.phone, open.contact?.email, open.page_url].filter(Boolean).join(" · ")} size="lg" onClose={onClose}
      footer={<><button type="button" className="st-btn" onClick={() => setOpen(null)}>Back</button>{open.lead_id && <Link className="st-btn" data-kind="primary" to={`/app/w/${wsId}/leads/${open.lead_id}`}>Open lead</Link>}</>}>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {open.transcript.map((line, index) => <li key={index} style={{ alignSelf: line.role === "visitor" ? "flex-end" : "flex-start", maxWidth: "85%" }}>
          <p className="ls-text" style={{ margin: 0 }}>{line.role === "visitor" ? "Visitor" : "AI"} · {formatDateTime(line.at)}</p>
          <p style={{ margin: 0, padding: "8px 12px", borderRadius: 12, whiteSpace: "pre-wrap", background: line.role === "visitor" ? "rgba(255,90,31,.18)" : "rgba(127,127,127,.14)" }}>{line.text}</p>
        </li>)}
      </ol>
    </Modal>;
  }
  return <Modal title={`Conversations · ${widget.name}`} size="lg" onClose={onClose} footer={<button type="button" className="st-btn" onClick={onClose}>Close</button>}>
    {!rows ? <div className="sk-stack" role="status" aria-label="Loading"><Rows count={3} rowHeight={52} avatar={false} /></div> : !rows.length ? <div className="ls-empty">No conversations yet. Put the chat on your website, or open it from “Get code” to try it.</div>
      : <div className="st-scroll"><table className="ls-table">
        <thead><tr><th scope="col">Visitor</th><th scope="col">Last message</th><th scope="col">Result</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <td>{row.contact?.name || "Visitor"}<span>{[row.contact?.phone, row.contact?.email].filter(Boolean).join(" · ") || "no details given"}</span><span>{formatDateTime(row.updated_at)}</span></td>
          <td>{row.last_visitor_message}<span>{row.messages} messages</span></td>
          <td>{row.booked ? <span className="st-pill" data-tone="ok">Meeting booked</span> : row.lead_id ? <span className="st-pill" data-tone="ok">Lead saved</span> : <span className="st-pill">Chat only</span>}
            {row.call && <span>{row.call.ok ? "Call placed" : "Call could not start"}</span>}</td>
          <td><button type="button" className="st-btn" onClick={() => show(row)}>Read</button></td>
        </tr>)}</tbody></table></div>}
  </Modal>;
}

/** Settings › Lead sources › Website chat: chat widgets, their script and their conversations. */
export default function WebsiteChatSetup() {
  const { ws } = useOutletContext();
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const [code, setCode] = useState(null);
  const [talks, setTalks] = useState(null);
  const load = useCallback(() => {
    api.get(`/workspaces/${ws.id}/website-chat`).then(({ data: body }) => setData(body)).catch(() => setData({ items: [], booking_pages: [], calling_ready: false }));
  }, [ws.id]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (widget) => {
    try { await api.patch(`/workspaces/${ws.id}/website-chat/${widget.id}`, { status: widget.status === "active" ? "paused" : "active" }); load(); }
    catch (err) { toast.error(formatError(err.response?.data?.detail)); }
  };
  const remove = async (widget) => {
    if (!window.confirm(`Delete “${widget.name}”? The bubble disappears from your website. Leads and meetings already saved stay.`)) return;
    try { await api.delete(`/workspaces/${ws.id}/website-chat/${widget.id}`); load(); } catch (err) { toast.error(formatError(err.response?.data?.detail)); }
  };
  const rotate = async (widget) => {
    if (!window.confirm("Change the key? The current script stops working straight away.")) return;
    try { const { data: next } = await api.post(`/workspaces/${ws.id}/website-chat/${widget.id}/rotate-key`); setCode(next); load(); }
    catch (err) { toast.error(formatError(err.response?.data?.detail)); }
  };

  if (!data) return <div className="sk-stack" role="status" aria-label="Loading"><Card height={120} lines={2} /><Card height={220} lines={4} /></div>;
  const pageName = (id) => data.booking_pages.find((page) => page.id === id)?.name;
  return <div>
    <p className="ls-notice" data-tone="ok">Answered by the <Link to={`/app/w/${ws.id}/agents`}>Website chat agent</Link> of your AI crew, from your Business brain and what you teach it. AI replies count towards your AI credits.</p>
    <div className="st-head" style={{ marginTop: 12 }}><h2 style={{ fontSize: 16 }}>Chats</h2>
      <button type="button" className="st-btn" data-kind="primary" onClick={() => setEditing("new")}>New chat</button></div>
    {!data.items.length ? <div className="ls-empty" style={{ marginTop: 12 }}>No website chat yet. Create one, then paste its script on your website.</div>
      : <ul className="ls-srcs" aria-label="Website chats">{data.items.map((widget) => <li key={widget.id} className="ls-src">
        <div className="ls-src-main">
          <p className="ls-src-name">{widget.name}<span className="st-pill" data-tone={widget.status === "active" ? "ok" : "warn"}>{widget.status === "active" ? "On" : "Off"}</span></p>
          <p>{[widget.booking_enabled ? `Books meetings${widget.booking_page_id ? ` (${pageName(widget.booking_page_id) || "booking page"})` : ""}` : "No booking", widget.voice_enabled && "voice", widget.call_me_enabled && "Call me now"].filter(Boolean).join(" · ")}
            {widget.allowed_origins?.length ? ` · ${widget.allowed_origins.join(", ")}` : " · any website"}</p>
          <p className="ls-src-facts">{widget.stats?.conversations || 0} conversations · {widget.stats?.leads || 0} leads · {widget.stats?.bookings || 0} meetings{widget.stats?.last_message_at ? ` · last ${formatDateTime(widget.stats.last_message_at)}` : ""}</p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button type="button" className="st-btn" data-kind="primary" onClick={() => setCode(widget)}>Get code</button>
          <button type="button" className="st-btn" onClick={() => setTalks(widget)}>Conversations</button>
          <button type="button" className="st-btn" onClick={() => setEditing(widget)}>Edit</button>
          <button type="button" className="st-btn" onClick={() => toggle(widget)}>{widget.status === "active" ? "Switch off" : "Switch on"}</button>
          <button type="button" className="st-btn" onClick={() => remove(widget)}>Delete</button>
        </div>
      </li>)}</ul>}
    {editing && <Editor wsId={ws.id} widget={editing === "new" ? null : editing} pages={data.booking_pages} callingReady={data.calling_ready} onClose={() => setEditing(null)}
      onSaved={(saved) => { const created = editing === "new"; setEditing(null); load(); if (created) setCode(saved); }} />}
    {code && <GetCode widget={code} onClose={() => setCode(null)} onRotate={() => rotate(code)} />}
    {talks && <Conversations wsId={ws.id} widget={talks} onClose={() => setTalks(null)} />}
  </div>;
}
