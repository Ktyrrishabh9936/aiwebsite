import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import "../../styles/salesmars.css";
import "./Brain.css";

const SECTIONS = { business_profile: "Organisation", organization: "Company details", brand_identity: "Brand", audience: "Audience", goals_constraints: "Goals", evidence: "Evidence", decision_memory: "Decision memory" };
const words = (key) => String(key).replace(/_/g, " ");
const text = (value) => (value && typeof value === "object" ? JSON.stringify(value) : String(value ?? "").trim());
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

/** A brain as "Section · Field" → list of lines, so two versions can be compared line by line. */
export function flatten(brain) {
  const out = new Map();
  const put = (label, value) => { const list = (Array.isArray(value) ? value : [value]).map(text).filter(Boolean); if (list.length) out.set(label, list); };
  for (const [section, fields] of Object.entries(brain || {})) {
    const title = SECTIONS[section] || words(section);
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) { put(title, fields); continue; }
    for (const [key, value] of Object.entries(fields)) {
      if (key === "icps" && Array.isArray(value)) {
        put(`${title} · ICPs`, value.map((icp) => icp?.name));
        value.forEach((icp, index) => Object.entries(icp || {}).forEach(([part, list]) => { if (part !== "name") put(`${title} · ${icp.name || `ICP ${index + 1}`} · ${words(part)}`, list); }));
      } else put(`${title} · ${words(key)}`, value);
    }
  }
  return out;
}
/** Groups that differ between an older and a newer brain. */
export function compare(older, newer) {
  const a = flatten(older), b = flatten(newer);
  return [...new Set([...a.keys(), ...b.keys()])].map((label) => {
    const before = a.get(label) || [], after = b.get(label) || [];
    return { label, same: after.filter((line) => before.includes(line)), added: after.filter((line) => !before.includes(line)), removed: before.filter((line) => !after.includes(line)) };
  }).filter((group) => group.added.length || group.removed.length);
}
function summary(version, previous) {
  if (version.source === "restore") return `Restored ${version.note || "an earlier version"}`;
  if (!previous) return version.source === "start" ? "Brain before version history" : "First saved version";
  const groups = compare(previous.brain, version.brain);
  if (!groups.length) return "No visible change";
  const name = (group) => group.label.split(" · ").pop();
  const parts = groups.slice(0, 2).map((group) => (group.added.length && group.removed.length ? `${name(group)} changed` : group.added.length ? `+${group.added.length} ${name(group)}` : `−${group.removed.length} ${name(group)}`));
  return parts.join(" · ") + (groups.length > 2 ? ` · +${groups.length - 2} more` : "");
}

export default function BrainHistory() {
  const { ws, refresh } = useOutletContext();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState(null);
  const [against, setAgainst] = useState(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => api.get(`/workspaces/${ws.id}/brain/versions`).then(({ data: result }) => { setData(result); setError(""); })
    .catch((e) => setError(e.response?.status === 404 ? "Version history needs the updated backend. Deploy it, then reload." : formatError(e.response?.data?.detail || "Version history could not be loaded."))), [ws.id]);
  useEffect(() => { load(); }, [load]);

  const versions = useMemo(() => data?.versions || [], [data]);
  const current = versions[0];
  const selected = versions.find((version) => version.id === picked) || current;
  const before = (version) => versions[versions.indexOf(version) + 1];
  const other = versions.find((version) => version.id === against && version.id !== selected?.id) || (selected && (before(selected) || versions.find((version) => version.id !== selected.id)));
  // Always read the comparison as older → newer.
  const [older, newer] = selected && other ? (other.number < selected.number ? [other, selected] : [selected, other]) : [];
  const groups = useMemo(() => (older ? compare(older.brain, newer.brain) : []), [older, newer]);

  const restore = async (version) => {
    if (!window.confirm(`Restore v${version.number}? The brain your agents read changes back to it. Today’s brain stays in the history.`)) return;
    setBusy(version.id);
    try { await api.post(`/workspaces/${ws.id}/brain/versions/${version.id}/restore`); await refresh(); await load(); setPicked(null); setAgainst(null); toast.success(`v${version.number} restored`); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || "The version could not be restored.")); }
    finally { setBusy(""); }
  };
  const download = (version) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(version.brain, null, 2)], { type: "application/json" }));
    link.download = `business-brain-v${version.number}.json`; link.click(); URL.revokeObjectURL(link.href);
  };
  const shown = all ? versions : versions.slice(0, 5);

  return <div className="sm bn">
    <header className="bn-head"><div><h1>Brain version history</h1><p>Every update is saved as a version. Compare two versions, or restore an earlier one.</p></div>
      <div className="bn-actions"><Link className="bn-btn" to={`/app/w/${ws.id}/brain`}>← Business brain</Link></div></header>
    {error ? <p role="alert" className="sm-alert">{error}</p> : !data ? <p className="bn-muted">Loading versions…</p>
      : versions.length === 0 ? <section className="bn-card"><p className="bn-muted">No versions yet. The first one is saved the next time the brain changes: an edit, a website re-train, the brain conversation or an AI Manager update.</p></section>
      : <div className="bn-hgrid">
        <section aria-label="Versions" className="bn-col" style={{ gap: 10 }}><ol className="bn-versions">{shown.map((version) => <li key={version.id}>
          <button type="button" className="bn-version" aria-current={version.id === selected.id ? "true" : undefined} onClick={() => { setPicked(version.id); setAgainst(null); }}>
            <span className="bn-version-top"><b>v{version.number}</b>{version.id === current.id && <span className="bn-pill">Current</span>}<time dateTime={version.created_at}>{day(version.created_at)}</time></span>
            <span className="bn-version-title">{summary(version, before(version))}</span>
            <span className="bn-version-by">{version.source_label}{version.author ? ` · ${version.author}` : ""}{version.source === "website" && version.note ? ` · ${version.note}` : ""}</span></button></li>)}</ol>
          {!all && versions.length > 5 && <button type="button" className="bn-btn" onClick={() => setAll(true)}>Show {versions.length - 5} older version{versions.length - 5 === 1 ? "" : "s"}</button>}
          {data.total > versions.length && all && <p className="bn-muted">Showing the latest {versions.length} of {data.total} versions.</p>}</section>

        <section aria-label={`Changes in v${selected.number}`} className="bn-card bn-diff">
          {!other ? <p className="bn-empty">This is the only version so far. Changes appear here after the next update.</p> : <>
            <div className="bn-diff-head"><div><h2>v{newer.number} compared with v{older.number}</h2><p className="bn-muted" style={{ marginTop: 2 }}>{newer.source_label} · {day(newer.created_at)}</p></div>
              <label className="bn-field">Compare with<select value={other.id} onChange={(event) => setAgainst(event.target.value)}>{versions.filter((version) => version.id !== selected.id).map((version) => <option key={version.id} value={version.id}>{`v${version.number} · ${day(version.created_at)}`}</option>)}</select></label></div>
            <div className="bn-diff-body">{groups.length === 0 ? <p className="bn-empty">These two versions say the same thing.</p> : groups.map((group) => <div key={group.label}><p className="bn-diff-group">{group.label}</p>
              {group.same.map((line) => <div key={`s${line}`} className="bn-row"><span aria-hidden="true" /><span>{line}</span></div>)}
              {group.removed.map((line) => <div key={`r${line}`} className="bn-row" data-kind="remove"><span aria-hidden="true">−</span><span><span className="sr-only">Removed: </span>{line}</span></div>)}
              {group.added.map((line) => <div key={`a${line}`} className="bn-row" data-kind="add"><span aria-hidden="true">+</span><span><span className="sr-only">Added: </span>{line}</span></div>)}</div>)}</div>
            <div className="bn-diff-foot">{[other, selected].filter((version) => version.id !== current.id).map((version) => <button key={version.id} type="button" className="bn-btn" data-kind={version.id === other.id ? "primary" : undefined} disabled={Boolean(busy)} onClick={() => restore(version)}>{busy === version.id ? "Restoring…" : `Restore v${version.number}`}</button>)}
              <button type="button" className="bn-btn" onClick={() => download(selected)}>Download v{selected.number} as JSON</button></div></>}
        </section>

        <section className="bn-card" data-kind="feature"><h2>How versions work</h2>
          <p className="bn-muted">A version is saved each time the brain changes: your edits, a website re-train, the brain conversation and AI Manager updates.</p>
          <p className="bn-muted">Restoring a version does not delete anything. The restored brain becomes a new version on top, so you can always go back again.</p>
          <p className="bn-muted">Website pages read during training and your sales strategy are not part of a version.</p></section>
      </div>}
  </div>;
}
