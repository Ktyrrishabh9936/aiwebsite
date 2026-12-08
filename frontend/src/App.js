import "./App.css";
const Customers = lazy(() => import("./pages/sections/Customers"));
import ApplicationAppearance from "./components/ApplicationAppearance";
import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from "react-router-dom";
import { Toaster } from "./components/ui/sonner";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import TimezoneBoundary from "./components/TimezoneBoundary";

const Landing = lazy(() => import("./pages/Landing"));
const CheckDemo = lazy(() => import("./pages/CheckDemo"));
const Login = lazy(() => import("./pages/Login"));
const JoinWorkspace = lazy(() => import("./pages/JoinWorkspace"));
const Register = lazy(() => import("./pages/Register"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Terms = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Terms })));
const Privacy = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Privacy })));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const Plans = lazy(() => import("./pages/Plans"));
const AdminPricing = lazy(() => import("./pages/AdminPricing"));
const AdminCoupons = lazy(() => import("./pages/AdminCoupons"));
const CodeProjects = lazy(() => import("./pages/CodeProjects"));
const CodeWorkspace = lazy(() => import("./pages/CodeWorkspace"));
const SettingsSources = lazy(() => import("./pages/sections/SettingsSources"));
const SettingsVoice = lazy(() => import("./pages/sections/SettingsVoice"));
const SettingsCrm = lazy(() => import("./pages/sections/SettingsCrm"));
const SettingsApp = lazy(() => import("./pages/sections/SettingsApp"));
const SettingsDeveloper = lazy(() => import("./pages/sections/SettingsDeveloper"));
const Crew = lazy(() => import("./pages/sections/Crew"));
const Autonomy = lazy(() => import("./pages/sections/Autonomy"));
const VoiceAgent = lazy(() => import("./pages/sections/VoiceAgent"));
const Automations = lazy(() => import("./pages/sections/Automations"));
const AutomationEdit = lazy(() => import("./pages/sections/AutomationEdit"));
const AutomationChat = lazy(() => import("./pages/sections/AutomationChat"));
const Characters = lazy(() => import("./pages/sections/Characters"));
const BrainHistory = lazy(() => import("./pages/sections/BrainHistory"));
const Strategy = lazy(() => import("./pages/sections/Strategy"));
const AdminMetrics = lazy(() => import("./pages/AdminMetrics"));
const AdminWorkspaces = lazy(() => import("./pages/AdminWorkspaces"));
const AdminPlanLimits = lazy(() => import("./pages/AdminPlanLimits"));
const AdminSetupQuotes = lazy(() => import("./pages/AdminSetupQuotes"));
const AdminInvoices = lazy(() => import("./pages/AdminInvoices"));
const AdminPartners = lazy(() => import("./pages/AdminPartners"));
const WorkspaceLayout = lazy(() => import("./pages/WorkspaceLayout"));

const Home = lazy(() => import("./pages/sections/Home"));
const Leads = lazy(() => import("./pages/sections/Leads"));
const LeadDetail = lazy(() => import("./pages/sections/LeadDetail"));
const Reports = lazy(() => import("./pages/sections/Reports"));
const SettingsUsage = lazy(() => import("./pages/sections/SettingsUsage"));
const Workspaces = lazy(() => import("./pages/sections/Workspaces"));
const FollowUps = lazy(() => import("./pages/sections/FollowUps"));
const Brain = lazy(() => import("./pages/sections/Brain"));
const Qualification = lazy(() => import("./pages/sections/Qualification"));
const Tasks = lazy(() => import("./pages/sections/Tasks"));
const Blogs = lazy(() => import("./pages/sections/Blogs"));
const BlogEditor = lazy(() => import("./pages/sections/BlogEditor"));
const Embed = lazy(() => import("./pages/sections/Embed"));
const PublicBlog = lazy(() => import("./pages/PublicBlog"));
const LeadSourceAdd = lazy(() => import("./pages/sections/LeadSourceAdd"));
const LeadSourceSheet = lazy(() => import("./pages/sections/LeadSourceSheet"));
const LeadSourceForms = lazy(() => import("./pages/sections/LeadSourceForms"));
const Projects = lazy(() => import("./pages/sections/Projects"));
const Properties = lazy(() => import("./pages/sections/Properties"));
const ProductsServices = lazy(() => import("./pages/sections/ProductsServices"));
const DailyPlan = lazy(() => import("./pages/sections/DailyPlan"));
const PlanApproval = lazy(() => import("./pages/PlanApproval"));
const OwnerApproval = lazy(() => import("./pages/OwnerApproval"));

// Old CRM links open the new page that replaced each tab.
function CrmRoute() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (params.get("lead") && !params.get("tab")) return <Navigate to={`../leads/${params.get("lead")}`} replace />;
  if (params.get("tab") === "reminders") return <Navigate to="../follow-ups" replace />;
  if (params.get("tab") === "sales-team") return <Navigate to="../settings" replace />;
  if (params.get("tab") === "settings") return <Navigate to="../settings/crm" replace />;
  if (params.get("tab") === "performance") return <Navigate to="../reports?view=performance" replace />;
  return <Navigate to="../leads" replace />;
}

// Old lead-source addresses open the Settings page that replaced them, with the same query string.
function Moved({ to }) {
  const { search, hash } = useLocation();
  return <Navigate to={`../${to}${search}${hash}`} replace />;
}

function Protected() {
  const location = useLocation();
  const { user, ready, connectionError, retryAuth } = useAuth();
  if (!ready) return <div className="min-h-screen grid place-items-center text-muted-foreground">Loading…</div>;
  if (connectionError) return <div className="min-h-screen grid place-items-center p-6"><div role="alert" className="max-w-sm rounded-xl border bg-card p-6 text-center space-y-3"><h1 className="text-lg font-semibold">Cannot reach the server</h1><p className="text-sm text-muted-foreground">Your session is saved. Check the local backend, then try again.</p><button type="button" onClick={retryAuth} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Try again</button></div></div>;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  return <Outlet />;
}

function App() {
  return (
    <TimezoneBoundary><div className="App">
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <ApplicationAppearance>
            <Suspense fallback={<div className="min-h-screen grid place-items-center text-muted-foreground">Loading…</div>}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/check-demo" element={<CheckDemo />} />
              <Route path="/login" element={<Login />} />
              <Route path="/join/:token" element={<JoinWorkspace />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/blog/:slug" element={<PublicBlog />} />
              <Route path="/plan" element={<PlanApproval />} />
              <Route path="/approve" element={<OwnerApproval />} />
              <Route element={<Protected />}>
                <Route path="/welcome" element={<Onboarding />} />
                <Route path="/app" element={<Dashboard />} />
                <Route path="/app/plans" element={<Plans />} />
                <Route path="/app/admin/pricing" element={<AdminPricing />} />
                <Route path="/app/admin/coupons" element={<AdminCoupons />} />
                <Route path="/app/admin/metrics" element={<AdminMetrics />} />
                <Route path="/app/admin/workspaces" element={<AdminWorkspaces />} />
                <Route path="/app/admin/plan-limits" element={<AdminPlanLimits />} />
                <Route path="/app/admin/setup-quotes" element={<AdminSetupQuotes />} />
                <Route path="/app/admin/invoices" element={<AdminInvoices />} />
                <Route path="/app/admin/partners" element={<AdminPartners />} />
                <Route path="/app/code" element={<CodeProjects />} />
                <Route path="/app/code/:pid" element={<CodeWorkspace />} />
                <Route path="/app/w/:wsId" element={<WorkspaceLayout />}>
                  <Route index element={<Home />} />
                  <Route path="overview" element={<Navigate to="../reports" replace />} />
                  <Route path="leads" element={<Leads />} />
                  <Route path="leads/:leadId" element={<LeadDetail />} />
                  <Route path="follow-ups" element={<FollowUps />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="settings/usage" element={<SettingsUsage />} />
                  <Route path="settings/workspace" element={<Workspaces />} />
                  <Route path="sales-strategy" element={<Navigate to="../brain/strategy" replace />} />
                  <Route path="customers" element={<Customers />} />
                  <Route path="projects" element={<Projects />} />
                  <Route path="properties" element={<Properties />} />
                  <Route path="products-services" element={<ProductsServices />} />
                  <Route path="brain" element={<Brain />} />
                  <Route path="manager" element={<Navigate to=".." replace />} />
                  <Route path="daily-plan" element={<DailyPlan />} />
                  <Route path="ai" element={<Navigate to="../agents" replace />} />
                  <Route path="agents/directory" element={<Navigate to="../agents" replace />} />
                  <Route path="qualification" element={<Qualification />} />
                  <Route path="tasks" element={<Tasks />} />
                  <Route path="blogs" element={<Blogs />} />
                  <Route path="blogs/:blogId" element={<BlogEditor />} />
                  <Route path="embed" element={<Embed />} />
                  <Route path="settings/sources/add" element={<LeadSourceAdd />} />
                  <Route path="settings/sources/meta-sheet" element={<LeadSourceSheet />} />
                  <Route path="settings/sources/forms" element={<LeadSourceForms />} />
                  <Route path="workflows" element={<Moved to="settings/sources/add" />} />
                  <Route path="workflows/ads-to-crm" element={<Moved to="settings/sources/meta-sheet" />} />
                  <Route path="workflows/landing-forms" element={<Moved to="settings/sources/forms" />} />
                  <Route path="setup" element={<Navigate to=".." replace />} />
                  <Route path="settings" element={<SettingsSources />} />
                  <Route path="settings/voice" element={<SettingsVoice />} />
                  <Route path="settings/crm" element={<SettingsCrm />} />
                  <Route path="settings/app" element={<SettingsApp />} />
                  <Route path="settings/developer" element={<SettingsDeveloper />} />
                  <Route path="agents" element={<Crew />} />
                  <Route path="agents/autonomy" element={<Autonomy />} />
                  <Route path="agents/voice" element={<VoiceAgent />} />
                  <Route path="agents/automations" element={<Automations />} />
                  <Route path="agents/automations/setup" element={<AutomationChat />} />
                  <Route path="agents/automations/:automationId" element={<AutomationEdit />} />
                  <Route path="agents/characters" element={<Characters />} />
                  <Route path="brain/history" element={<BrainHistory />} />
                  <Route path="brain/strategy" element={<Strategy />} />
                  <Route path="crm" element={<CrmRoute />} />
                </Route>
              </Route>
            </Routes>
            </Suspense>
            </ApplicationAppearance>
          </BrowserRouter>
          <Toaster position="top-right" richColors />
        </AuthProvider>
      </ThemeProvider>
    </div></TimezoneBoundary>
  );
}

export default App;


