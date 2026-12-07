import "../styles/salesmars.css";
import "./ManagerProposal.css";

export const PROPOSAL_REPLIES = { confirm: "Confirm all.", review: "Let’s review them one by one.", cancel: "Cancel. Don’t change anything." };

/** Collects what one manager run did, from its events, onto the assistant message it belongs to. */
export function withRunEvent(message, event) {
  if (event.type === "proposal") return { ...message, proposal: event.groups };
  if (event.type === "tool_finished" && event.writes && event.status === "completed" && !event.reused)
    return { ...message, saved: (message.saved || 0) + 1, link: event.link || message.link };
  if (event.type === "tool_finished" && event.status === "delegated") return { ...message, delegated: (message.delegated || 0) + 1 };
  return message;
}

/**
 * The AI Manager's "confirm before I change this" card. `onReply` sends the owner's answer as the next
 * message; it is only given for the latest, unanswered proposal.
 */
export function ProposalCard({ groups, onReply, busy, chips = false }) {
  const total = groups.reduce((sum, group) => sum + (group.count || 0), 0);
  // On the home chat a plain list of leads reads as chips ("Rahul K. · Proposal") with a yes / not now answer.
  const asChips = (group) => chips && group.items?.length > 0 && group.items.every((item) => !item.change);
  const single = chips && groups.length === 1 ? groups[0].title.trim() : "";
  return <div className="mp" role="group" aria-label="Changes waiting for your confirmation" data-chips={chips || undefined}>
    {groups.map((group) => <div key={group.title} className="mp-group">
      <p className="mp-title">CONFIRM · {group.title.toUpperCase()}</p>
      {asChips(group) && <ul className="mp-chips">{group.items.map((item) => <li key={`${item.name}${item.detail || ""}`}>{item.name}{item.detail && <span> · {item.detail}</span>}</li>)}</ul>}
      {group.items?.length > 0 && !asChips(group) && <ul>{group.items.map((item) => <li key={`${item.name}${item.change || ""}`}>
        <span><b>{item.name}</b>{item.detail && <span> · {item.detail}</span>}</span>{item.change && <span>{item.change}</span>}</li>)}</ul>}
      {group.items?.length > 0 && group.count > group.items.length && <p className="mp-note">and {group.count - group.items.length} more</p>}
      {group.note && <p className="mp-note">{group.note}</p>}
    </div>)}
    {onReply ? <div className="mp-actions">
      <button type="button" data-kind="primary" disabled={busy} onClick={() => onReply(PROPOSAL_REPLIES.confirm)}>{single ? `Yes, ${single.charAt(0).toLowerCase()}${single.slice(1)}` : `Confirm ${total === 1 ? "this change" : `all ${total} changes`}`}</button>
      {total > 1 && !single && <button type="button" disabled={busy} onClick={() => onReply(PROPOSAL_REPLIES.review)}>Review one by one</button>}
      <button type="button" disabled={busy} onClick={() => onReply(PROPOSAL_REPLIES.cancel)}>{single ? "Not now" : "Cancel"}</button>
    </div> : <p className="mp-note">Answered</p>}
  </div>;
}

/** "✓ 4 changes saved" under a reply whose run changed records. */
export function SavedPills({ message }) {
  if (!message.saved && !message.delegated) return null;
  return <div className="mp-pills">
    {message.saved > 0 && <span>✓ {message.saved} {message.saved === 1 ? "change" : "changes"} saved</span>}
    {message.delegated > 0 && <span>✓ {message.delegated} {message.delegated === 1 ? "call" : "calls"} started</span>}
    {message.link && <a href={message.link}>Open saved record</a>}
  </div>;
}
