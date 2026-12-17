import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { chartRows } from "./HomeParts";

// The charting library is large, so the two charts are their own file, fetched after the rest of Home shows
// (HomeChartsWaiting holds their place meanwhile).

function Chart({ title, mode, analytics, money, empty }) {
  const [show, setShow] = useState("leads");
  const rows = chartRows(mode === "day" ? analytics.day_buckets : analytics.month_buckets, mode);
  return <section className="hm-card hm-chart-card" aria-label={title}>
    <div className="hm-card-head"><h2>{title}</h2>
      <div role="group" aria-label={`${title} measure`} className="hm-switch">{[["leads", "Leads"], ["collected", "Collected"]].map(([key, label]) =>
        <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)}>{label}</button>)}</div></div>
    {rows.length === 0 ? <p className="hm-empty hm-chart-empty">{empty}</p>
      : <div className="hm-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#3A2A23" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#B9A99C" }} tickLine={false} axisLine={false} />
            <YAxis width={show === "collected" ? 64 : 40} allowDecimals={show === "collected"} tickFormatter={show === "collected" ? (value) => money(value) : undefined} tick={{ fontSize: 11, fill: "#B9A99C" }} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} contentStyle={{ background: "#1D1411", border: "1px solid #3A2A23", borderRadius: 10, color: "#F5F0E8" }} labelStyle={{ color: "#F5F0E8" }}
              formatter={(value) => [show === "collected" ? money(value) : value, show === "collected" ? "Collected" : "Leads"]} />
            <Bar dataKey={show} fill="#FF5A1F" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>}
  </section>;
}

/** Daily and monthly activity, each with a Leads / Collected switch. */
export default function HomeCharts({ analytics, money }) {
  return <div className="hm-two">
    <Chart title="Daily activity" mode="day" analytics={analytics} money={money} empty="Add a lead or record a payment to see daily activity." />
    <Chart title="Monthly activity" mode="month" analytics={analytics} money={money} empty="Your monthly trends will appear as you add leads and payments." />
  </div>;
}
