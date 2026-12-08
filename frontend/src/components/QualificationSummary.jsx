import { formatDateTime } from "../lib/timezone";
import "./LeadTabs.css";

const CATEGORY_TONE = { hot: "proposal", warm: "proposal", cold: "meeting", junk: "lost" };

/** The latest call in short: category, status, a scheduled call that can be cancelled, the summary and the call facts. */
export default function QualificationSummary({ communication, qualification, saving, onCancel }) {
  const hasSummary = communication.latest_summary || qualification.summary || qualification.status || qualification.scheduled_for;
  if (!hasSummary) return null;
  const status = communication.last_call_status || qualification.status || "updated";
  const recording = communication.last_recording_url || qualification.recording_url;
  const callTimestamp = qualification.call_timestamp;
  const category = communication.qualification_category || qualification.qualification_category;
  const qualificationStatus = communication.qualification_status || qualification.qualification_status;
  const score = communication.qualification_score ?? qualification.qualification_score;
  const scheduledFor = qualification.status === "scheduled" && qualification.scheduled_for;
  return (
    <section className="lx-card" aria-label="Latest call summary">
      <div className="lx-card-head">
        <h2>Latest call</h2>
        <div className="lt-row">
          {category && <span className="ld-pill" data-tone={CATEGORY_TONE[category]}>{category}</span>}
          {qualificationStatus && <span className="ld-pill" data-tone={qualificationStatus === "qualified" ? "won" : qualificationStatus === "not_qualified" ? "lost" : undefined}>{qualificationStatus.replace("_", " ")}</span>}
          {score != null && score !== "" && <span className="ld-pill">{score}%</span>}
          <span className="ld-pill">{String(status).replace(/_/g, " ")}</span>
        </div>
      </div>
      {scheduledFor && (
        <div className="lt-row lt-between">
          <p><b>Scheduled for {formatDateTime(scheduledFor, { dateStyle: "medium", timeStyle: "short", hour12: true })}</b></p>
          {onCancel && <button type="button" className="ld-btn" onClick={onCancel} disabled={saving} title="Cancel scheduled call">{saving ? "Cancelling…" : "Cancel Call"}</button>}
        </div>
      )}
      {(communication.latest_summary || qualification.summary) && <p>{communication.latest_summary || qualification.summary}</p>}
      <div className="lt-row lt-sub">
        {communication.total_call_count ? <span>{communication.total_call_count} call{communication.total_call_count === 1 ? "" : "s"} tracked</span> : null}
        {(communication.disconnection_reason || qualification.disconnection_reason) && <span>Reason: {communication.disconnection_reason || qualification.disconnection_reason}</span>}
        {(communication.last_duration || qualification.duration) && <span>{communication.last_duration || qualification.duration}s</span>}
        {callTimestamp && <span>{formatDateTime(callTimestamp, { dateStyle: "medium", timeStyle: "short", hour12: true })}</span>}
        {recording && <a className="sm-link" href={recording} target="_blank" rel="noreferrer">Open recording</a>}
      </div>
    </section>
  );
}
