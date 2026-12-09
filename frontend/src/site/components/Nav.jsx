import { useState } from "react";
import { useLocation } from "react-router-dom";
import { SiteLink as Link } from "./SiteLink";
import { SignupLink } from "./Links";
import { Logo } from "./Robots";
// "/#…" so the links also work from other pages (calculator, legal pages).
const LINKS = [
    ["/", "Home"], ["/#how-it-works", "How it works"], ["/#live-demo", "Live demo"], ["/#industries", "Industries"],
    ["/#pricing", "Pricing"], ["/#faq", "FAQ"],
];
export function Nav() {
    const [open, setOpen] = useState(false);
    const path = useLocation().pathname;
    // Already on the homepage: "Home" and the logo scroll back to the top.
    const home = () => { setOpen(false); if (path === "/")
        window.scrollTo({ top: 0, behavior: "smooth" }); };
    return (<header className="sticky top-0 z-30 border-b border-site-hover bg-site-space/85 backdrop-blur-md">
      <div className="wrap flex h-[72px] items-center justify-between">
        <Link href="/" onClick={home} aria-label="SalesMars home" className="flex items-center gap-2.5">
          <Logo size={26}/><span className="text-[19px] font-bold">SalesMars</span>
        </Link>
        <nav aria-label="Main" className="hidden gap-8 text-sm font-medium lg:flex">
          {LINKS.map(([h, l]) => <Link key={h} href={h} onClick={h === "/" ? home : undefined} className="text-site-sub hover:text-site-ivory">{l}</Link>)}
        </nav>
        <div className="flex items-center gap-3">
          <a href="/login" className="hidden text-sm font-medium text-site-sub hover:text-site-ivory sm:inline">Sign in</a>
          <SignupLink plan="free" className="btn-pri h-10 px-4 text-sm">Start free</SignupLink>
          <button type="button" className="btn-sec h-10 w-10 lg:hidden" aria-expanded={open} aria-controls="mnav" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M6 6l12 12M18 6L6 18"/> : <path d="M4 7h16M4 12h16M4 17h16"/>}
            </svg>
          </button>
        </div>
      </div>
      {open && (<nav id="mnav" aria-label="Mobile" className="wrap flex flex-col gap-1 pb-4 lg:hidden">
          {LINKS.map(([h, l]) => (<Link key={h} href={h} onClick={h === "/" ? home : () => setOpen(false)} className="rounded-[10px] px-3 py-3 text-site-sub hover:bg-site-hover hover:text-site-ivory">{l}</Link>))}
          <a href="/login" className="rounded-[10px] px-3 py-3 text-site-sub hover:bg-site-hover hover:text-site-ivory">Sign in</a>
        </nav>)}
    </header>);
}
