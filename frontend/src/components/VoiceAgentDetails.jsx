import { useEffect, useState } from "react";
import api from "../lib/api";
import "../styles/salesmars.css";
import "./VoiceAgent.css";

const TABS = [["instructions", "Instructions"], ["variables", "Variables"], ["settings", "Settings"]];

function Lines({ lines }) {
  // Lines starting with "- " are shown as a list, everything else as paragraphs.
  const bullets = lines.filter((line) => line.startsWith("- "));
  return (
    <>
      {lines.filter((line) => !line.startsWith("- ")).map((line) => <p key={line}>{line}</p>)}
      {bullets.length > 0 && <ul>{bullets.map((line) => <li key={line}>{line.slice(2)}</li>)}</ul>}
    </>
  );
}
const Rows = ({ items }) => <ul className="va-rows">{items.map((item) => <li key={item.name} style={{ justifyContent: "flex-start" }}><code>{item.name}</code><span className="va-muted">{item.description}</span></li>)}</ul>;

/** The connected voice agent as a readable page: its greeting, what it was told to do, and what it records. */
export default function VoiceAgentDetails({ workspaceId, refreshKey }) {
  const [agent, setAgent] = useState(null);
  const [tab, setTab] = useState("instructions");
  const [full, setFull] = useState(false);

  useEffect(() => {
    let live = true;
    api.get(`/workspaces/${workspaceId}/ai-agents/voice-details`).then(({ data }) => { if (live) setAgent(data); }).catch(() => { if (live) setAgent({ available: false }); });
    return () => { live = false; };
  }, [workspaceId, refreshKey]);

  if (!agent) return <p className="sm va va-muted">Loading agent…</p>;
  if (!agent.available) return null;
  const sections = full ? agent.sections : agent.sections.slice(0, 4);

  return (
    <div className="sm va" aria-label="Voice agent details">
      <div className="va-box">
        <div className="va-head">
          <p className="va-title">{agent.name}{agent.version && <span className="va-muted" style={{ fontWeight: 400 }}> / v{agent.version}</span>}</p>
          <div role="tablist" aria-label="Agent sections" className="va-tabs">
            {TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label}</button>)}
          </div>
        </div>

        {tab === "instructions" && <>
          <div>
            <h4 className="va-sub">Greeting</h4>
            <p style={{ margin: 0, lineHeight: "24px" }}>{agent.greeting.map((part) => (typeof part === "string" ? part : <code key={part.variable} className="va-code">{`{} ${part.variable}`}</code>))}</p>
          </div>
          <div>
            <h4 className="va-sub">Instructions</h4>
            <div className="va-prose">
              {sections.map((section) => <div key={section.title}><h5>{section.title}</h5><Lines lines={section.lines} /></div>)}
            </div>
            {agent.sections.length > 4 && <button type="button" onClick={() => setFull((open) => !open)} aria-expanded={full} className="va-text" style={{ marginTop: 12 }}>{full ? "Show less" : `Show all instructions (${agent.sections.length - 4} more sections)`}</button>}
          </div>
          {agent.note && <p className="va-small">{agent.note}</p>}
        </>}

        {tab === "variables" && <>
          <div><h4 className="va-sub">Given to the agent before each call</h4><Rows items={agent.inputs} /></div>
          <div><h4 className="va-sub">Recorded by the agent after each call</h4><Rows items={agent.outputs} /></div>
        </>}

        {tab === "settings" && <ul className="va-rows">{agent.settings.map(([name, value]) => <li key={name}><span className="va-muted">{name}</span><b>{value}</b></li>)}</ul>}
      </div>
    </div>
  );
}
