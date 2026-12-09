import { Link, useLocation } from "react-router-dom";

/**
 * next/link for the site. "/#section" on the home page scrolls there (as Next did); from another page it opens the
 * home page and SiteLayout scrolls to the section once it has rendered.
 */
export function SiteLink({ href, onClick, children, ...props }) {
  const { pathname } = useLocation();
  const hash = href.startsWith("/#") ? href.slice(1) : "";
  if (hash && pathname === "/") {
    return <a href={hash} onClick={(e) => {
      onClick?.(e);
      const target = document.getElementById(hash.slice(1));
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: "smooth" });
      window.history.replaceState(window.history.state, "", hash);
    }} {...props}>{children}</a>;
  }
  return <Link to={href} onClick={onClick} {...props}>{children}</Link>;
}
