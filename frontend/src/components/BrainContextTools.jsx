import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import Modal from "./Modal";

// Extra context the owner gives the AI: documents and free notes, any amount, any kind of business.
// Lives in /brain/context; the AI Manager, the strategist and the daily plan read it.
const ACCEPT = ".pdf,.docx,.txt,.md,.markdown,.csv";
const describe = (value) => {
  if (Array.isArray(value)) return value.map(describe).filter(Boolean).join("; ");
  if (value && typeof value === "object") return Object.entries(value).map(([key, item]) => { const text = describe(item); return text ? `${key.replaceAll("_", " ")}: ${text}` : ""; }).filter(Boolean).join(" · ");
  return typeof value === "string" ? value : "";
};
const KIND = { document: "Document", note: "Note", chat: "From the chat" };
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

/** Loads and changes the workspace's extra context. `onBrainChanged` runs after a suggestion is accepted. */
export function useBrainContext(wsId, onBrainChanged) {
  const [context, setContext] = useState(null);
  const [busy, setBusy] = useState("");
  const base = `/workspaces/${wsId}/brain/context`;
  const reload = useCallback(() => api.get(base).then(({ data }) => setContext(data)).catch(() => setContext((current) => current || { items: [], suggestions: [] })), [base]);
  useEffect(() => { reload(); }, [reload]);
  const run = async (key, request, done) => {
    setBusy(key);
    try { const { data } = await request(); setContext(data); if (done) toast.success(typeof done === "function" ? done(data) : done); return data; }
    catch (err) { toast.error(formatError(err.response?.data?.detail || "That did not work. Nothing was changed; try again.")); return null; }
    finally { setBusy(""); }
  };
  return {
    context, busy, reload,
    upload: (file) => { const form = new FormData(); form.append("file", file); return run("upload", () => api.post(`${base}/upload`, form), null); },
    addNote: (title, text) => run("note", () => api.post(`${base}/notes`, { title, text }), "Saved. The AI uses it straight away."),
    remove: (id) => run(`remove-${id}`, () => api.delete(`${base}/items/${id}`), "Removed"),
    accept: async (id) => { const data = await run(`accept-${id}`, () => api.post(`${base}/suggestions/${id}/accept`), "Added to your Brain. Saved as a new version."); if (data) onBrainChanged?.(); return data; },
    dismiss: (id) => run(`dismiss-${id}`, () => api.post(`${base}/suggestions/${id}/dismiss`), "Dismissed"),
  };
}

/** "Upload a document", "Add notes" and "Your context (N)" — shown at the top of the Brain and strategy chats. */
export function ContextBar({ tools, onUploaded, label = "Give the AI more context" }) {
  const { context, busy, upload, addNote, remove } = tools;
  const file = useRef(null);
  const [note, setNote] = useState(null);       // { title, text } while the note form is open
  const [list, setList] = useState(false);
  const pick = async (event) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    if (chosen.size > (context?.limits?.upload_mb || 10) * 1024 * 1024) { toast.error(`This file is larger than ${context?.limits?.upload_mb || 10} MB.`); return; }
    const data = await upload(chosen);
    if (!data) return;
    toast.success(data.analysed ? `Read “${data.saved.title}”.${data.suggested ? ` ${data.suggested} suggested update${data.suggested === 1 ? "" : "s"} to review.` : ""}` : `Saved “${data.saved.title}”. The AI can use it; a summary was not ready this time.`);
    onUploaded?.(data);
  };
  const count = context?.items?.length || 0;
  return <div className="bc-bar" aria-label={label}>
    <input ref={file} type="file" accept={ACCEPT} hidden onChange={pick} data-testid="brain-context-file" />
    <button type="button" className="bn-btn" disabled={Boolean(busy)} onClick={() => file.current?.click()}>{busy === "upload" ? "Reading the document…" : "Upload a document"}</button>
    <button type="button" className="bn-btn" disabled={Boolean(busy)} onClick={() => setNote({ title: "", text: "" })}>Add notes</button>
    {count > 0 && <button type="button" className="bn-text" data-tone="quiet" onClick={() => setList(true)}>Your context ({count})</button>}
    <span className="bc-hint">PDF, Word, text or Markdown, up to {context?.limits?.upload_mb || 10} MB</span>

    {note && <Modal as="form" size="lg" title="Add notes for the AI" subtitle="Anything about your business, in your own words: plans, rules, what you want and don't want. Add as much as you like." locked={busy === "note"}
      onClose={() => setNote(null)} onSubmit={async (event) => { event.preventDefault(); if (await addNote(note.title.trim(), note.text)) setNote(null); }}
      footer={<><button type="button" className="bn-btn" onClick={() => setNote(null)} disabled={busy === "note"}>Cancel</button>
        <button type="submit" className="bn-btn" data-kind="primary" disabled={busy === "note" || !note.text.trim()}>{busy === "note" ? "Saving…" : "Save notes"}</button></>}>
      <label className="bn-field">Title (optional)<input type="text" maxLength={200} value={note.title} onChange={(event) => setNote({ ...note, title: event.target.value })} placeholder="e.g. Pricing rules" /></label>
      <label className="bn-field" style={{ marginTop: 12 }}>Notes<textarea rows={10} maxLength={context?.limits?.note_chars || 60000} value={note.text} onChange={(event) => setNote({ ...note, text: event.target.value })} placeholder="Write or paste anything" /></label>
    </Modal>}

    {list && <Modal size="lg" title="Your extra context" subtitle="Notes and documents the AI reads alongside your Brain." onClose={() => setList(false)}
      footer={<button type="button" className="bn-btn" onClick={() => setList(false)}>Close</button>}>
      <ul className="bn-list">{(context?.items || []).map((item) => <li key={item.id}>
        <p><b>{item.title}</b></p>
        {item.summary ? <p className="bc-body">{item.summary}</p> : <p className="bc-body">{item.text}{item.chars > item.text.length ? "…" : ""}</p>}
        {(item.wants.length > 0 || item.avoids.length > 0) && <p className="bc-body">{item.wants.length > 0 && <>Wants: {item.wants.join("; ")}. </>}{item.avoids.length > 0 && <>Avoids: {item.avoids.join("; ")}.</>}</p>}
        <p><span>{[KIND[item.kind] || "Note", item.filename, day(item.created_at)].filter(Boolean).join(" · ")}</span>
          <button type="button" className="bn-text" data-tone="quiet" disabled={Boolean(busy)} aria-label={`Remove ${item.title}`} onClick={() => remove(item.id)}>Remove</button></p></li>)}</ul>
      {!count && <p className="bn-muted">Nothing yet.</p>}
    </Modal>}
  </div>;
}

/** Suggested Brain updates (from documents and the chat). Nothing changes until the owner accepts one. */
export function SuggestionList({ tools }) {
  const { context, busy, accept, dismiss } = tools;
  const items = context?.suggestions || [];
  if (!items.length) return null;
  return <div className="bn-suggest" data-testid="brain-suggestions"><p className="bn-suggest-tag">SUGGESTED UPDATES · {items.length}</p>
    {items.map((item) => <div key={item.id} className="bc-suggestion">
      <p><b>{item.topic_label}</b>{item.source_title ? ` · from ${item.source_title}` : ""}</p>
      <p>{describe(item.value)}</p>
      {item.reason && <p className="bn-muted">{item.reason}</p>}
      <div className="bn-actions"><button type="button" className="bn-btn" data-kind="primary" disabled={Boolean(busy)} onClick={() => accept(item.id)}>{busy === `accept-${item.id}` ? "Adding…" : "Add to Brain"}</button>
        <button type="button" className="bn-btn" disabled={Boolean(busy)} onClick={() => dismiss(item.id)}>Dismiss</button></div></div>)}</div>;
}

/** What the AI took from a document, as a chat message. */
export function documentMessage(data) {
  const saved = data?.saved;
  if (!saved) return "";
  const lines = [`I read “${saved.title}”.`];
  if (saved.summary) lines.push(saved.summary);
  if (saved.wants?.length) lines.push(`What you want: ${saved.wants.join("; ")}.`);
  if (saved.avoids?.length) lines.push(`What you don't want: ${saved.avoids.join("; ")}.`);
  if (data.suggested) lines.push(`I found ${data.suggested} update${data.suggested === 1 ? "" : "s"} for your Brain. Review ${data.suggested === 1 ? "it" : "them"} under Suggested updates.`);
  if (!data.analysed) lines.push("I saved it as context. A summary was not ready this time.");
  return lines.join("\n\n");
}
