import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../../../lib/api";
import Modal from "../../../components/Modal";
import { TAG_HEX } from "../../../components/LeadParts";
import { Lines } from "../../../components/Skeleton";

const NAMES = { emerald: "Green", amber: "Amber", blue: "Blue", violet: "Violet", rose: "Red", slate: "Grey", cyan: "Teal", orange: "Orange" };
const failed = (error) => toast.error(formatError(error.response?.data?.detail || error.message));

/** Reusable lead tags: the list leads pick from, with how many leads carry each. */
export default function CrmTags({ base }) {
  const [tags, setTags] = useState(null);
  const [colors, setColors] = useState(Object.keys(NAMES));
  const [edit, setEdit] = useState(null); // { from, label, color }; from "" is a new tag
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => api.get(`${base}/tag-library/usage`).then(({ data }) => { setTags(data.tags || []); if (data.colors?.length) setColors(data.colors); })
    .catch((e) => setError(formatError(e.response?.data?.detail || e.message))), [base]);
  useEffect(() => { load(); }, [load]);

  const submit = async (event) => {
    event.preventDefault(); setBusy(true);
    try {
      if (edit.from) {
        const { data } = await api.patch(`${base}/tag-library/${encodeURIComponent(edit.from)}`, { label: edit.label.trim(), color: edit.color });
        toast.success(data.leads_changed ? `Tag saved on ${data.leads_changed} lead${data.leads_changed === 1 ? "" : "s"}` : "Tag saved");
      } else {
        await api.put(`${base}/tag-library`, { names: [edit.label.trim()], color: edit.color });
        toast.success("Tag added");
      }
      setEdit(null); await load();
    } catch (e) { failed(e); } finally { setBusy(false); }
  };
  const remove = async (tag) => {
    if (!window.confirm(tag.leads ? `Delete “${tag.label}”? It is removed from ${tag.leads} lead${tag.leads === 1 ? "" : "s"}.` : `Delete “${tag.label}”?`)) return;
    setBusy(true);
    try { await api.delete(`${base}/tag-library/${encodeURIComponent(tag.label)}`); toast.success("Tag deleted"); setEdit(null); await load(); }
    catch (e) { failed(e); } finally { setBusy(false); }
  };

  return <section className="st-card">
    <div className="st-head"><h2>Lead tags</h2><button type="button" className="sm-link" onClick={() => setEdit({ from: "", label: "", color: "blue" })}>+ Add tag</button></div>
    <p className="st-muted">The tags your team picks from on a lead. Renaming or deleting a tag changes it on every lead in this workspace.</p>
    {error && <p role="alert" className="sm-alert">{error}</p>}
    {!tags && !error && <div className="sk-stack" role="status" aria-label="Loading tags"><Lines count={3} /></div>}
    {tags && tags.length === 0 && <p className="st-muted">No tags yet.</p>}
    {tags && tags.length > 0 && <table className="st-fields cs-tags"><tbody>{tags.map((tag) => <tr key={tag.label}>
      <td><span className="cs-tag" style={{ borderColor: TAG_HEX[tag.color] || TAG_HEX.slate, color: TAG_HEX[tag.color] || TAG_HEX.slate, background: `${TAG_HEX[tag.color] || TAG_HEX.slate}22` }}>{tag.label}</span></td>
      <td>{tag.leads ? `${tag.leads} lead${tag.leads === 1 ? "" : "s"}` : "Not used yet"}</td>
      <td><button type="button" className="st-mini" aria-label={`Edit ${tag.label}`} disabled={busy} onClick={() => setEdit({ from: tag.label, label: tag.label, color: tag.color || "blue", leads: tag.leads })}>Edit</button></td></tr>)}</tbody></table>}
    {edit && <Modal as="form" bodyClassName="st" title={edit.from ? "Edit tag" : "Add tag"} onClose={() => setEdit(null)} locked={busy} onSubmit={submit}
      footer={<><button type="button" className="st-btn" onClick={() => setEdit(null)}>Cancel</button>
        {edit.from && <button type="button" className="st-btn" disabled={busy} onClick={() => remove({ label: edit.from, leads: edit.leads })}>Delete tag</button>}
        <button type="submit" className="st-btn" data-kind="primary" disabled={busy || !edit.label.trim()}>{busy ? "Saving…" : "Save"}</button></>}>
      <label className="sm-field">Tag name<input className="sm-input" aria-label="Tag name" required maxLength={50} value={edit.label} onChange={(event) => setEdit({ ...edit, label: event.target.value })} /></label>
      <div className="sm-field">Colour<span className="st-swatches" role="radiogroup" aria-label="Tag colour">{colors.filter((key) => TAG_HEX[key]).map((key) =>
        <button key={key} type="button" role="radio" aria-checked={edit.color === key} aria-label={NAMES[key] || key} title={NAMES[key] || key} className="st-dot" style={{ background: TAG_HEX[key] }} onClick={() => setEdit({ ...edit, color: key })} />)}</span></div>
      {edit.from && edit.leads > 0 && edit.label.trim() && edit.label.trim() !== edit.from && <p className="st-muted">“{edit.from}” becomes “{edit.label.trim()}” on {edit.leads} lead{edit.leads === 1 ? "" : "s"}.</p>}
    </Modal>}
  </section>;
}
