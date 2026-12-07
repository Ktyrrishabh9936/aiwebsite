import { useOutletContext } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import SettingsNav from "../../components/SettingsNav";
import InstallAppButton from "../../components/InstallAppButton";
import PushNotificationSettings from "../../components/PushNotificationSettings";
import TimezoneSettings from "../../components/TimezoneSettings";

const ROLES = { admin: "Arevei admin", sales_agent: "Sales agent", channel_partner: "Channel partner" };

export default function SettingsApp() {
  const { ws } = useOutletContext();
  const { user } = useAuth();
  return <div className="sm st">
    <SettingsNav ws={ws} current="app" />
    <div className="st-two">
      <div className="st-col">
        <section className="st-card" aria-labelledby="st-install"><h2 id="st-install">Install on your phone</h2>
          <p className="st-muted" style={{ marginBottom: 12 }}>Open SalesMars from your home screen like any other app.</p>
          <div className="st-choice" style={{ marginTop: 0 }}>
            <div><p>Android · Chrome</p><ol className="st-steps"><li>Open this site in Chrome on your phone and tap Install app below.</li><li>Confirm Install. If nothing appears, open Chrome’s menu and choose Add to Home screen.</li><li>Open the app from your home screen.</li></ol></div>
            <div><p>iPhone · Safari</p><ol className="st-steps"><li>Open this site in Safari on your iPhone.</li><li>Tap Share, then Add to Home Screen, and tap Add.</li><li>Open the app from your home screen.</li></ol></div>
          </div>
          <div className="st-actions" style={{ marginTop: 14 }}><InstallAppButton className="h-9 rounded-[10px] bg-primary text-primary-foreground border-transparent hover:bg-primary/90" />
            <a className="st-btn" href={`${process.env.PUBLIC_URL || ""}/pwa-test.html`}>Open mobile app preview</a></div>
          <p className="st-muted" style={{ marginTop: 12 }}>Your workspace still needs an internet connection. Installing may be unavailable in private browsing or inside another app’s browser.</p></section>
        <section className="st-card"><h2>Account</h2>
          <div className="st-info"><div><span>Name</span><b>{user?.name || "Not set"}</b></div><div><span>Email</span><b>{user?.email || "Not available"}</b></div><div><span>Role</span><b>{ROLES[user?.role] || "Owner"}</b></div></div>
          <p className="st-muted" style={{ marginTop: 12 }}>Switch or add workspaces from the workspace menu at the top of the sidebar.</p></section>
      </div>
      <div className="st-col st-legacy">
        <PushNotificationSettings wsId={ws.id} />
        <TimezoneSettings />
      </div>
    </div>
  </div>;
}
