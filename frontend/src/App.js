import "./App.css";
const Customers = lazy(() => import("./pages/sections/Customers"));
import ApplicationAppearance from "./components/ApplicationAppearance";
import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from "react-router-dom";
import { Toaster } from "./components/ui/sonner";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import TimezoneBoundary from "./components/TimezoneBoundary";

// The public SalesMars site (src/site): home, calculator, legal pages and the live demo.
const SiteLayout = lazy(() => import("./site/SiteLayout"));
const SiteHomeOld = lazy(() => import("./site/pages/Home"));
const SiteHomePreview = lazy(() => import("./site/refined/RefinedHome"));
const SiteAudience = lazy(() => import("./site/v3/AudiencePage"));
const SitePricing = lazy(() => import("./site/v3/AudiencePage").then((m) => ({ default: m.PricingPage })));
const SiteAbout = lazy(() => import("./site/v3/AudiencePage").then((m) => ({ default: m.AboutPage })));
const SiteGuides = lazy(() => import("./site/v3/GuidePage").then((m) => ({ default: m.GuidesIndex })));
const SiteGuide = lazy(() => import("./site/v3/GuidePage"));
const SiteNotFound = lazy(() => import("./site/pages/NotFound"));
const SiteHomeV3 = lazy(() => import("./site/v3/V3Home"));
const SiteCalculator = lazy(() => import("./site/pages/CalculatorPage"));
const SiteDemo = lazy(() => import("./site/pages/Demo"));
const Terms = lazy(() => import("./site/pages/Terms"));
const Privacy = lazy(() => import("./site/pages/Privacy"));
const DataPolicy = lazy(() => import("./site/pages/DataPolicy"));
const CheckDemo = lazy(() => import("./pages/CheckDemo"));
const Login = lazy(() => import("./pages/Login"));
const JoinWorkspace = lazy(() => import("./pages/JoinWorkspace"));
const Register = lazy(() => import("./pages/Register"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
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
const Crew = lazy(() => import("./pages/sections/Crew"));
const AgentPage = lazy(() => import("./pages/sections/AgentPage"));
const Autonomy = lazy(() => import("./pages/sections/Autonomy"));
const VoiceAgent = lazy(() => import("./pages/sections/VoiceAgent"));
const Automations = lazy(() => import("./pages/sections/Automations"));
const AutomationEdit = lazy(() => import("./pages/sections/AutomationEdit"));
const AutomationChat = lazy(() => import("./pages/sections/AutomationChat"));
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
const SettingsBilling = lazy(() => import("./pages/sections/SettingsBilling"));
const Workspaces = lazy(() => import("./pages/sections/Workspaces"));
const FollowUps = lazy(() => import("./pages/sections/FollowUps"));
const Brain = lazy(() => import("./pages/sections/Brain"));
const Tasks = lazy(() => import("./pages/sections/Tasks"));
const Blogs = lazy(() => import("./pages/sections/Blogs"));
const BlogEditor = lazy(() => import("./pages/sections/BlogEditor"));
const Embed = lazy(() => import("./pages/sections/Embed"));
const PublicBlog = lazy(() => import("./pages/PublicBlog"));
const Projects = lazy(() => import("./pages/sections/Projects"));
const Properties = lazy(() => import("./pages/sections/Properties"));
const ProductsServices = lazy(() => import("./pages/sections/ProductsServices"));
const DailyPlan = lazy(() => import("./pages/sections/DailyPlan"));
const PlanApproval = lazy(() => import("./pages/PlanApproval"));
const OwnerApproval = lazy(() => import("./pages/OwnerApproval"));
const BookMeeting = lazy(() => import("./pages/BookMeeting"));
const WebsiteChat = lazy(() => import("./pages/WebsiteChat"));

// Old CRM links open the new page that replaced each tab.
function CrmRoute() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (params.get("lead") && !params.get("tab")) return <Navigate to={`../leads/${params.get("lead")}`} replace />;
  if (params.get("tab") === "reminders") return <Navigate to="../follow-ups" replace />;
  if (params.get("tab") === "sales-team") return <Navigate to="../settings" replace />;
  if (params.get("tab") === "settings") return <Navigate to="../settings/crm/stages" replace />;
  if (params.get("tab") === "performance") return <Navigate to="../reports" replace />;
  return <Navigate to="../leads" replace />;
}

/** The site's old /signup address: the app's sign-up page, with the plan, partner code and UTMs kept. */
function SignupRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/register${search}`} replace />;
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
              <Route element={<SiteLayout />}>
                <Route path="/" element={<SiteHomeV3 live />} />
                <Route path="/preview/landing" element={<SiteHomePreview />} />
                <Route path="/preview/v2" element={<SiteHomePreview />} />
                <Route path="/preview/old" element={<SiteHomeOld preview />} />
                <Route path="/preview/v3" element={<SiteHomeV3 />} />
                <Route path="/calculator" element={<SiteCalculator />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/data-policy" element={<DataPolicy />} />
                <Route path="/demo/:id" element={<SiteDemo />} />
                {["agencies", "real-estate", "consultants", "startups", "india"].map((slug) => <Route key={slug} path={`/${slug}`} element={<SiteAudience slug={slug} />} />)}
                <Route path="/pricing" element={<SitePricing />} />
                <Route path="/about" element={<SiteAbout />} />
                <Route path="/guides" element={<SiteGuides />} />
                <Route path="/guides/:slug" element={<SiteGuide />} />
                <Route path="*" element={<SiteNotFound />} />
              </Route>
              <Route path="/signup" element={<SignupRedirect />} />
              <Route path="/check-demo" element={<CheckDemo />} />
              <Route path="/login" element={<Login />} />
              <Route path="/join/:token" element={<JoinWorkspace />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/blog/:slug" element={<PublicBlog />} />
              <Route path="/plan" element={<PlanApproval />} />
              <Route path="/approve" element={<OwnerApproval />} />
              <Route path="/book/:key" element={<BookMeeting />} />
              <Route path="/chat/:key" element={<WebsiteChat />} />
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
                  <Route path="overview" element={<Navigate to=".." replace />} />
                  <Route path="leads" element={<Leads />} />
                  <Route path="leads/:leadId" element={<LeadDetail />} />
                  <Route path="follow-ups" element={<FollowUps />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="settings/usage" element={<SettingsUsage />} />
                  <Route path="settings/billing" element={<SettingsBilling />} />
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
                  <Route path="qualification" element={<Navigate to="../settings/crm/qualification" replace />} />
                  <Route path="agents/qualification" element={<Navigate to="../settings/crm/qualification" replace />} />
                  <Route path="tasks" element={<Tasks />} />
                  <Route path="blogs" element={<Blogs />} />
                  <Route path="blogs/:blogId" element={<BlogEditor />} />
                  <Route path="embed" element={<Embed />} />
                  <Route path="settings/sources/add" element={<Navigate to="../settings" replace />} />
                  <Route path="settings/sources/meta-sheet" element={<Navigate to="../settings?source=sheet" replace />} />
                  <Route path="settings/sources/forms" element={<Navigate to="../settings?source=forms" replace />} />
                  <Route path="settings/sources/booking" element={<Navigate to="../settings?source=booking" replace />} />
                  <Route path="settings/sources/chat" element={<Navigate to="../settings?source=chat" replace />} />
                  <Route path="workflows" element={<Navigate to="../settings" replace />} />
                  <Route path="workflows/ads-to-crm" element={<Navigate to="../settings?source=sheet" replace />} />
                  <Route path="workflows/landing-forms" element={<Navigate to="../settings?source=forms" replace />} />
                  <Route path="setup" element={<Navigate to=".." replace />} />
                  <Route path="settings" element={<SettingsSources />} />
                  <Route path="settings/voice" element={<SettingsVoice />} />
                  <Route path="settings/crm" element={<SettingsCrm />} />
                  <Route path="settings/crm/:section" element={<SettingsCrm />} />
                  <Route path="settings/app" element={<SettingsApp />} />
                  <Route path="settings/developer" element={<Navigate to="../settings/usage" replace />} />
                  <Route path="agents" element={<Crew />} />
                  <Route path="agents/team/:agentId" element={<AgentPage />} />
                  <Route path="agents/autonomy" element={<Autonomy />} />
                  <Route path="agents/voice" element={<VoiceAgent />} />
                  <Route path="agents/automations" element={<Automations />} />
                  <Route path="agents/automations/setup" element={<AutomationChat />} />
                  <Route path="agents/automations/:automationId" element={<AutomationEdit />} />
                  <Route path="agents/characters" element={<Navigate to="../agents" replace />} />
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


