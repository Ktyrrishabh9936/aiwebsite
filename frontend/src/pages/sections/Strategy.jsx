import { useEffect, useRef, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import "../../styles/salesmars.css";
import "./Brain.css";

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
};
const OPTIONAL = ["lead_sources", "customer_feedback", "constraints"];
const label = (key) => key.replaceAll("_", " ");
const spark = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>;
const amount = (value, currency) => { try { return new Intl.NumberFormat("en-IN", { style: "currency", currency: currency || "INR", maximumFractionDigits: 0 }).format(Number(value)); } catch { return `${currency} ${value}`; } };

export default function Strategy() {
  const { ws, refresh } = useOutletContext();
  const [conversation, setConversation] = useState(null), [answer, setAnswer] = useState("");
  const [editing, setEditing] = useState(null), [busy, setBusy] = useState("");
  const [error, setError] = useState(""), [retry, setRetry] = useState(0);
  const input = useRef(null), bottom = useRef(null), chat = useRef(null);
  const generation = useRef(0);
  const base = `/workspaces/${ws.id}/sales`;
  useEffect(() => {
    let live = true;
    generation.current += 1;
    setConversation(null); setAnswer(""); setEditing(null); setError(""); setBusy("");
    api.get(`${base}/conversation`).then(({ data }) => { if (live) setConversation(data); })
      .catch((err) => { if (live) setError(err.response?.status === 404 ? "Deploy the updated backend to enable the sales conversation, then reload." : formatError(err.response?.data?.detail || "Could not load the conversation.")); });
    return () => { live = false; generation.current += 1; };
  }, [base, retry]);
  useEffect(() => { bottom.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" }); }, [conversation?.revision, editing]);

  const question = editing ? { field: editing, text: topics[editing], optional: OPTIONAL.includes(editing) } : conversation?.question;
  const send = async (event, value = answer) => {
    event?.preventDefault(); if (!value.trim() || !question || busy) return;
    const version = generation.current;
    setBusy("answer"); setError("");
    try {
      const { data } = await api.post(`${base}/conversation`, { answer: value.trim(), field: question.field, revision: conversation.revision });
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
  const revise = (key) => { setEditing(key); setAnswer(""); setError(""); chat.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); setTimeout(() => input.current?.focus(), 0); };

  const draft = conversation?.draft || {};
  const strategy = ws.sales_strategy;
  const summary = String(ws.strategy_summary || "").trim();
  const cut = summary.search(/[.!?](\s|$)/);
  const [headline, rest] = cut > 0 && cut < 180 ? [summary.slice(0, cut + 1), summary.slice(cut + 1).trim()] : summary.length > 180 ? ["Your sales strategy", summary] : [summary, ""];
  const profile = strategy?.basis?.organisation || ws.sales_profile || {};
  const months = ws.roadmap || [];
  const tiles = [["Revenue target", profile.monthly_revenue_target != null && profile.monthly_revenue_target !== "" ? `${amount(profile.monthly_revenue_target, ws.currency)}/month` : ""],
    ["Sales budget", profile.monthly_sales_budget != null && profile.monthly_sales_budget !== "" ? `${amount(profile.monthly_sales_budget, ws.currency)}/month` : ""],
    ["Plan length", months.length ? `${months.length} month${months.length === 1 ? "" : "s"}` : ""]].filter(([, value]) => value);

  return <div className="sm bn">
    <header className="bn-head"><div><h1>Sales strategy</h1><p>Your sales leadership team: revenue, pipeline and conversion priorities.</p></div>
      <div className="bn-actions"><Link className="bn-btn" to={`/app/w/${ws.id}/brain`}>← Business brain</Link></div></header>
    <div className="bn-split">
      <section ref={chat} aria-label="Sales strategy conversation" className="bn-chat">
        <div className="bn-chat-head"><div><p>Meet your sales strategist</p><p>One question at a time. Short answers are welcome.</p></div>{conversation && <p>{conversation.answered} / {conversation.total}</p>}</div>
        <div className="bn-log" role="log" aria-label="Sales conversation messages" aria-live="polite">
          <div className="bn-msg"><span>{spark}</span><div>I’ll help you plan around your customers, capacity and goals. I’ll polish your answers as we go. You can revise the brief at any time.</div></div>
          {conversation?.messages?.map((message, index) => <div key={index} className="bn-msg" data-role={message.role === "user" ? "user" : undefined}>{message.role !== "user" && <span>{spark}</span>}<div>{message.content}</div></div>)}
          {!conversation && !error && <p role="status" className="bn-muted">Opening your saved conversation…</p>}
          {question && <div className="bn-msg"><span>{spark}</span><div><b>{question.text}</b>
            {question.field.includes("monthly") && <small>Currency: {ws.currency || "INR"}. You can say “2 lakh” or “50,000”.</small>}
            {draft[question.field] != null && <small>Current answer: {String(draft[question.field])}</small>}</div></div>}
          {conversation?.ready && !editing && <div className="bn-msg"><span>{spark}</span><div>Your context is ready. Review the brief, then complete your sales strategy.</div></div>}
          <div ref={bottom} /></div>
        {error && <p role="alert" className="sm-alert" style={{ padding: "0 20px 12px" }}>{error} <button type="button" className="bn-text" onClick={() => setRetry((value) => value + 1)}>Reload conversation</button></p>}
        {question && <form onSubmit={send} className="bn-compose">
          <div className="bn-compose-row"><label style={{ flex: 1, display: "flex" }}><span className="sr-only">Your answer</span>
            <input ref={input} id="sales-answer" type="text" value={answer} onChange={(event) => setAnswer(event.target.value)} disabled={Boolean(busy)} maxLength={5000} placeholder="Tell me in your own words…" /></label>
            <button type="submit" className="bn-btn" data-kind="primary" disabled={Boolean(busy) || !answer.trim()}>{busy === "answer" ? "Polishing…" : "Send"}</button></div>
          {(question.optional || editing) && <div className="bn-actions">{question.optional && <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} onClick={() => send(null, "skip")}>I’m not sure yet — skip</button>}
            {editing && <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} onClick={() => { setEditing(null); setAnswer(""); }}>Cancel revision</button>}</div>}</form>}
      </section>

      <section className="bn-card" aria-label="Polished sales context"><div className="bn-card-head"><h2>Your strategy brief</h2>{conversation && <span className="bn-muted" style={{ fontSize: 12 }}>{conversation.answered} of {conversation.total}</span>}</div>
        <p className="bn-muted" style={{ marginBottom: 4 }}>Your answers, organised and polished as we talk.</p>
        <ul className="bn-list bn-brief">{Object.keys(topics).map((key) => { const done = draft[key] != null && draft[key] !== ""; return <li key={key} data-done={done || undefined}>
          <p><span>{done ? "✓ " : ""}{label(key)}</span>{draft[key] != null && <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} aria-label={`Revise ${label(key)}`} onClick={() => revise(key)}>Revise</button>}</p>
          <p>{done ? String(draft[key]) : question?.field === key ? "Waiting for your answer" : draft[key] === "" ? "Skipped" : "—"}</p></li>; })}</ul>
        {conversation?.ready && <div style={{ marginTop: 14 }}><button type="button" className="bn-btn" data-kind="primary" style={{ width: "100%" }} disabled={Boolean(busy) || Boolean(editing)} onClick={finish}>
          {busy === "strategy" ? "Completing your strategy…" : ws.brain_status === "ready" ? "Complete sales strategy" : "Save sales context"}</button>
          {ws.brain_status !== "ready" && <p className="bn-muted" style={{ marginTop: 8 }}>Finish Brain training to generate the strategy. You can save your answers now.</p>}</div>}
      </section>
    </div>

    <section aria-labelledby="bn-strat" className="bn-card bn-plan" data-kind="feature">
      {strategy ? <>
        <div className="bn-plan-head"><div><p>Your sales strategy{strategy.generated_at ? ` · prepared ${new Date(strategy.generated_at).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}` : ""}</p><h2 id="bn-strat">{headline}</h2></div>
          <div className="bn-actions"><button type="button" className="bn-btn" onClick={() => revise(conversation?.question?.field || "monthly_revenue_target")} disabled={!conversation}>Revise with strategist</button></div></div>
        {rest && <p className="bn-muted" style={{ fontSize: 14, lineHeight: "22px", color: "var(--sm-warm-ivory)" }}>{rest}</p>}
        {tiles.length > 0 && <div className="bn-g3">{tiles.map(([name, value]) => <div key={name} className="bn-tile"><p>{name}</p><p>{value}</p></div>)}</div>}
        {months.length > 0 && <div><p className="bn-muted" style={{ marginBottom: 10, fontWeight: 600 }}>MONTH-BY-MONTH PLAN</p>
          <ol className="bn-months bn-g3">{months.map((month, index) => <li key={index}><p>MONTH {month.month_number || index + 1}</p><h3>{month.theme}</h3><p>{month.goal}</p>
            {(month.initiatives || []).length > 0 && <p>{month.initiatives.join("; ")}</p>}{(month.kpis || []).length > 0 && <p>{month.kpis.join(" · ")}</p>}</li>)}</ol></div>}
        <p className="bn-muted">The plan guides you and your AI crew. Nothing reaches leads until you approve it.</p>
      </> : <><div className="bn-plan-head"><div><p>Your sales strategy</p><h2 id="bn-strat">No strategy yet</h2></div></div>
        <p className="bn-muted">Answer the strategist’s questions to build your first sales plan.</p></>}
    </section>
  </div>;
}
