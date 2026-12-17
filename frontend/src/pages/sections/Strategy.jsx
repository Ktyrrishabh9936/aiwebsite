import { useEffect, useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import Modal from "../../components/Modal";
import { ContextBar, documentMessage, useBrainContext } from "../../components/BrainContextTools";
import "../../styles/salesmars.css";
import "./Brain.css";
import { Bone } from "../../components/Skeleton";

const topics = {
  organisation: "What is your organisation called?",
  offerings: "What do you sell, what does it cost, and why do customers choose it?",
  ideal_customer: "Who is your ideal customer, and what do they need?",
  lead_sources: "Where do leads come from, and how many arrive each month?",
  team_capacity: "Who handles sales, and how many conversations can they manage daily?",
  monthly_revenue_target: "What monthly revenue target should we plan for?",
  monthly_sales_budget: "How much can you spend on sales and marketing each month?",
  business_stage: "Are you starting from scratch or already selling?",
  offer_confidence: "Are customers buying consistently, are you testing, or are you unsure?",
  customer_feedback: "What do customers like, and why do some not buy?",
  constraints: "What challenges, resource limits or sales-cycle delays should we account for?",
  notes: "Anything else I should know? Share as much as you like: plans, ideas, what you want and don’t want.",
};
const OPTIONAL = ["lead_sources", "customer_feedback", "constraints", "notes"];
// Short answers the plan understands; anything else is shown in the owner's own words.
const WORDS = { starting: "Starting from scratch", existing: "Already selling", validated: "Customers buy consistently", testing: "Testing the offer", unknown: "Not sure yet" };
const NOTE_OF = { monthly_revenue_target: "revenue_target_note", monthly_sales_budget: "sales_budget_note" };
const clip = (text, size = 280) => (text.length > size ? `${text.slice(0, size).trimEnd()}…` : text);
const label = (key) => key.replaceAll("_", " ");
// The brief as the design shows it; the other answers sit under "More details".
const BRIEF = [["monthly_revenue_target", "Revenue goal"], ["team_capacity", "Team capacity"], ["average_deal", "Average project"], ["ideal_customer", "Focus segment"], ["lead_sources", "Channels"], ["constraints", "Constraints"]];
const MORE = Object.keys(topics).filter((key) => !BRIEF.some(([id]) => id === key));
/** ₹7,00,000 → "₹7L": the short form the plan tiles use. */
export function compact(value, currency = "INR") {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  if (currency !== "INR") { try { return new Intl.NumberFormat("en", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(number); } catch { return `${currency} ${number}`; } }
  const trim = (amount) => String(Math.round(amount * 10) / 10);
  return number >= 1e7 ? `₹${trim(number / 1e7)}Cr` : number >= 1e5 ? `₹${trim(number / 1e5)}L` : number >= 1e3 ? `₹${trim(number / 1e3)}K` : `₹${Math.round(number)}`;
}
const spark = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>;
const amount = (value, currency) => { try { return new Intl.NumberFormat("en-IN", { style: "currency", currency: currency || "INR", maximumFractionDigits: 0 }).format(Number(value)); } catch { return `${currency} ${value}`; } };

export default function Strategy() {
  const { ws, refresh } = useOutletContext();
  const [conversation, setConversation] = useState(null), [answer, setAnswer] = useState("");
  const [editing, setEditing] = useState(null), [busy, setBusy] = useState("");
  const [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const input = useRef(null), bottom = useRef(null), chat = useRef(null);
  const generation = useRef(0);
  const [docs, setDocs] = useState([]);       // what the AI said about documents uploaded in this visit
  const [edit, setEdit] = useState(null);     // { summary, sections } while "Edit strategy" is open
  const tools = useBrainContext(ws.id, refresh);
  const base = `/workspaces/${ws.id}/sales`;
  useEffect(() => {
    let live = true;
    generation.current += 1;
    setConversation(null); setAnswer(""); setEditing(null); setError(""); setBusy("");
    api.get(`${base}/conversation`).then(({ data }) => { if (live) setConversation(data); })
      .catch((err) => { if (live) setError(err.response?.status === 404 ? "Deploy the updated backend to enable the sales conversation, then reload." : formatError(err.response?.data?.detail || "Could not load the conversation.")); });
    return () => { live = false; generation.current += 1; };
  }, [base, retry]);
  useEffect(() => { bottom.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); }, [conversation?.revision, editing, docs.length]);

  const question = editing ? { field: editing, text: topics[editing], optional: OPTIONAL.includes(editing) } : conversation?.question;
  const send = async (event, value = answer, skip = false) => {
    event?.preventDefault(); if ((!skip && !value.trim()) || !question || busy) return;
    const version = generation.current;
    setBusy("answer"); setError("");
    try {
      const { data } = await api.post(`${base}/conversation`, skip ? { answer: "", field: question.field, revision: conversation.revision, skip: true } : { answer: value.trim(), field: question.field, revision: conversation.revision });
      if (version === generation.current) { setConversation(data); setAnswer(""); setEditing(null); }
    } catch (err) { if (version === generation.current) setError(formatError(err.response?.data?.detail || "Your answer could not be saved. Please try again.")); }
    finally { if (version === generation.current) setBusy(""); }
  };
  const finish = async () => {
    setBusy("strategy"); setError("");
    try {
      await api.put(`${base}/profile`, { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", ...conversation.draft });
      await refresh();
      if (ws.brain_status === "ready") { await api.post(`${base}/strategy`); await refresh(); toast.success("Your sales strategy is ready"); }
      else toast.success("Sales context saved. Finish Brain training to prepare your strategy.");
    } catch (err) { setError(formatError(err.response?.data?.detail || "Strategy generation failed. Your conversation is saved.")); }
    finally { setBusy(""); }
  };
  const schedule = async () => {
    setBusy("schedule"); setError("");
    try {
      const { data } = await api.post(`${base}/strategy/schedule`);
      await refresh();
      toast.success(data.created ? `${data.created} task${data.created === 1 ? "" : "s"} added to Today’s plan. Each one waits for your approval.` : "This plan is already scheduled. Nothing was added twice.");
    } catch (err) { setError(formatError(err.response?.data?.detail || "The plan could not be scheduled. Try again.")); }
    finally { setBusy(""); }
  };
  const saveEdit = async (event) => {
    event.preventDefault();
    setBusy("edit");
    try {
      await api.put(`${base}/strategy`, { strategy_summary: edit.summary, sections: edit.sections.filter((item) => item.title.trim() || item.body.trim()) });
      await refresh(); setEdit(null); toast.success("Strategy saved");
    } catch (err) { toast.error(formatError(err.response?.data?.detail || "The strategy could not be saved. Try again.")); }
    finally { setBusy(""); }
  };
  const openEdit = () => setEdit({ summary: ws.sales_strategy?.strategy_summary ?? ws.strategy_summary ?? "", sections: (ws.sales_strategy?.sections || []).map((item) => ({ ...item })) });
  const setSection = (index, key, value) => setEdit((current) => ({ ...current, sections: current.sections.map((item, i) => (i === index ? { ...item, [key]: value } : item)) }));
  const revise = (key) => { setEditing(key); setAnswer(""); setError(""); chat.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); setTimeout(() => input.current?.focus(), 0); };

  const draft = conversation?.draft || {};
  const strategy = ws.sales_strategy;
  const summary = String(ws.strategy_summary || "").trim();
  const cut = summary.search(/[.!?](\s|$)/);
  const [headline, rest] = cut > 0 && cut < 180 ? [summary.slice(0, cut + 1), summary.slice(cut + 1).trim()] : summary.length > 180 ? ["Your sales strategy", summary] : [summary, ""];
  const profile = strategy?.basis?.organisation || ws.sales_profile || {};
  const months = strategy?.months?.length ? strategy.months : ws.roadmap || [];
  const currency = ws.currency || "INR";
  const target = strategy?.target_monthly_revenue ?? profile.monthly_revenue_target;
  const has = (value) => value != null && value !== "";
  const tiles = [["Revenue", has(target) ? `${has(strategy?.current_monthly_revenue) ? `${compact(strategy.current_monthly_revenue, currency)} → ` : ""}${compact(target, currency)}/month` : ""],
    ["Pipeline needed", strategy?.pipeline_needed || ""], ["Conversion target", strategy?.conversion_target || ""],
    ...(strategy?.pipeline_needed || strategy?.conversion_target ? [] : [["Sales budget", has(profile.monthly_sales_budget) ? `${amount(profile.monthly_sales_budget, currency)}/month` : ""],
      ["Plan length", months.length ? `${months.length} month${months.length === 1 ? "" : "s"}` : ""]])].filter(([, value]) => value);
  const facts = conversation?.facts || {};
  const shown = (key) => (key === "average_deal" ? (facts.average_deal ? `${compact(facts.average_deal, currency)} (from your won deals)` : "")
    : NOTE_OF[key] && !has(draft[key]) && draft[NOTE_OF[key]] ? clip(String(draft[NOTE_OF[key]]))
    : key === "monthly_revenue_target" && has(draft[key]) ? `${compact(draft[key], currency)}/month`
    : has(draft[key]) ? clip(WORDS[draft[key]] || String(draft[key])) : "");
  const briefDone = BRIEF.filter(([key]) => shown(key)).length;
  const row = (key, name) => { const value = shown(key), fixed = key === "average_deal"; return <li key={key} data-done={value ? true : undefined}>
    <p><span>{value ? "✓ " : ""}{name}</span>{!fixed && draft[key] != null && <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} aria-label={`Revise ${label(key)}`} onClick={() => revise(key)}>Revise</button>}</p>
    <p>{value || (question?.field === key ? "Waiting for your answer" : fixed ? "Appears after your first won deal" : draft[key] === "" ? "Skipped" : "—")}</p></li>; };
  const drafted = strategy?.generated_at ? new Date(strategy.generated_at) : null;
  const age = drafted ? (new Date().getFullYear() - drafted.getFullYear()) * 12 + new Date().getMonth() - drafted.getMonth() : 0;
  const eyebrow = `Your sales strategy${!drafted ? "" : age === 0 ? " · draft from this month" : age === 1 ? " · draft from last month" : ` · draft from ${drafted.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`}`;

  return <div className="sm bn">
    <header className="bn-head"><div><h1>Sales strategy</h1><p>Your sales leadership team: revenue, pipeline and conversion priorities.</p></div>
      <div className="bn-actions"><Link className="bn-btn" to={`/app/w/${ws.id}/brain`}>← Business brain</Link></div></header>
    <div className="bn-split">
      <section ref={chat} aria-label="Sales strategy conversation" className="bn-chat">
        <div className="bn-chat-head"><div><p>Meet your sales strategist</p><p>One question at a time. Answer any way you like; say as much as you want.</p></div></div>
        <ContextBar tools={tools} onUploaded={(data) => setDocs((current) => [...current, documentMessage(data)])} />
        <div className="bn-log" role="log" aria-label="Sales conversation messages" aria-live="polite">
          <div className="bn-msg"><span>{spark}</span><div>I’ll help you plan around your customers, capacity and goals. I’ll polish your answers as we go. You can revise the brief at any time.</div></div>
          {conversation?.messages?.map((message, index) => <div key={index} className="bn-msg" data-role={message.role === "user" ? "user" : undefined}>{message.role !== "user" && <span>{spark}</span>}<div>{message.content}</div></div>)}
          {!conversation && !error && <div role="status" aria-label="Opening your saved conversation" className="bn-wait">{[70, 45, 60].map((w, i) => <Bone key={i} w={`${w}%`} h={i === 1 ? 36 : 54} r={12} style={{ alignSelf: i === 1 ? "flex-end" : "flex-start" }} />)}</div>}
          {docs.map((text, index) => <div key={`doc-${index}`} className="bn-msg"><span>{spark}</span><div>{text}</div></div>)}
          {question && <div className="bn-msg"><span>{spark}</span><div><b>{question.text}</b>
            {question.field.includes("monthly") && <small>Currency: {ws.currency || "INR"}. Say “2 lakh”, “50,000”, or describe it in words.</small>}
            {shown(question.field) && <small>Current answer: {shown(question.field)}</small>}</div></div>}
          {conversation?.ready && !editing && <div className="bn-msg"><span>{spark}</span><div>Your context is ready. Review the brief, then complete your sales strategy.</div></div>}
          <div ref={bottom} /></div>
        {error && <p role="alert" className="sm-alert" style={{ padding: "0 20px 12px" }}>{error} <button type="button" className="bn-text" onClick={() => setRetry((value) => value + 1)}>Reload conversation</button></p>}
        {question && <form onSubmit={send} className="bn-compose">
          {!editing && (question.suggestions || []).length > 0 && <div className="bn-actions" aria-label="Quick replies">{question.suggestions.map((reply) => <button key={reply} type="button" className="bn-btn" data-kind="reply" disabled={Boolean(busy)} onClick={() => send(null, reply)}>{reply}</button>)}</div>}
          <div className="bn-compose-row"><label style={{ flex: 1, display: "flex" }}><span className="sr-only">Your answer</span>
            <textarea ref={input} id="sales-answer" rows={2} value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={Boolean(busy)} maxLength={20000} placeholder="Tell me in your own words. Paste as much as you like…"
              onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(); } }} /></label>
            <button type="submit" className="bn-btn" data-kind="primary" disabled={Boolean(busy) || !answer.trim()}>{busy === "answer" ? "Polishing…" : "Send"}</button></div>
          {<div className="bn-actions">{!editing && <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} onClick={() => send(null, "", true)}>I’m not sure yet — skip</button>}
            {editing && <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} onClick={() => { setEditing(null); setAnswer(""); }}>Cancel revision</button>}</div>}</form>}
      </section>

      <section className="bn-card" aria-label="Polished sales context"><div className="bn-card-head"><h2>Your strategy brief</h2>{conversation && <span className="bn-muted" style={{ fontSize: 12 }}>{briefDone} of {BRIEF.length}</span>}</div>
        <p className="bn-muted" style={{ marginBottom: 4 }}>Your answers, organised and polished as we talk.</p>
        <ul className="bn-list bn-brief">{BRIEF.map(([key, name]) => row(key, name))}</ul>
        <details className="bn-details" style={{ marginTop: 12 }}><summary>More details ({MORE.filter((key) => has(draft[key])).length} of {MORE.length})</summary>
          <ul className="bn-list bn-brief">{MORE.map((key) => row(key, label(key)))}</ul></details>
        {conversation?.ready && <div style={{ marginTop: 14 }}><button type="button" className="bn-btn" data-kind="primary" style={{ width: "100%" }} disabled={Boolean(busy) || Boolean(editing)} onClick={finish}>
          {busy === "strategy" ? "Completing your strategy…" : ws.brain_status === "ready" ? "Complete sales strategy" : "Save sales context"}</button>
          {ws.brain_status !== "ready" && <p className="bn-muted" style={{ marginTop: 8 }}>Finish Brain training to generate the strategy. You can save your answers now.</p>}</div>}
      </section>
    </div>

    <section aria-labelledby="bn-strat" className="bn-card bn-plan" data-kind="feature">
      {strategy ? <>
        <div className="bn-plan-head"><div><p>{eyebrow}</p><h2 id="bn-strat">{headline}</h2></div>
          <div className="bn-actions"><button type="button" className="bn-btn" onClick={() => revise(conversation?.question?.field || "monthly_revenue_target")} disabled={!conversation}>Revise with strategist</button>
            <button type="button" className="bn-btn" onClick={openEdit} disabled={Boolean(busy)}>Edit strategy</button>
            {months.length > 0 && <button type="button" className="bn-btn" data-kind="primary" disabled={Boolean(busy)} onClick={schedule}>{busy === "schedule" ? "Scheduling…" : "Schedule the plan"}</button>}</div></div>
        {rest && <p className="bn-muted" style={{ fontSize: 14, lineHeight: "22px", color: "var(--sm-warm-ivory)" }}>{rest}</p>}
        {tiles.length > 0 && <div className="bn-g3">{tiles.map(([name, value]) => <div key={name} className="bn-tile"><p>{name}</p><p>{value}</p></div>)}</div>}
        {months.length > 0 && <div><p className="bn-muted" style={{ marginBottom: 10, fontWeight: 600 }}>MONTH-BY-MONTH PLAN</p>
          <ol className="bn-months bn-g3">{months.map((month, index) => <li key={index}><p className="bn-month-top"><span>{month.name ? month.name.toUpperCase() : `MONTH ${month.month_number || index + 1}`}</span>{month.target_revenue != null && <span>Target {compact(month.target_revenue, currency)}</span>}</p><h3>{month.theme}</h3><p>{month.goal}</p>
            {(month.initiatives || []).length > 0 && <p>{month.initiatives.join("; ")}</p>}{(month.kpis || []).length > 0 && <p>{month.kpis.join(" · ")}</p>}</li>)}</ol></div>}
        {(strategy.sections || []).length > 0 && <div className="bc-sections">{strategy.sections.map((item, index) => <article key={index}>{item.title && <h3>{item.title}</h3>}<p>{item.body}</p></article>)}</div>}
        <p className="bn-muted">“Schedule the plan” turns each month into tasks and follow-ups in Today’s plan. Nothing reaches leads until you approve it.{strategy.scheduled_at ? ` Scheduled on ${new Date(strategy.scheduled_at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.` : ""}</p>
      </> : <><div className="bn-plan-head"><div><p>Your sales strategy</p><h2 id="bn-strat">No strategy yet</h2></div></div>
        <p className="bn-muted">Answer the strategist’s questions to build your first sales plan, or write your own.</p>
        <div className="bn-actions"><button type="button" className="bn-btn" onClick={openEdit}>Write my own strategy</button></div></>}
    </section>

    {edit && <Modal as="form" size="lg" title="Edit your sales strategy" subtitle="Change the summary and add any sections you want: offers, pricing rules, scripts, territories, anything. The AI follows them." locked={busy === "edit"}
      onClose={() => setEdit(null)} onSubmit={saveEdit}
      footer={<><button type="button" className="bn-btn" onClick={() => setEdit(null)} disabled={busy === "edit"}>Cancel</button>
        <button type="submit" className="bn-btn" data-kind="primary" disabled={busy === "edit"}>{busy === "edit" ? "Saving…" : "Save strategy"}</button></>}>
      <label className="bn-field">Summary<textarea rows={5} maxLength={20000} value={edit.summary} onChange={(event) => setEdit({ ...edit, summary: event.target.value })} placeholder="The strategy in your words" /></label>
      {edit.sections.map((item, index) => <div key={index} className="bc-section-edit">
        <label className="bn-field">Section title<input type="text" maxLength={200} value={item.title} onChange={(event) => setSection(index, "title", event.target.value)} placeholder="e.g. Pricing rules" /></label>
        <label className="bn-field">Details<textarea rows={4} maxLength={20000} value={item.body} onChange={(event) => setSection(index, "body", event.target.value)} /></label>
        <div><button type="button" className="bn-text" data-tone="quiet" onClick={() => setEdit({ ...edit, sections: edit.sections.filter((_, i) => i !== index) })}>Remove this section</button></div></div>)}
      {edit.sections.length < 40 && <p style={{ marginTop: 12 }}><button type="button" className="bn-btn" data-kind="dashed" onClick={() => setEdit({ ...edit, sections: [...edit.sections, { title: "", body: "" }] })}>+ Add a section</button></p>}
    </Modal>}
  </div>;
}
