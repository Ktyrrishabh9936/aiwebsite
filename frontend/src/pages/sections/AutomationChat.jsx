import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api from "../../lib/api";
import { Chip, DAYS, SwitchOnDialog, clock, hoursText, problem } from "./Automations";
import "../../styles/salesmars.css";
import "./Automations.css";
import { Card } from "../../components/Skeleton";

const HOURS = [["9 am – 9 pm", { start: "09:00", end: "21:00" }], ["10 am – 7 pm", { start: "10:00", end: "19:00" }]];
const PERSISTENCE = [["gentle", "Gentle · 5 touches"], ["balanced", "Balanced · 10 touches (recommended)"], ["persistent", "Persistent · 14 touches"]];
const HANDOVER = ["When they ask for a price or a discount", "When they want to meet or visit", "Only when they ask for a person"];
const ASK = ["hours", "persistence", "materials", "handover"];
const HELP = { hours: "I could not read the hours. Try “10 am to 7 pm, no Sundays”.", persistence: "Say gentle, balanced or persistent.", materials: "Type what I may share, or pick an option above.", handover: "Type when you want to take over." };
const noDays = (days) => (days.length ? `no ${days.map((day) => `${DAYS[day]}s`).join(" or ")}` : "every day");

function Ai({ children }) { return <div className="am-msg" data-from="ai"><span className="am-avatar" data-who="orbit" aria-hidden="true">O</span><div className="am-bubble">{children}</div></div>; }
function Me({ children }) { return <div className="am-msg" data-from="me"><div className="am-bubble"><p>{children}</p></div></div>; }

/** The four-question setup: the AI Manager drafts the new-lead follow-up and the rules, switched off until the owner says so. */
export default function AutomationChat() {
  const { ws } = useOutletContext();
  const navigate = useNavigate();
  const base = `/app/w/${ws.id}/agents`;
  const api_ = `/workspaces/${ws.id}/automations`;
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [rules, setRules] = useState(null);
  const [said, setSaid] = useState([]);            // the owner's answer to each question, in order
  const [persistence, setPersistence] = useState("balanced");
  const [made, setMade] = useState(null);
  const [extra, setExtra] = useState([]);          // the conversation after the four questions
  const [hint, setHint] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(false);
  const box = useRef(null);

  useEffect(() => { let live = true; api.get(`${api_}/materials`).then(({ data }) => { if (live) { setInfo(data); setRules(data.rules); } }).catch((e) => { if (live) setError(problem(e)); }); return () => { live = false; }; }, [api_]);

  const crumb = <p className="am-crumb"><Link to={base}>AI crew</Link> › <Link to={`${base}/automations`}>Automations</Link> › Set up</p>;
  const head = <header className="am-head"><div><h1>AI Manager</h1><p>Setting up follow-ups · you can change anything later by just asking</p></div>
    <div className="am-actions"><Link className="am-btn" to={`${base}/automations`}>Open Automations</Link></div></header>;
  if (!info) return <div className="sm am">{crumb}{head}{error ? <p role="alert" className="sm-alert">{error}</p> : <div className="sk-stack" role="status" aria-label="Loading"><Card height={360} lines={5} /></div>}</div>;

  const at = said.length, done = at >= ASK.length;
  const flow = info.flows[persistence] || [];
  const days = Math.floor(Math.max(0, ...flow.map((row) => row.offset_minutes)) / 1440);
  const found = [...info.items.map((item) => [item.name, item.use]), ...(info.booking_link ? [["Booking link", "after any reply"]] : [])];
  const plan = info.plan, full = plan.limit !== null && plan.active >= plan.limit;

  const finish = async (finalRules, level) => {
    setBusy("save"); setError("");
    try {
      const { data: saved } = await api.put(`${api_}/rules`, { calling_hours: finalRules.calling_hours, days_off: finalRules.days_off, handover: finalRules.handover, send_notes: finalRules.send_notes });
      setRules(saved);
      const { data } = await api.post(api_, { template: "new_lead", persistence: level });
      setMade(data);
    } catch (e) { setError(problem(e)); } finally { setBusy(""); }
  };
  const answer = (label, change = {}, level = persistence) => {
    const next = { ...rules, ...change };
    setRules(next); setHint(""); setSaid((list) => [...list, label]);
    return at === ASK.length - 1 ? finish(next, level) : undefined;
  };
  const typed = async (event) => {
    event.preventDefault();
    const message = text.trim(); if (!message || busy) return;
    setText(""); setBusy("read");
    try {
      const { data } = await api.post(`${api_}/setup/answer`, { question: done ? "hours" : ASK[at], text: message });
      if (done) {
        if (!data.understood) { setExtra((list) => [...list, { me: message }, { ai: "I can change the calling hours and days here. For the steps themselves, open the flow and tell the AI there, or use the Grid." }]); return; }
        const { data: saved } = await api.put(`${api_}/rules`, { calling_hours: data.calling_hours || rules.calling_hours, days_off: data.days_off || rules.days_off });
        setRules(saved); setExtra((list) => [...list, { me: message }, { receipt: `Rules updated: calls ${hoursText(saved)}, ${noDays(saved.days_off)}` }]);
      } else if (!data.understood) setHint(HELP[ASK[at]]);
      else if (at === 0) await answer(message, { calling_hours: data.calling_hours || rules.calling_hours, days_off: data.days_off || rules.days_off });
      else if (at === 1) { setPersistence(data.persistence); await answer(message, {}, data.persistence); }
      else await answer(message, at === 2 ? { send_notes: data.send_notes } : { handover: data.handover });
    } catch (e) { toast.error(problem(e)); } finally { setBusy(""); }
  };
  const turnOn = async () => {
    setBusy("on");
    try { await api.post(`${api_}/${made.id}/toggle`, { enabled: true }); toast.success("Your new-lead flow is on"); navigate(`${base}/automations`); }
    catch (e) { toast.error(problem(e)); setConfirm(false); } finally { setBusy(""); }
  };
  const opts = (index, items) => <div className="am-opts" role="group">{items.map(([label, pick]) => <button key={label} type="button" disabled={at !== index} aria-pressed={said[index] === label} onClick={pick}>{label}</button>)}</div>;

  return <div className="sm am">
    {crumb}{head}
    <div className="am-split" data-wide>
      <div className="am-col">
        <div className="am-chat" aria-live="polite">
          <Ai><p>Let’s set up how SalesMars follows up with leads{info.business ? ` for ${info.business}` : ""}. <b>4 quick questions.</b> Nothing is sent until you switch the flow on.</p></Ai>
          <Ai><p><b>1 · When can I call leads?</b></p>
            {opts(0, [...HOURS.map(([label, hours]) => [label, () => answer(label, { calling_hours: hours })]), ["Custom", () => { setHint("Type your hours below, e.g. “11 am to 6 pm, no Saturdays”."); box.current?.focus(); }]])}</Ai>
          {at > 0 && <Me>{said[0]}</Me>}
          {at > 0 && <Ai><p><b>2 · How persistent should I be if they don’t answer?</b></p>{opts(1, PERSISTENCE.map(([key, label]) => [label, () => { setPersistence(key); answer(label, {}, key); }]))}</Ai>}
          {at > 1 && <Me>{said[1]}</Me>}
          {at > 1 && <Ai><p><b>3 · What can I send them?</b> {found.length ? "I found these in your catalogue and settings:" : "I did not find a brochure or a booking link yet. You can add them later in Catalog and Settings."}</p>
            {found.length > 0 && <ul className="am-files">{found.map(([name, use]) => <li key={name}><span>{name}</span><span>{use}</span></li>)}</ul>}
            {opts(2, found.length ? [["Use all of these", () => answer("Use all of these", { send_notes: found.map(([name]) => name).join(", ") })], ["Nothing for now", () => answer("Nothing for now", { send_notes: "" })]]
              : [["Skip for now", () => answer("Skip for now", { send_notes: "" })]])}</Ai>}
          {at > 2 && <Me>{said[2]}</Me>}
          {at > 2 && <Ai><p><b>4 · When should you take over?</b></p>{opts(3, HANDOVER.map((label) => [label, () => answer(label, { handover: label })]))}</Ai>}
          {at > 3 && <Me>{said[3]}</Me>}
          {hint && <Ai><p>{hint}</p></Ai>}
          {done && busy === "save" && <Ai><p>Saving your rules and drafting the flow…</p></Ai>}
          {done && error && <Ai><p role="alert">{error}</p><div className="am-actions"><button type="button" className="am-btn" data-size="sm" onClick={() => finish(rules, persistence)}>Try again</button></div></Ai>}
          {made && <><div className="am-receipt">✓ Rules saved · {made.steps.length} steps drafted, switched off</div>
            <Ai><p>Done. Your new-lead flow is ready on the right: <b>{flow.length} touches{days ? ` over ${days} days` : ""}</b>, stopping the moment they answer or call back. WhatsApp steps come to you with the message ready, and you send them.</p>
              {plan.limit !== null && <p>{plan.name} includes {plan.limit} automation{full ? ", and one is already on. Switch that one off first, or move to Growth Pro for unlimited." : "."}</p>}
              <div className="am-actions"><button type="button" className="am-btn" data-kind="primary" disabled={full} onClick={() => setConfirm(true)}>Turn on new-lead flow</button>
                <Link className="am-btn" to={`${base}/automations/${made.id}`}>Review the steps</Link>
                {plan.id !== "growth_pro" && <Link className="am-btn" to="/app/plans">See Growth Pro</Link>}</div></Ai></>}
          {extra.map((item, index) => (item.me ? <Me key={index}>{item.me}</Me> : item.ai ? <Ai key={index}><p>{item.ai}</p></Ai> : <div key={index} className="am-receipt">✓ {item.receipt}</div>))}
        </div>
        <form className="am-compose" onSubmit={typed}><input ref={box} aria-label="Your answer" value={text} onChange={(event) => setText(event.target.value)} maxLength={500}
          placeholder={done ? "Ask or change anything… e.g. “don’t call on Saturdays”" : "Pick an option above, or type your own answer"} />
          <button className="am-btn" data-kind="primary" disabled={!text.trim() || Boolean(busy)}>Send</button></form>
      </div>
      <aside className="am-col">
        <section className="am-card" data-sticky>
          <h2 style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>New lead — no response<Chip>{made ? "Saved · off" : "Draft"}</Chip></h2>
          <p className="am-small" style={{ marginBottom: 8 }}>Builds as you answer · {hoursText(rules)}, {noDays(rules.days_off)}</p>
          {at < 2 ? <p className="am-muted">The steps appear here once you choose how persistent to be.</p>
            : <ul className="am-list">{flow.map((row) => <li key={row.id}><span>{row.when}</span><Chip kind={row.kind}>{row.kind_label}</Chip><span>{row.label}</span></li>)}</ul>}
          <p className="am-small" style={{ marginTop: 12 }}><b>Rules:</b> calls {clock(rules.calling_hours.start)} to {clock(rules.calling_hours.end)} · at most {rules.max_calls_per_lead_per_day} calls a day per lead · stops when they answer · do-not-call always respected
            {rules.handover ? ` · you take over: ${rules.handover.toLowerCase()}` : ""}</p>
        </section>
      </aside>
    </div>
    {confirm && made && <SwitchOnDialog name={made.name} busy={busy === "on"} onCancel={() => setConfirm(false)} onConfirm={turnOn} />}
  </div>;
}
