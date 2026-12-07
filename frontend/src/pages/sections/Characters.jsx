import { Link, useOutletContext } from "react-router-dom";
import CrewCharacter, { CHARACTERS } from "../../components/CrewCharacters";
import "../../styles/salesmars.css";
import "./Crew.css";

const ABOUT = {
  rova: ["Calls every new lead within minutes and asks your qualifying questions.", "quick, warm, curious", "Rova called Priya 2 minutes after she enquired. She’s qualified."],
  orbit: ["Learns your business and plans each day: who to call, what to say, where to focus.", "calm, thoughtful, big-picture", "Orbit suggests focusing on evening leads this week."],
  ping: ["Never forgets a follow-up. Sends reminders and calls back at the right time.", "polite, persistent, reliable", "Ping will follow up with Dev on Friday about the proposal."],
  pulse: ["Reports progress and spots bottlenecks: slow replies, weak sources, stuck deals.", "sharp, honest, to the point", "Pulse found 7 leads waiting more than an hour."],
};

/** The four SalesMars agents: who each one is, how it behaves and what it sounds like in the app. */
export default function Characters() {
  const { ws } = useOutletContext();
  return <div className="sm cw">
    <header className="cw-head cw-hero"><div><p className="cw-eyebrow">THE SALESMARS CREW</p><h1>Four AI agents, one sales team.</h1>
      <p>Each agent has one job, one face and one colour, so users always know who is working on what.</p></div>
      <div className="cw-actions"><Link className="cw-btn" data-size="lg" to={`/app/w/${ws.id}/agents`}>← AI crew</Link></div></header>
    <div className="cw-chars">{Object.entries(ABOUT).map(([who, [text, personality, quote]]) => <article key={who} className="cw-char" style={{ "--char": `${CHARACTERS[who].color}33` }}>
      <div className="cw-char-art"><CrewCharacter who={who} size={200} labelled /></div>
      <div className="cw-char-body"><p className="cw-char-role" style={{ color: CHARACTERS[who].color }}>{CHARACTERS[who].role}</p><h2>{CHARACTERS[who].name}</h2>
        <p>{text}</p><p><b>Personality:</b> {personality}</p><blockquote>“{quote}”</blockquote></div>
    </article>)}</div>
  </div>;
}
