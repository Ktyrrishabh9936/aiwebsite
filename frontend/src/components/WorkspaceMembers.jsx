import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import { useSalesPeople } from "./SalesTeam";

export default function WorkspaceMembers({ wsId, invite: showInvite = true }) {
  const people = useSalesPeople(wsId);
  const [data, setData] = useState({ items: [], invitations: [] });
  const [personId, setPersonId] = useState("");
  const [email, setEmail] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => { try { const response = await api.get(`/workspaces/${wsId}/members`); setData({ items: [], invitations: [], ...response.data }); setError(""); } catch (err) { setError(formatError(err.response?.data?.detail)); } }, [wsId]);
  useEffect(() => { load(); }, [load]);
  const invite = async (event) => {
    event.preventDefault(); setBusy(true);
    try { const response = await api.post(`/workspaces/${wsId}/members/invite`, { sales_person_id: personId, email }); setLink(`${window.location.origin}${response.data.invite_path}`); await load(); toast.success("Invitation created. Copy the link and share it with the invited person."); }
    catch (err) { toast.error(formatError(err.response?.data?.detail)); }
    finally { setBusy(false); }
  };
  const toggle = async (member) => { setBusy(true); try { await api.patch(`/workspaces/${wsId}/members/${encodeURIComponent(member.id)}`, { active: !member.active }); await load(); toast.success(member.active ? "Workspace access revoked" : "Workspace access restored"); } catch (err) { toast.error(formatError(err.response?.data?.detail)); } finally { setBusy(false); } };
  const revoke = async (invitation) => { setBusy(true); try { await api.delete(`/workspaces/${wsId}/members/invitations/${encodeURIComponent(invitation.id)}`); setLink(""); await load(); } catch (err) { toast.error(formatError(err.response?.data?.detail)); } finally { setBusy(false); } };
  const copy = async () => { try { await navigator.clipboard.writeText(link); toast.success("Invitation copied"); } catch { toast.error("Select and copy the invitation link"); } };
  if (!showInvite && !error && !data.items.length && !data.invitations.length) return null;
  return <section className="st-card">
    <div className="st-head"><h2>Workspace login & access</h2></div>
    <p className="st-muted">A login lets a sales agent or channel partner see only the leads they are allowed to see, and their own results. Invitations expire in seven days.</p>
    {showInvite && <form onSubmit={invite} className="st-add">
      <select className="sm-input" aria-label="Person to invite" value={personId} required onChange={(event) => { setPersonId(event.target.value); setEmail(people.find((person) => person.id === event.target.value)?.email || ""); }}><option value="">Choose active sales person</option>{people.filter((person) => person.active).map((person) => <option key={person.id} value={person.id} label={`${person.name} (${person.role === "sales_agent" ? "Sales agent" : "Channel partner"})`} />)}</select>
      <input className="sm-input" aria-label="Invitation email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Their login email" />
      <button className="st-btn" data-kind="primary" disabled={busy || !personId}>Create invitation</button></form>}
    {showInvite && link && <div className="st-inline st-link"><input className="sm-input" aria-label="Invitation link" readOnly value={link} onFocus={(event) => event.target.select()} /><button type="button" className="st-btn" onClick={copy}>Copy invitation</button></div>}
    {error && <p role="alert" className="sm-alert" data-tone="error">{error}</p>}
    {(data.items.length > 0 || data.invitations.length > 0) && <ul className="st-list st-access">
      {data.items.map((member) => <li key={member.id}><span><b>{member.name}</b><span>{member.email} · {member.role.replaceAll("_", " ")} · {member.active ? "Access active" : "Access revoked"}</span></span><button type="button" className="st-btn" disabled={busy} onClick={() => toggle(member)}>{member.active ? "Revoke access" : "Restore access"}</button></li>)}
      {data.invitations.map((invitation) => <li key={invitation.id}><span><b>{invitation.email}</b><span>Invitation pending</span></span><button type="button" className="st-btn" disabled={busy} onClick={() => revoke(invitation)}>Revoke invitation</button></li>)}</ul>}
  </section>;
}
