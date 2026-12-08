import { useCallback, useEffect, useState } from "react";
import { CircleAlert, CreditCard, RefreshCw } from "lucide-react";
import api, { formatError } from "../lib/api";
import "../styles/salesmars.css";
import "./SettingsPanels.css";

const money = (value) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value || 0));
const number = (value) => new Intl.NumberFormat().format(Number(value || 0));

export default function BillingDashboard({ wsId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get(`/workspaces/${wsId}/billing`);
      setData(response.data);
    } catch (requestError) {
      setError(formatError(requestError.response?.data?.detail || requestError.message));
    } finally {
      setLoading(false);
    }
  }, [wsId]);
  useEffect(() => { load(); }, [load]);

  const credit = Number(data?.monthly_credit_usd || 0);
  const used = Number(data?.estimated_usage_usd || 0);
  const progress = credit > 0 ? Math.min(100, (used / credit) * 100) : 0;
  return <section aria-labelledby="billing-heading" className="sp sp-card">
    <div className="sp-head">
      <div><h2 id="billing-heading" className="sp-title"><CreditCard size={16} aria-hidden="true" style={{ color: "var(--sm-mars-orange)" }} /> Billing and AI credit</h2><p className="sp-muted">Monthly account usage across all your workspaces. Amounts are estimates in USD.</p></div>
      <button type="button" onClick={load} disabled={loading} className="sp-btn"><RefreshCw size={16} className={loading ? "sp-spin" : undefined} aria-hidden="true" /> Refresh</button>
    </div>
    {error ? <p role="alert" className="sp-note" data-tone="error">{error}</p> : loading && !data ? <p className="sp-muted">Loading billing usage…</p> : data && <>
      <p className="sp-small">Current period: {data.period_start} to {data.period_end_exclusive} (exclusive), UTC · {number(data.workspace_count)} workspace{data.workspace_count === 1 ? "" : "s"}</p>
      <div className="sp-grid3">
        <Metric label="Monthly AI credit" value={money(data.monthly_credit_usd)} />
        <Metric label="Estimated AI usage" value={money(data.estimated_usage_usd)} />
        <Metric label="Estimated remaining" value={data.estimated_remaining_usd == null ? "Pending" : money(data.estimated_remaining_usd)} />
      </div>
      <div><div className="sp-meter-top"><span>Priced usage against monthly credit</span><span>{credit > 0 ? Math.round((used / credit) * 100) : 0}%</span></div><div role="progressbar" aria-label="AI credit used" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} className="sp-track" data-over={used >= credit ? "" : undefined}><div style={{ width: `${progress}%` }} /></div></div>
      {used >= credit && credit > 0 && <p role="status" className="sp-warn">Priced usage has reached the monthly AI credit{data.estimate_complete ? ` by ${money(Math.max(0, used - credit))}` : ""}. AI requests remain available while billing is in report and warn mode.</p>}
      {used >= credit * 0.8 && used < credit && credit > 0 && <p role="status" className="sp-warn">Priced AI usage has reached 80% of the monthly credit.</p>}
      {!data.estimate_complete && <div role="status" className="sp-note"><CircleAlert size={16} aria-hidden="true" /><span>The balance is pending: {number(data.unpriced_calls)} unpriced {data.unpriced_calls === 1 ? "call" : "calls"} and {number(data.unmetered_calls)} {data.unmetered_calls === 1 ? "call" : "calls"} without token counts. The displayed usage is only the priced portion. Ask the account operator to configure model rates before treating this as a full estimate.</span></div>}
      <p className="sp-small">{number(data.priced_calls)} priced calls · {number(data.input_tokens)} input tokens · {number(data.output_tokens)} output tokens. Rates are configured by the account operator; this is an estimate, not an AWS invoice. Voice, telephony, SMS, and other provider charges are not included. AI requests are not blocked at the credit limit.</p>
      {data.models?.length > 0 && <div className="sp-scroll"><table className="sp-table"><thead><tr><th scope="col">Model</th><th scope="col">Calls</th><th scope="col">Tokens in / out</th><th scope="col">Estimated cost</th></tr></thead><tbody>{data.models.map((row) => <tr key={`${row.provider}:${row.model}`}><td>{row.model}<span>{row.provider}{row.unpriced_calls ? ` · ${row.unpriced_calls} unpriced` : ""}</span></td><td>{number(row.calls)}</td><td>{number(row.input_tokens)} / {number(row.output_tokens)}</td><td>{row.unpriced_calls ? `At least ${money(row.estimated_cost_usd)}` : money(row.estimated_cost_usd)}</td></tr>)}</tbody></table></div>}
    </>}
  </section>;
}

function Metric({ label, value }) { return <div className="sp-tile"><p className="sp-tile-label">{label}</p><p className="sp-tile-value">{value}</p></div>; }
