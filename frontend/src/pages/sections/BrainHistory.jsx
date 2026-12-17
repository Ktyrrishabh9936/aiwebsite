import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import api, { formatError } from "../../lib/api";
import "../../styles/salesmars.css";
import "./Brain.css";
import { Rows } from "../../components/Skeleton";

const SECTIONS = { business_profile: "Organisation", organization: "Company details", brand_identity: "Brand", audience: "Audience", goals_constraints: "Goals", evidence: "Evidence", decision_memory: "Rules and lessons" };
const TRIALS = [7, 15, 30];
const JUDGES = [["won", "Proposal → won rate"], ["qualified", "Qualified rate"]];
const MODES = [["suggest", "Suggest a switch, I decide"], ["auto", "Switch to the best version automatically"]];
const words = (key) => String(key).replace(/_/g, " ");
// A learned insight is stored with where it came from; the comparison reads its sentence.
const text = (value) => (value && typeof value === "object" ? (typeof value.text === "string" ? value.text.trim() : JSON.stringify(value)) : String(value ?? "").trim());
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
const percent = (value) => (value == null ? "–" : `${Math.round(value)}%`);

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
const byline = (version) => `${version.source_label}${version.author ? ` · ${version.author}` : ""}${version.source === "website" && version.note ? ` · ${version.note}` : ""}`;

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
  const keep = data?.keep_best;
  const current = versions[0];
  const best = versions.find((version) => version.id === keep?.best_id);
  const selected = versions.find((version) => version.id === picked) || current;
  const before = (version) => versions[versions.indexOf(version) + 1];
  const other = versions.find((version) => version.id === against && version.id !== selected?.id) || (selected && (before(selected) || versions.find((version) => version.id !== selected.id)));
  // Always read the comparison as older → newer.
  const [older, newer] = selected && other ? (other.number < selected.number ? [other, selected] : [selected, other]) : [];
  const groups = useMemo(() => (older ? compare(older.brain, newer.brain) : []), [older, newer]);

  const restore = async (version, keepObjections = false) => {
    if (!window.confirm(keepObjections ? `Restore v${version.number} and keep the objections learned since? Today’s brain stays in the history.`
      : `Restore v${version.number}? The brain your agents read changes back to it. Today’s brain stays in the history.`)) return;
    setBusy(version.id);
    try {
      if (keepObjections) await api.post(`/workspaces/${ws.id}/brain/versions/${version.id}/restore`, { keep_objections: true });
      else await api.post(`/workspaces/${ws.id}/brain/versions/${version.id}/restore`);
      await refresh(); await load(); setPicked(null); setAgainst(null); toast.success(`v${version.number} restored`);
    } catch (e) { toast.error(formatError(e.response?.data?.detail || "The version could not be restored.")); }
    finally { setBusy(""); }
  };
  const saveKeep = async (change) => {
    if (change.mode === "auto" && !window.confirm("Switch automatically? After the trial period the AI Manager goes back to the best version without asking, keeps the newer objections and tells you. You can undo it here.")) return;
    setBusy("keep");
    try { await api.put(`/workspaces/${ws.id}/brain/versions/keep-best`, { trial_days: keep.trial_days, judge: keep.judge, mode: keep.mode, ...change }); await load(); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || "The setting could not be saved. Try again.")); }
    finally { setBusy(""); }
  };
  const wait = async (days) => {
    setBusy("keep");
    try { await api.post(`/workspaces/${ws.id}/brain/versions/keep-best/wait`, { days }); await load(); toast.success(`We will look again in ${days} days`); }
    catch (e) { toast.error(formatError(e.response?.data?.detail || "That could not be saved. Try again.")); }
    finally { setBusy(""); }
  };
  const download = (version) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(version.brain, null, 2)], { type: "application/json" }));
    link.download = `business-brain-v${version.number}.json`; link.click(); URL.revokeObjectURL(link.href);
  };
  const shown = all ? versions : versions.slice(0, 5);
  const idea = keep?.suggestion;
  const ideaBest = idea && versions.find((version) => version.id === idea.best_id);

  return <div className="sm bn">
    <header className="bn-head"><div><h1>Brain version history</h1><p>Every update is saved as a version. Compare, restore, or let the AI keep the best one.</p></div>
      <div className="bn-actions"><Link className="bn-btn" to={`/app/w/${ws.id}/brain`}>← Business brain</Link></div></header>
    {error ? <p role="alert" className="sm-alert">{error}</p> : !data ? <div role="status" aria-label="Loading versions"><Rows count={5} rowHeight={60} avatar={false} /></div>
      : versions.length === 0 ? <section className="bn-card"><p className="bn-muted">No versions yet. The first one is saved the next time the brain changes: an edit, a website re-train, the brain conversation or a pipeline update.</p></section>
      : <div className="bn-hgrid">
        <section aria-label="Versions" className="bn-col" style={{ gap: 10 }}><ol className="bn-versions">{shown.map((version) => <li key={version.id}>
          <button type="button" className="bn-version" aria-current={version.id === selected.id ? "true" : undefined} onClick={() => { setPicked(version.id); setAgainst(null); }}>
            <span className="bn-version-top"><b>v{version.number}</b>{version.id === current.id && <span className="bn-pill">Current</span>}{version.id === best?.id && <span className="bn-pill" data-tone="best">★ Best results</span>}<time dateTime={version.created_at}>{day(version.created_at)}</time></span>
            <span className="bn-version-title">{summary(version, before(version))}</span>
            <span className="bn-version-by">{byline(version)}</span>
            {version.results?.leads > 0 && <span className="bn-version-results"><span>Qualified <b>{percent(version.results.qualified_rate)}</b></span><span>Proposal → won <b>{percent(version.results.won_rate)}</b></span></span>}</button></li>)}</ol>
          {!all && versions.length > 5 && <button type="button" className="bn-btn" data-kind="dashed" onClick={() => setAll(true)}>Show {versions.length - 5} older version{versions.length - 5 === 1 ? "" : "s"}</button>}
          {data.total > versions.length && all && <p className="bn-muted">Showing the latest {versions.length} of {data.total} versions.</p>}</section>

        <section aria-label={`Changes in v${selected.number}`} className="bn-card bn-diff">
          {!other ? <p className="bn-empty">This is the only version so far. Changes appear here after the next update.</p> : <>
            <div className="bn-diff-head"><div><h2>v{newer.number} compared with v{older.number}</h2><p className="bn-muted" style={{ marginTop: 2 }}>{newer.source_label} · {day(newer.created_at)}{newer.source === "pipeline" && newer.note ? ` · ${newer.note}` : ""}</p></div>
              <label className="bn-field">Compare with<select value={other.id} onChange={(event) => setAgainst(event.target.value)}>{versions.filter((version) => version.id !== selected.id).map((version) => <option key={version.id} value={version.id}>{`v${version.number} · ${version.id === best?.id ? "best results" : day(version.created_at)}`}</option>)}</select></label></div>
            <div className="bn-diff-body">{groups.length === 0 ? <p className="bn-empty">These two versions say the same thing.</p> : groups.map((group) => <div key={group.label}><p className="bn-diff-group">{group.label.replace(/ · /g, " › ")}</p>
              {group.same.map((line) => <div key={`s${line}`} className="bn-row"><span aria-hidden="true" /><span>{line}</span></div>)}
              {group.removed.map((line) => <div key={`r${line}`} className="bn-row" data-kind="remove"><span aria-hidden="true">−</span><span><span className="sr-only">Removed: </span>{line}</span></div>)}
              {group.added.map((line) => <div key={`a${line}`} className="bn-row" data-kind="add"><span aria-hidden="true">+</span><span><span className="sr-only">Added: </span>{line}</span></div>)}</div>)}</div>
            <div className="bn-diff-foot">{[other, selected].filter((version) => version.id !== current.id && version.id !== best?.id).map((version) => <button key={version.id} type="button" className="bn-btn" data-kind={version.id === other.id && !best ? "primary" : undefined} disabled={Boolean(busy)} onClick={() => restore(version)}>{busy === version.id ? "Restoring…" : `Restore v${version.number}`}</button>)}
              {best && best.id !== current.id && <button type="button" className="bn-btn" data-kind="primary" disabled={Boolean(busy)} onClick={() => restore(best)}>{busy === best.id ? "Restoring…" : `Restore v${best.number} · best results`}</button>}
              <button type="button" className="bn-btn" onClick={() => download(selected)}>Download as JSON</button></div></>}
        </section>

        <section className="bn-card" data-kind="feature" aria-label="Keep the best version"><h2>Keep the best version</h2>
          <p className="bn-muted">After every update the AI Manager watches results for a trial period. If the new version does worse, it suggests going back to the best one.</p>
          {idea && ideaBest && <div className="bn-suggest" data-testid="best-suggestion"><p className="bn-suggest-tag">SUGGESTION</p>
            <p>v{idea.best_number} qualified {percent(idea.best.qualified_rate)} of leads and won {percent(idea.best.won_rate)} of proposals. v{idea.current_number} is at {percent(idea.current.qualified_rate)} and {percent(idea.current.won_rate)} after {idea.days} day{idea.days === 1 ? "" : "s"}. Restore v{idea.best_number} and keep v{idea.current_number}’s new objections?</p>
            {keep.can_edit && <div className="bn-actions"><button type="button" className="bn-btn" data-kind="primary" disabled={Boolean(busy)} onClick={() => restore(ideaBest, true)}>Restore v{idea.best_number} + keep objections</button>
              <button type="button" className="bn-btn" disabled={Boolean(busy)} onClick={() => wait(idea.wait_days)}>Wait {idea.wait_days} more day{idea.wait_days === 1 ? "" : "s"}</button></div>}</div>}
          {keep ? <>
            <div className="bn-g2"><label className="bn-field">Trial period<select value={keep.trial_days} disabled={!keep.can_edit || busy === "keep"} onChange={(event) => saveKeep({ trial_days: Number(event.target.value) })}>{TRIALS.map((days) => <option key={days} value={days}>{`${days} days`}</option>)}</select></label>
              <label className="bn-field">Judge versions by<select value={keep.judge} disabled={!keep.can_edit || busy === "keep"} onChange={(event) => saveKeep({ judge: event.target.value })}>{JUDGES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label></div>
            <div className="bn-choices" role="radiogroup" aria-label="When a version does worse">{MODES.map(([id, label]) => <label key={id}>
              <input type="radio" name="bn-keep-mode" checked={keep.mode === id} disabled={!keep.can_edit || busy === "keep"} onChange={() => saveKeep({ mode: id })} />{label}</label>)}</div>
            <p className="bn-muted">Results depend on lead volume too, so a small difference over a few days may be noise. Each version needs at least {keep.min_calls} calls before it’s compared.</p>
            <p className="bn-muted">A version’s results are the leads that arrived while it was live. Restoring never deletes anything: the restored brain becomes a new version on top.</p></>
            : <p className="bn-muted">Restoring a version does not delete anything. The restored brain becomes a new version on top, so you can always go back again.</p>}</section>
      </div>}
  </div>;
}
