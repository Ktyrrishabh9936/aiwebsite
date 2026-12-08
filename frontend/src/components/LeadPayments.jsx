import { useState } from "react";
import { toast } from "sonner";
import api, { API, formatError } from "../lib/api";
import Modal from "./Modal";
import { formatMoney } from "../lib/currency";
import { appDate } from "../lib/timezone";
import AuthenticatedDocumentLink from "./AuthenticatedDocumentLink";

const METHODS = ["Bank Transfer", "UPI", "Cash", "Cheque", "Card", "Other"];
const amountOf = (value) => { const number = Number(String(value || "0").replace(/,/g, "")); return Number.isFinite(number) ? number : 0; };
const leadOf = (data) => (data?.lead?.id ? data.lead : data);
const STAGE_LABEL = { paid: "Paid", partially_paid: "Part paid", pending: "Pending" };

/** What is owed and collected, for either way a customer can pay. */
export function paymentTotals(lead) {
  const single = lead.conversion_type === "single_payment";
  const source = single ? lead.payment_summary || {} : lead.payment_plan || {};
  const stages = single ? [] : source.stages || [];
  const total = amountOf(source.total_amount), paid = amountOf(source.total_paid), due = amountOf(source.due_amount);
  const receipts = lead.receipts || [];
  const canInvoice = receipts.length > 0 && due === 0 && (single || (stages.length > 0 && stages.every((stage) => stage.status === "paid")));
  return { single, total, paid, due, stages, receipts, canInvoice };
}

/**
 * Convert a lead to a customer, record payments, and open receipts and the final invoice.
 * `part` shows one piece for the lead tabs: "convert", "payments", "receipts" or "invoice". Without it everything shows.
 */
export default function LeadPayments({ base, lead, currency = "INR", disabled, onUpdated, part }) {
  const [mode, setMode] = useState("single_payment");
  const [busy, setBusy] = useState("");
  const [panel, setPanel] = useState(""); // "pay" | "plan"
  const [pay, setPay] = useState({ total: "", amount: "", date: appDate(), method: METHODS[0], reference: "", description: "" });
  const [draft, setDraft] = useState(null); // payment plan being edited
  const url = `${base}/leads/${lead.id}`;
  const money = (value) => formatMoney(value, currency);
  const customer = lead.customer_status === "customer" || Boolean(lead.conversion_type);
  const { single, total, paid, due, stages, receipts, canInvoice } = paymentTotals(lead);

  const run = async (key, request, message) => {
    setBusy(key);
    try { const { data } = await request(); if (message) toast.success(message); return data; }
    catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); return null; }
    finally { setBusy(""); }
  };

  if (!customer && part === "payments") return <p className="ld-muted">Convert this lead to a customer in Details to manage payments.</p>;
  if (!customer && (part === "receipts" || part === "invoice")) return <p className="ld-muted">Convert this lead first to use payments and documents.</p>;
  if (customer && part === "convert") return null;
  if (!customer) {
    const convert = async () => {
      if (!window.confirm("Convert this lead to a customer? The stage becomes Won and the linked product, service or property is marked sold.")) return;
      const data = await run("convert", () => api.post(`${url}/convert`, { conversion_type: mode, payment_plan: {} }), mode === "single_payment" ? "Customer created. Record the payment next." : "Customer created. Set the total to start the payment plan.");
      if (data) onUpdated(leadOf(data));
    };
    return <>
      <p className="ld-muted">Convert this lead to a customer to collect payments, generate receipts and the final invoice.</p>
      <div className="lx-choice" role="radiogroup" aria-label="How the customer pays">
        {[["single_payment", "Single payment", "One amount, one or more receipts"], ["payment_plan", "Payment plan", "In stages"]].map(([key, label, hint]) => <label key={key} data-on={mode === key || undefined}>
          <input type="radio" name="lx-pay-mode" value={key} checked={mode === key} onChange={() => setMode(key)} disabled={disabled} /><span><b>{label}</b><span>{hint}</span></span></label>)}
      </div>
      <div className="ld-box-actions"><button type="button" className="ld-btn" data-kind="primary" disabled={disabled || busy === "convert"} onClick={convert}>{busy === "convert" ? "Converting…" : "Convert lead"}</button></div>
    </>;
  }

  const current = stages.find((stage) => stage.status !== "paid");
  const currentLeft = current ? (amountOf(current.amount) > 0 ? Math.max(0, amountOf(current.amount) - amountOf(current.paid_amount)) : due) : 0;
  const needsTotal = total <= 0;
  const limit = single ? (needsTotal ? amountOf(pay.total) : due) : currentLeft;
  const amount = amountOf(pay.amount);
  const payReady = amount > 0 && amount <= limit && (!single || !needsTotal || amountOf(pay.total) > 0);
  const openPay = () => { setPay({ total: "", amount: limit > 0 ? String(limit) : "", date: appDate(), method: METHODS[0], reference: "", description: "" }); setPanel("pay"); };
  const record = async (event) => {
    event.preventDefault();
    if (!payReady) return;
    const body = { amount: String(amount), payment_date: pay.date, payment_method: pay.method, transaction_id: pay.reference.trim(), description: pay.description.trim(), status: "Paid",
      ...(single ? { payment_stage: "Single Payment", total_amount: needsTotal ? String(amountOf(pay.total)) : String(total) } : { stage_id: current.id, payment_stage: current.name }) };
    const data = await run("pay", () => api.post(`${url}/receipts`, body), "Payment recorded. Receipt generated.");
    if (data) { onUpdated(leadOf(data)); setPanel(""); }
  };
  const openPlan = () => { setDraft({ total_amount: lead.payment_plan?.total_amount || "", stages: stages.map((stage) => ({ ...stage })) }); setPanel("plan"); };
  const hasReceipt = (stage) => receipts.some((receipt) => receipt.stage_id === stage.id);
  const setStage = (index, patch) => setDraft({ ...draft, stages: draft.stages.map((stage, i) => (i === index ? { ...stage, ...patch } : stage)) });
  const savePlan = async (event) => {
    event.preventDefault();
    const body = { ...(lead.payment_plan || {}), status: "active", total_amount: String(draft.total_amount).trim(), stages: draft.stages.map((stage, index) => ({ ...stage, name: String(stage.name || "").trim() || `Payment ${index + 1}` })) };
    const data = await run("plan", () => api.patch(`${url}/payment-plan`, body), "Payment plan saved");
    if (data) { onUpdated(leadOf(data)); setPanel(""); }
  };
  const invoice = async () => {
    if (await run("invoice", () => api.post(`${url}/final-invoice`, {}), "Final invoice generated")) { const fresh = await run("", () => api.get(url)); if (fresh) onUpdated(leadOf(fresh)); }
  };
  const doc = (path, label, kind) => <AuthenticatedDocumentLink className="sm-link" href={`${API}${url}/${path}${kind === "pdf" ? "/pdf" : "/html"}`} target={kind === "pdf" ? undefined : "_blank"} rel="noreferrer">{label}</AuthenticatedDocumentLink>;

  const invoiceButton = <button type="button" className="ld-btn" data-kind={canInvoice && !lead.final_invoice?.id ? "primary" : undefined} disabled={disabled || !canInvoice || busy === "invoice"} title={canInvoice ? undefined : "Available when everything is paid"} onClick={invoice}>{lead.final_invoice?.id ? "Regenerate invoice" : "Generate final invoice"}</button>;
  const receiptRow = (receipt, links) => <li key={receipt.id}><span><b>{receipt.receipt_number}</b><span>{[part ? receipt.transaction_id || "No transaction ID" : receipt.transaction_id, receipt.payment_stage, receipt.payment_date, receipt.payment_method].filter(Boolean).join(" · ")}</span></span>
    <span>{money(receipt.amount)}</span><span className="lx-doc-links">{links}</span></li>;
  const invoiceRow = lead.final_invoice?.id && <ul className={part ? "lt-docs" : undefined}><li><span><b>{lead.final_invoice.invoice_number}</b><span>{lead.final_invoice.generated_at}</span></span><span>{money(lead.final_invoice.total_paid)}</span>
    <span className="lx-doc-links">{doc("final-invoice", "Open")}{doc("final-invoice", "PDF", "pdf")}</span></li></ul>;

  if (part === "receipts") return <><h3>Receipt history</h3>
    {receipts.length === 0 ? <p className="ld-muted">No payment transactions yet.</p> : <ul className="lt-docs">{receipts.map((receipt) => receiptRow(receipt, <>{doc(`receipts/${receipt.id}`, "Open")}{doc(`receipts/${receipt.id}`, "PDF", "pdf")}</>))}</ul>}</>;
  if (part === "invoice") {
    const listed = lead.final_invoice?.receipts?.length ? lead.final_invoice.receipts : receipts;
    return <><h3>Final invoice</h3>
      <p className="ld-muted">{canInvoice ? "All payment stages are paid. Final invoice can be generated." : "Generate receipts and mark every payment stage paid to enable final invoice."}</p>
      <div className="lt-row">{invoiceButton}</div>
      {invoiceRow}
      {listed.length > 0 && <><h4>Receipts on the invoice</h4><ul className="lt-docs">{listed.map((receipt) => receiptRow(receipt, doc(`receipts/${receipt.id}`, "Download receipt", "pdf")))}</ul></>}</>;
  }

  return <>
    <p className="ld-muted">Customer · {single ? "Single payment" : "Payment plan"}</p>
    <dl className="lx-details"><div><dt>Total</dt><dd>{needsTotal ? "Not set" : money(total)}</dd></div><div><dt>Collected</dt><dd>{money(paid)}</dd></div><div><dt>Outstanding</dt><dd data-due={due > 0 || undefined}>{money(due)}</dd></div></dl>
    {!single && stages.length > 0 && <ol className="lx-stages" aria-label="Payment stages">{stages.map((stage) => <li key={stage.id}><span>{stage.name}{stage.due_timing ? ` · ${stage.due_timing}` : ""}</span>
      <span>{amountOf(stage.amount) > 0 ? money(stage.amount) : amountOf(stage.paid_amount) > 0 ? money(stage.paid_amount) : "Amount open"}</span><span className="ld-pill" data-tone={stage.status === "paid" ? "won" : stage.status === "partially_paid" ? "proposal" : undefined}>{STAGE_LABEL[stage.status] || "Pending"}</span>
      {part && receipts.filter((receipt) => receipt.stage_id === stage.id).map((receipt) => <span key={receipt.id} className="lx-doc-links"><span>{receipt.receipt_number}</span>{doc(`receipts/${receipt.id}`, "Open receipt")}{doc(`receipts/${receipt.id}`, "Download receipt", "pdf")}</span>)}</li>)}</ol>}
    {!disabled && <div className="ld-box-actions">
      {!single && needsTotal ? <button type="button" className="ld-btn" data-kind="primary" onClick={openPlan}>Set the total</button>
        : (due > 0 || (single && needsTotal)) && <button type="button" className="ld-btn" data-kind="primary" aria-haspopup="dialog" onClick={openPay}>Record a payment</button>}
      {!single && !needsTotal && <button type="button" className="ld-btn" aria-haspopup="dialog" onClick={openPlan}>Edit plan</button>}
      {!part && invoiceButton}</div>}

    {panel === "pay" && <Modal as="form" title="Record a payment" subtitle={`${lead.full_name || lead.name || "Customer"} · a receipt is generated when you save`} onClose={() => setPanel("")} locked={busy === "pay"} onSubmit={record} bodyClassName="lx-pay">
      {!single && current && <p className="ld-muted">For <b>{current.name}</b> · up to {money(currentLeft)}</p>}
      {single && needsTotal && <label className="sm-field">Total deal value ({currency})<input className="sm-input" inputMode="decimal" value={pay.total} onChange={(event) => setPay({ ...pay, total: event.target.value })} required /></label>}
      <label className="sm-field">Amount received ({currency})<input className="sm-input" inputMode="decimal" value={pay.amount} onChange={(event) => setPay({ ...pay, amount: event.target.value })} required /></label>
      <div className="lx-pair"><label className="sm-field">Date<input className="sm-input" type="date" value={pay.date} onChange={(event) => setPay({ ...pay, date: event.target.value })} required /></label>
        <label className="sm-field">Method<select className="sm-input" value={pay.method} onChange={(event) => setPay({ ...pay, method: event.target.value })}>{METHODS.map((method) => <option key={method}>{method}</option>)}</select></label></div>
      <label className="sm-field">Transaction ID (optional)<input className="sm-input" value={pay.reference} onChange={(event) => setPay({ ...pay, reference: event.target.value })} maxLength={120} /></label>
      <label className="sm-field">Note on the receipt (optional)<input className="sm-input" value={pay.description} onChange={(event) => setPay({ ...pay, description: event.target.value })} maxLength={300} /></label>
      {amount > limit && limit > 0 && <p role="alert" className="sm-alert">The amount cannot be more than {money(limit)}.</p>}
      <div className="ld-box-actions"><button type="submit" className="ld-btn" data-kind="primary" disabled={!payReady || busy === "pay"}>{busy === "pay" ? "Saving…" : "Save and generate receipt"}</button><button type="button" className="ld-btn" onClick={() => setPanel("")}>Cancel</button></div>
    </Modal>}

    {panel === "plan" && draft && <Modal as="form" size="lg" title={needsTotal ? "Set the total" : "Edit payment plan"} onClose={() => setPanel("")} locked={busy === "plan"} onSubmit={savePlan} bodyClassName="lx-pay">
      <label className="sm-field">Total deal value ({currency})<input className="sm-input" inputMode="decimal" value={draft.total_amount} onChange={(event) => setDraft({ ...draft, total_amount: event.target.value })} required /></label>
      {draft.stages.map((stage, index) => { const locked = hasReceipt(stage); return <div key={stage.id} className="lx-stage-edit">
        <label className="sm-field">Stage {index + 1}<input className="sm-input" value={stage.name} disabled={locked} onChange={(event) => setStage(index, { name: event.target.value })} /></label>
        <label className="sm-field">Amount<input className="sm-input" inputMode="decimal" value={stage.amount} disabled={locked} placeholder="Open" onChange={(event) => setStage(index, { amount: event.target.value })} /></label>
        <button type="button" className="ld-btn" disabled={locked || stage.source !== "manual"} title={locked ? "This stage has a receipt" : stage.source !== "manual" ? "The first stage stays" : undefined} aria-label={`Remove ${stage.name || `stage ${index + 1}`}`} onClick={() => setDraft({ ...draft, stages: draft.stages.filter((_, i) => i !== index) })}>Remove</button></div>; })}
      <button type="button" className="sm-link" onClick={() => setDraft({ ...draft, stages: [...draft.stages, { id: `new-${Date.now()}`, name: `Payment ${draft.stages.length + 1}`, amount: "", status: "pending", source: "manual" }] })}>+ Add a stage</button>
      <p className="ld-muted">Stages are paid in order. Leave an amount open to decide it when the payment arrives.</p>
      <div className="ld-box-actions"><button type="submit" className="ld-btn" data-kind="primary" disabled={busy === "plan" || amountOf(draft.total_amount) <= 0}>{busy === "plan" ? "Saving…" : "Save plan"}</button><button type="button" className="ld-btn" onClick={() => setPanel("")}>Cancel</button></div>
    </Modal>}

    {!part && <div className="lx-docs"><h3>Receipts</h3>
      {receipts.length === 0 ? <p className="ld-muted">Receipts appear here after the first payment.</p> : <ul>{receipts.map((receipt) => receiptRow(receipt, <>{doc(`receipts/${receipt.id}`, "Open")}{doc(`receipts/${receipt.id}`, "PDF", "pdf")}</>))}</ul>}
      {invoiceRow && <><h3>Final invoice</h3>{invoiceRow}</>}
      {!canInvoice && !lead.final_invoice?.id && receipts.length > 0 && <p className="ld-muted">The final invoice is available once the outstanding amount is zero.</p>}</div>}
  </>;
}
