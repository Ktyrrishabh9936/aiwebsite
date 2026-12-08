import { formatDateTime } from "../lib/timezone";
import "./LeadTabs.css";

const LABELS = [["utm_source", "Source"], ["utm_medium", "Medium"], ["utm_campaign", "Campaign"], ["utm_term", "Term"], ["utm_content", "Content"], ["gclid", "Google click ID"], ["fbclid", "Facebook click ID"]];

function Touch({ title, data }) {
  const rows = LABELS.filter(([key]) => data?.[key]);
  if (!rows.length && !data?.landing_page) return null;
  return (
    <div className="lt-touch">
      <p>{title}</p>
      <dl className="lt-dl">
        {rows.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{data[key]}</dd></div>)}
        {data.landing_page && <div className="lt-wide"><dt>Landing page</dt><dd>{data.landing_page}</dd></div>}
      </dl>
    </div>
  );
}

/** Landing page form source and UTM attribution for a CRM lead. */
export default function LeadAttribution({ lead }) {
  const utm = lead.utm;
  if (!utm && !lead.form_id) return null;
  const pageUrl = lead.landing_page_url || utm?.page_url;
  return (
    <details className="lt-fold" open>
      <summary>Source attribution{lead.form_name ? ` · ${lead.form_name}` : ""}</summary>
      <div className="lt-stack">
        <div className="lt-row">
          <span className="lt-chip" data-tone="hot">{utm?.utm_source ? `${utm.utm_source}${utm.utm_medium ? ` / ${utm.utm_medium}` : ""}` : "Direct / organic"}</span>
          {utm?.utm_campaign && <span className="lt-chip">Campaign: <b>{utm.utm_campaign}</b></span>}
          {lead.phone_country_code && <span className="lt-chip">Country code {lead.phone_country_code}</span>}
        </div>
        {pageUrl && <p className="lt-sub">Page: <a className="sm-link" href={pageUrl} target="_blank" rel="noreferrer noopener">{pageUrl}</a></p>}
        {utm?.referrer && <p className="lt-sub">Referrer: {utm.referrer}</p>}
        <div className="lt-grid">
          <Touch title="This visit" data={utm} />
          <Touch title="First visit" data={utm?.first_touch} />
          {lead.utm_last_touch && <Touch title={`Latest re-submission${lead.utm_last_touch.captured_at ? ` · ${formatDateTime(lead.utm_last_touch.captured_at)}` : ""}`} data={lead.utm_last_touch} />}
        </div>
      </div>
    </details>
  );
}
