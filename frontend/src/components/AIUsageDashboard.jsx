import { formatDate, formatDateTime } from "../lib/timezone";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Bot, Braces, Clock3, Cpu, Loader2, RefreshCw, Sparkles, TriangleAlert, Zap } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import api, { formatError } from "../lib/api";
import "../styles/salesmars.css";
import "./SettingsPanels.css";

const EMPTY = { totals: { input_tokens: 0, output_tokens: 0, total_tokens: 0, calls: 0, failed_calls: 0, metered_calls: 0, average_latency_ms: 0 }, daily: [], processes: [], models: [], recent: [] };
const number = (value) => new Intl.NumberFormat(undefined, { notation: Number(value || 0) >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(Number(value || 0));
const dateLabel = (value) => formatDate(value, { month: "short", day: "numeric" });

export default function AIUsageDashboard({ wsId }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const response = await api.get(`/workspaces/${wsId}/ai-usage`, { params: { days } }); setData({ ...EMPTY, ...response.data }); }
    catch (requestError) { setError(formatError(requestError.response?.data?.detail || requestError.message)); }
    finally { setLoading(false); }
  }, [days, wsId]);
  useEffect(() => { load(); }, [load]);
  const maxProcess = Math.max(1, ...data.processes.map((item) => item.total_tokens));
  const meteringRate = data.totals.calls ? Math.round((data.totals.metered_calls / data.totals.calls) * 100) : 100;
  const chart = useMemo(() => data.daily.map((row) => ({ ...row, label: dateLabel(row.day) })), [data.daily]);

  return <section className="sp sp-card" aria-labelledby="ai-usage-heading">
    <div className="sp-head"><div><h2 id="ai-usage-heading" className="sp-title"><Sparkles size={16} aria-hidden="true" style={{ color: "var(--sm-mars-orange)" }} /> AI consumption <span className="sp-pill" data-tone="ok">Live meter</span></h2><p className="sp-muted">Bedrock and Claude usage by workflow. Token records contain counts and operational metadata only; prompts and responses are not stored.</p></div>
      <div className="sp-actions"><select aria-label="Usage period" value={days} onChange={(event) => setDays(Number(event.target.value))} className="sp-input" data-size="sm"><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select><button type="button" onClick={load} disabled={loading} className="sp-btn" data-kind="icon" title="Refresh usage" aria-label="Refresh usage"><RefreshCw size={16} className={loading ? "sp-spin" : undefined} aria-hidden="true" /></button></div></div>
    {error ? <div role="alert" className="sp-note" data-tone="error"><TriangleAlert size={16} aria-hidden="true" /> {error}</div> : <>
      <div className="sp-grid4"><Metric icon={Zap} label="Total tokens" value={number(data.totals.total_tokens)} detail={`${number(data.totals.calls)} model calls`} /><Metric icon={Braces} label="Input tokens" value={number(data.totals.input_tokens)} detail="Prompts and context" /><Metric icon={Bot} label="Output tokens" value={number(data.totals.output_tokens)} detail="Generated results" /><Metric icon={Clock3} label="Average latency" value={`${number(data.totals.average_latency_ms)} ms`} detail={`${meteringRate}% calls token-metered`} /></div>
      <div className="sp-split"><div className="sp-box"><div className="sp-between"><div><h3 className="sp-sub">Consumption signal</h3><p className="sp-small">Daily input and output tokens</p></div><Activity size={16} aria-hidden="true" style={{ color: "var(--sm-mars-orange)" }} /></div><div className="sp-chart">{loading ? <div className="sp-chart-wait"><Loader2 size={20} className="sp-spin" aria-hidden="true" /></div> : <ResponsiveContainer width="100%" height="100%"><AreaChart data={chart} margin={{ top: 8, right: 8, left: -15, bottom: 0 }}><defs><linearGradient id="inputTokens" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#FF5A1F" stopOpacity={0.5}/><stop offset="95%" stopColor="#FF5A1F" stopOpacity={0}/></linearGradient><linearGradient id="outputTokens" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#FFD9A8" stopOpacity={0.4}/><stop offset="95%" stopColor="#FFD9A8" stopOpacity={0}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" stroke="#3A2A23" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11, fill: "#B9A99C" }} tickLine={false} axisLine={false} minTickGap={24} /><YAxis tick={{ fontSize: 11, fill: "#B9A99C" }} tickLine={false} axisLine={false} tickFormatter={number} /><Tooltip contentStyle={{ background: "#17110F", border: "1px solid #3A2A23", borderRadius: 10, color: "#F5F0E8", fontSize: 12 }} formatter={(value, name) => [number(value), name === "input_tokens" ? "Input" : "Output"]} /><Area type="monotone" dataKey="input_tokens" stroke="#FF5A1F" fill="url(#inputTokens)" strokeWidth={2} /><Area type="monotone" dataKey="output_tokens" stroke="#FFD9A8" fill="url(#outputTokens)" strokeWidth={2} /></AreaChart></ResponsiveContainer>}</div></div><div className="sp-box"><div><h3 className="sp-sub">Processes consuming AI</h3><p className="sp-small">Ranked by total tokens</p></div><div className="sp-bars">{!data.processes.length ? <EmptyUsage /> : data.processes.slice(0, 7).map((item) => <div key={item.key}><div className="sp-bar-top"><span>{item.label}</span><span>{number(item.total_tokens)}</span></div><div className="sp-track" data-size="sm"><div style={{ width: `${Math.max(3, (item.total_tokens / maxProcess) * 100)}%` }} /></div><p className="sp-small" style={{ marginTop: 4 }}>{item.calls} calls · {number(item.input_tokens)} in / {number(item.output_tokens)} out</p></div>)}</div></div></div>
      <div className="sp-grid2"><Breakdown title="Models and providers" icon={Cpu} empty="Model usage will appear after the next AI action." rows={data.models.map((item) => ({ title: item.model, subtitle: item.provider.replaceAll("_", " "), value: `${number(item.total_tokens)} tokens`, note: `${item.calls} calls` }))} /><Breakdown title="Recent activity" icon={Activity} empty="New AI actions will be recorded here." rows={data.recent.map((item) => ({ title: data.processes.find((process) => process.key === item.process)?.label || item.process?.replaceAll("_", " ") || "AI action", subtitle: `${item.provider?.replaceAll("_", " ")} · ${formatDateTime(item.created_at)}`, value: `${number(item.total_tokens)} tokens`, note: item.status === "success" ? `${number(item.latency_ms)} ms` : "Failed" }))} /></div>
      {!data.totals.calls && <p className="sp-small" style={{ textAlign: "center" }}>Metering starts with AI requests made after this update; earlier AI calls do not contain recoverable workspace token records.</p>}
    </>}
  </section>;
}

function Metric({ icon: Icon, label, value, detail }) { return <div className="sp-tile"><Icon size={16} aria-hidden="true" /><p className="sp-tile-value">{value}</p><p className="sp-tile-label" style={{ color: "var(--sm-warm-ivory)", fontWeight: 600 }}>{label}</p><p className="sp-tile-note">{detail}</p></div>; }
function EmptyUsage() { return <div className="sp-empty">Run an AI workflow to begin metering.</div>; }
function Breakdown({ title, icon: Icon, empty, rows }) { return <div className="sp-box"><h3 className="sp-sub" style={{ display: "flex", alignItems: "center", gap: 8 }}><Icon size={16} aria-hidden="true" style={{ color: "var(--sm-mars-orange)" }} /> {title}</h3>{!rows.length ? <p className="sp-small" style={{ padding: "24px 0", textAlign: "center" }}>{empty}</p> : <div className="sp-lines">{rows.slice(0, 6).map((row, index) => <div key={`${row.title}-${index}`} className="sp-line"><div><p>{row.title}</p><p>{row.subtitle}</p></div><div><p style={{ fontWeight: 600, textTransform: "none" }}>{row.value}</p><p style={{ textTransform: "none" }}>{row.note}</p></div></div>)}</div>}</div>; }
