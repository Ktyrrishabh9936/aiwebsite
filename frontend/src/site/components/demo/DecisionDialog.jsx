import { useEffect, useRef, useState } from "react";
/** The "your turn" popup: approve or disapprove, plus an optional note the AI acts on. */
export function DecisionDialog({ step, onDecide, onClose }) {
    const ref = useRef(null);
    const [note, setNote] = useState("");
    useEffect(() => { ref.current?.showModal(); }, []);
    const ask = step.ask;
    return (<dialog ref={ref} aria-labelledby="decide-title" aria-describedby="decide-body" onClose={onClose} className="m-auto w-[min(480px,calc(100vw-32px))] rounded-[18px] border border-site-warn bg-site-elevated p-0 text-site-ivory shadow-[0_40px_120px_rgba(0,0,0,0.7)] backdrop:bg-site-space/75 backdrop:backdrop-blur">
      <div className="flex flex-col gap-4 p-6">
        <p className="inline-flex w-fit items-center gap-2 rounded-full border border-site-warn px-2.5 py-1 text-[11px] font-bold tracking-[0.1em] text-site-warn">
          <span className="pulse h-1.5 w-1.5 rounded-full bg-site-warn"/>YOUR TURN
        </p>
        <div>
          <h2 id="decide-title" className="text-2xl font-bold leading-8">{ask.q}</h2>
          <p id="decide-body" className="mt-1 text-[15px] leading-[22px] text-site-sub">{ask.body}</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" autoFocus onClick={() => onDecide(true, note.trim())} className="inline-flex h-12 items-center justify-center gap-2 rounded-[10px] bg-site-ok text-[15px] font-semibold text-site-space hover:brightness-110">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>Approve
          </button>
          <button type="button" onClick={() => onDecide(false, note.trim())} className="btn-sec h-12 text-[15px]">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>Disapprove
          </button>
        </div>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium text-site-sub">
          <span>Want to change anything? Write it here and the AI will act on it. <span className="font-normal">(optional)</span></span>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={ask.placeholder} className="resize-none rounded-[10px] border border-site-muted bg-site-space px-3.5 py-3 text-[15px] leading-[22px] text-site-ivory placeholder:text-site-sub/70"/>
        </label>
      </div>
    </dialog>);
}
