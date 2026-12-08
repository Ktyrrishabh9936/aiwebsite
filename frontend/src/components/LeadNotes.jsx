import { formatDateTime } from "../lib/timezone";
import { useState } from "react";
import { PhoneCall, Bot, Trash2, Send } from "lucide-react";
import "./LeadTabs.css";

/** Every note on a lead, oldest first, with what each AI call collected. Shown in the lead's Notes tab. */
export default function LeadNotes({ notes = [], saving, onAdd, onDelete }) {
  const [draft, setDraft] = useState("");
  const send = async () => { if (await onAdd(draft.trim())) setDraft(""); };
  return (
    <section className="lt-stack" aria-label="Lead notes">
      <h3>Lead Notes</h3>
      <div className="lt-notes">
        {(notes || []).length === 0 ? <p className="ld-muted">No notes yet.</p> : (notes || []).map((note) => (
          <article key={note.id} className="lt-note" data-kind={note.source === "call_agent" ? "call" : undefined}>
            {note.source === "call_agent" && (
              <div className="lt-note-tag">
                <PhoneCall size={12} />
                <span>{note.call_provider ? "AI call" : "call"}</span>
                {note.call_direction && <span>{note.call_direction}</span>}
                {note.status && <span>{note.status}</span>}
                {note.duration && <span>{note.duration}s</span>}
              </div>
            )}
            {note.source === "lead_context_agent" && (
              <div className="lt-note-tag">
                <Bot size={12} /><span>Lead Context Agent</span>
                {note.context_source && <span>{note.context_source.replaceAll("_", " ")}</span>}
              </div>
            )}
            {note.source === "manual_whatsapp" && <div className="lt-note-tag">WhatsApp · marked sent manually</div>}
            <p className="lt-note-body">{note.body}</p>
            <StructuredCallDetails note={note} />
            {note.recording_url && <a className="sm-link lt-sub" href={note.recording_url} target="_blank" rel="noreferrer">Open recording</a>}
            <div className="lt-note-meta">
              <span>{note.author}</span>
              <span>{formatDateTime(note.created_at, { dateStyle: "medium", timeStyle: "short", hour12: true })}</span>
              {onDelete && <button type="button" className="lt-icon-btn" onClick={() => onDelete(note.id)} disabled={saving} title="Remove note" aria-label="Remove note"><Trash2 size={14} /></button>}
            </div>
          </article>
        ))}
      </div>
      <div className="lt-note-add">
        <textarea className="sm-input lt-area" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add an internal lead note" aria-label="Add an internal lead note" rows={3} />
        <button type="button" className="lt-icon-btn" data-kind="primary" onClick={send} disabled={saving || !draft.trim()} title="Send note" aria-label="Send note"><Send size={16} /></button>
      </div>
    </section>
  );
}

function listItems(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map(String);
  if (value && typeof value === "object") return Object.entries(value).filter(([, v]) => v != null && String(v).trim()).map(([k, v]) => `${k}: ${v}`);
  if (typeof value === "string" && value.trim()) return value.split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
  return [];
}

function StructuredCallDetails({ note }) {
  const answers = listItems(note.answers);
  const collected = listItems(note.collected_information);
  const pending = listItems(note.pending_discussion);
  const steps = listItems(note.recommended_next_steps);
  const hasDetails = answers.length || collected.length || pending.length || steps.length || note.transcript;
  if (!hasDetails) return null;
  return (
    <div className="lt-note-extra">
      <InlineDetails label="Answers" items={answers} />
      <InlineDetails label="Collected" items={collected} />
      <InlineDetails label="Pending" items={pending} />
      <InlineDetails label="Next" items={steps} />
      {note.transcript && <details><summary>Transcript</summary><div>{note.transcript}</div></details>}
    </div>
  );
}

function InlineDetails({ label, items }) {
  if (!items.length) return null;
  return <div><b>{label}: </b>{items.slice(0, 6).join("; ")}</div>;
}
