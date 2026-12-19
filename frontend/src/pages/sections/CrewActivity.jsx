import { useEffect, useState } from "react";
import api from "../../lib/api";
import { Bone } from "../../components/Skeleton";
import { clock } from "../../components/StepChange";
import { Feed } from "./CrewFlow";

/* The Activity view: the sales strategist's plans first (newest on top, each with what it planned for which agent),
   then the live feed of work: now, needs you, coming up, done. Plans come from GET /ai-ops/runs. */

const APPROVAL = { pending: ["Waiting for your yes", "warn"], approved: ["Approved", "ok"], rejected: ["Not approved", "muted"], not_needed: ["Runs on its own", "ok"] };
const RUN_STATE = { strategy: "Being written…", ready: "", completed: "", failed: "Could not be written", superseded: "Replaced by a newer plan" };

function PlanCard({ run, latest }) {
  const [open, setOpen] = useState(latest);
  const strategy = run.strategy || {};
  const counts = run.action_counts || {};
  const [approvalText, tone] = APPROVAL[run.approval?.status] || ["", undefined];
  const parts = [counts.calls ? `${counts.calls} calls` : "", counts.emails ? `${counts.emails} emails` : "", counts.tasks ? `${counts.tasks} tasks for you` : ""].filter(Boolean);
  return <li className="ca-plan" data-latest={latest || undefined}>
    <button type="button" className="ca-plan-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="ca-when">{latest ? "Latest plan" : "Plan"} · {clock(run.created_at)}</span>
      <b>{strategy.headline || RUN_STATE[run.status] || "Daily plan"}</b>
      <small>{parts.length ? parts.join(" · ") : ["ready", "completed"].includes(run.status) ? "Nothing to do that day" : RUN_STATE[run.status] || ""}
        {approvalText ? <span className="ca-tag" data-tone={tone}>{approvalText}</span> : null}</small>
    </button>
    {open && <div className="ca-plan-body">
      {strategy.summary && <p>{strategy.summary}</p>}
      {(strategy.focus || []).length > 0 && <><h4>Focus</h4><ul>{strategy.focus.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
      {strategy.pipeline_strategy && <><h4>Leads</h4><p>{strategy.pipeline_strategy}</p></>}
      {strategy.customer_strategy && <><h4>Customers</h4><p>{strategy.customer_strategy}</p></>}
      {(strategy.risks || []).length > 0 && <><h4>Watch out</h4><ul>{strategy.risks.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
      {counts.awaiting_approval ? <p className="cf-note">{counts.awaiting_approval} steps wait for your yes: open Flow → Review, or change them below under “Needs you”.</p> : null}
    </div>}
  </li>;
}

export default function CrewActivity({ ws, team, feed, flow, onChange }) {
  const [runs, setRuns] = useState(null);
  const [who, setWho] = useState("");
  useEffect(() => {
    let live = true;
    api.get(`/workspaces/${ws.id}/ai-ops/runs`, { params: { limit: 7 } }).then(({ data }) => { if (live) setRuns(Array.isArray(data) ? data : []); }).catch(() => { if (live) setRuns([]); });
    return () => { live = false; };
  }, [ws.id]);
  const shown = feed && who ? { ...feed, items: feed.items.filter((row) => row.agent?.id === who) } : feed;
  return <div className="ca">
    <section className="ct-section" aria-labelledby="crew-plans-h">
      <div className="ct-section-head"><div><h2 id="crew-plans-h">Plans</h2><p>What the sales strategist planned each day, newest first. Each plan gives your agents their calls and emails.</p></div></div>
      {!runs ? <ul className="ca-plans" aria-busy="true">{Array.from({ length: 3 }, (_, i) => <li key={i} className="ca-plan"><Bone w="40%" h={12} /><Bone w="80%" h={15} /><Bone w="55%" h={11} /></li>)}</ul>
        : runs.length ? <ul className="ca-plans">{runs.map((run, index) => <PlanCard key={run.id || run._id || index} run={run} latest={index === 0} />)}</ul>
          : <p className="cf-note">No plan yet. Switch on the daily plan in the sales strategist’s page and it writes one every morning.</p>}
    </section>
    <section className="ct-section" aria-labelledby="crew-activity-h">
      <div className="ct-section-head"><div><h2 id="crew-activity-h">Work</h2><p>Now, waiting for you, coming up and done today.</p></div>
        <label className="ct-filter">Show<select className="cw-input" data-size="sm" value={who} onChange={(event) => setWho(event.target.value)}>
          <option value="">Everyone</option>{(team?.agents || []).map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label></div>
      <div className="ct-activity"><Feed feed={shown} agents={flow?.agents} onChange={onChange} /></div>
    </section>
  </div>;
}
