import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";
import "./ApplicationAppearance.css";

export default function ApplicationAppearance({ children }) {
  const { pathname } = useLocation();
  // Screens already rebuilt in the SalesMars design bring their own (dark) look.
  const enabled = (pathname === "/app" || pathname.startsWith("/app/")) && pathname !== "/app/plans" && !pathname.startsWith("/app/admin/");
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!enabled) { root.removeAttribute("data-app-ui"); return undefined; }
    // The app is dark only: dark: variants must apply whatever theme the public site is using.
    const wasDark = root.classList.contains("dark");
    root.setAttribute("data-app-ui", "true");
    root.classList.add("dark");
    return () => { root.removeAttribute("data-app-ui"); if (!wasDark) root.classList.remove("dark"); };
  }, [enabled]);
  return <div className={enabled ? "application-ui" : undefined} style={{ display: "contents" }}>{children}</div>;
}
