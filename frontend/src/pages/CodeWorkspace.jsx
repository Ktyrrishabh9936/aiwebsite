import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Code2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api, { API, formatError } from "../lib/api";
import { useTheme } from "../context/ThemeContext";
import { AgentChat, CenterBlock, FilesPanel, TopBar } from "../components/code/CodeParts";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";

// Sandbox set-up: 3.5s at first, then 5s, then 10s; the loops stop when the page is left.
const provisionWait = (i) => (i < 10 ? 3500 : i < 30 ? 5000 : 10000);

export default function CodeWorkspace() {
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const { pid } = useParams();
  const nav = useNavigate();
  const { theme } = useTheme();
  const [project, setProject] = useState(null);
  const [models, setModels] = useState([]);
  const [providers, setProviders] = useState({});
  const [tree, setTree] = useState([]);
  const [activeFile, setActiveFile] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState("code");
  const [showFiles, setShowFiles] = useState(true);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [retryingSetup, setRetryingSetup] = useState(false);
  const [retryRepoUrl, setRetryRepoUrl] = useState("");
  const [retryBranch, setRetryBranch] = useState("");
  const [termLines, setTermLines] = useState(["Welcome to the sandbox terminal. Type a command below."]);
  const [termInput, setTermInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [workspaces, setWorkspaces] = useState([]);
  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);
  const [linkingWorkspace, setLinkingWorkspace] = useState(null);
  const chatRef = useRef(null);
  const abortRef = useRef(null);

  const loadFiles = useCallback(async () => {
    try { const r = await api.get(`/code/projects/${pid}/files`); setTree(r.data.tree); return r.data.tree; }
    catch { return []; }
  }, [pid]);

  const firstFile = (nodes) => {
    for (const n of nodes || []) {
      if (n.type === "file") return n.path;
      const c = firstFile(n.children);
      if (c) return c;
    }
    return null;
  };

  const loadProject = useCallback(async () => {
    const r = await api.get(`/code/projects/${pid}`); setProject(r.data); return r.data;
  }, [pid]);

  const loadWorkspaces = useCallback(async () => {
    try {
      const r = await api.get("/workspaces");
      setWorkspaces(r.data || []);
      return r.data || [];
    } catch {
      setWorkspaces([]);
      return [];
    }
  }, []);

  const openFile = useCallback(async (path) => {
    try {
      const r = await api.get(`/code/projects/${pid}/file`, { params: { path } });
      setActiveFile({ path, content: r.data.content }); setDirty(false); setTab("code");
    } catch { toast.error("Could not open file"); }
  }, [pid]);

  useEffect(() => {
    (async () => {
      const p = await loadProject();
      api.get("/code/models").then((r) => { setModels(r.data.models); setProviders(r.data.providers || {}); });
      api.get(`/code/projects/${pid}/messages`).then((r) => setMessages(r.data)).catch(() => {});
      loadWorkspaces();
      let status = p.sandbox_status;
      for (let i = 0; status === "provisioning" && alive.current && i < 120; i++) {
        await new Promise((res) => setTimeout(res, provisionWait(i)));
        if (!alive.current) return;
        const np = await loadProject(); status = np.sandbox_status;
      }
      if (status === "ready") { const t = await loadFiles(); const f = firstFile(t) || "src/App.jsx"; openFile(f); }
    })();
    // eslint-disable-next-line
  }, [pid]);

  useEffect(() => { chatRef.current?.scrollTo(0, chatRef.current.scrollHeight); }, [messages]);

  useEffect(() => {
    if (project?.sandbox_status === "error" && project.template === "github") {
      setRetryRepoUrl(project.repo_url || "");
      setRetryBranch(project.branch || "");
    }
  }, [project?.sandbox_status, project?.id, project?.repo_url, project?.branch, project?.template]);

  const saveFile = async () => {
    if (!activeFile) return;
    try { await api.put(`/code/projects/${pid}/file`, { path: activeFile.path, content: activeFile.content }); setDirty(false); toast.success("Saved"); }
    catch { toast.error("Save failed"); }
  };

  const runDev = async () => {
    setPreviewLoading(true); setTab("preview");
    try {
      await api.post(`/code/projects/${pid}/run`);
      toast.info("Starting dev server…");
      for (let i = 0; i < 25 && alive.current; i++) {
        await new Promise((r) => setTimeout(r, 4000));
        const s = await api.get(`/code/projects/${pid}/preview`);
        setPreviewUrl(s.data.url);
        if (s.data.ready) { setPreviewLoading(false); toast.success("Preview ready"); return; }
      }
      setPreviewLoading(false);
    } catch { setPreviewLoading(false); toast.error("Preview failed"); }
  };

  const runTerminal = async (e) => {
    e?.preventDefault();
    const cmd = termInput.trim(); if (!cmd) return;
    setTermLines((l) => [...l, `$ ${cmd}`]); setTermInput("");
    try {
      const r = await api.post(`/code/projects/${pid}/terminal`, { command: cmd });
      setTermLines((l) => [...l, r.data.output || "", `[exit ${r.data.exit_code}]`]);
    } catch { setTermLines((l) => [...l, "command failed"]); }
  };

  const send = async (preset) => {
    const msg = (preset || input).trim(); if (!msg || streaming) return;
    const selectedModel = currentModel || models.find((m) => m.id === project?.model_id);
    if (selectedModel?.configured === false) {
      toast.error(`${selectedModel.label} is not configured on the backend.`);
      return;
    }
    if (attachments.length && !currentModel?.vision) {
      toast.error("Select a vision-capable model before sending image references.");
      return;
    }
    setInput("");
    const sentAttachments = attachments;
    setAttachments([]);
    setMessages((m) => [...m, { role: "user", content: msg, attachments: sentAttachments.map(({ data_base64, ...rest }) => rest) }, { role: "assistant", content: "", steps: [], changed_files: [], working: true }]);
    setStreaming(true);
    const ctrl = new AbortController(); abortRef.current = ctrl;
    const updateLast = (fn) => setMessages((m) => { const c = [...m]; c[c.length - 1] = fn(c[c.length - 1]); return c; });
    try {
      const res = await fetch(`${API}/code/projects/${pid}/chat`, {
        method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("arevei_token")}` },
        body: JSON.stringify({ message: msg, model_id: project?.model_id, attachments: sentAttachments.map(({ data_url, ...rest }) => rest) }),
      });
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
      while (true) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n"); buf = parts.pop();
        for (const part of parts) {
          const line = part.split("\n").find((l) => l.startsWith("data: ")); if (!line) continue;
          let ev; try { ev = JSON.parse(line.slice(6)); } catch { continue; }
          if (ev.type === "assistant_delta" || ev.type === "text_delta") updateLast((a) => ({ ...a, content: (a.content || "") + ev.text, working: true }));
          else if (ev.type === "final_summary" || ev.type === "summary") updateLast((a) => ({ ...a, content: ev.text, changed_files: ev.changed_files || a.changed_files || [] }));
          else if (ev.type === "done") updateLast((a) => ({ ...a, steps: ev.steps, changed_files: ev.changed_files || a.changed_files || [], working: false }));
          else if (ev.type === "end") { /* persisted */ }
          else if (ev.type === "error") updateLast((a) => ({ ...a, content: `⚠️ ${ev.message}`, working: false }));
          else {
            updateLast((a) => ({ ...a, steps: [...(a.steps || []), ev] }));
            if (ev.type === "file" || ev.type === "file_changed") { loadFiles(); if (activeFile?.path === ev.path) openFile(ev.path); }
            if (ev.type === "terminal" || ev.type === "terminal_result") setTermLines((l) => [...l, `$ ${ev.command}`, ev.output || ""]);
          }
        }
      }
    } catch (e) {
      if (e.name === "AbortError") updateLast((a) => ({ ...a, content: (a.content || "") + "\n\n_(stopped by you)_", working: false }));
      else updateLast((a) => ({ ...a, content: "⚠️ Agent connection failed", working: false }));
    }
    finally { setStreaming(false); abortRef.current = null; loadFiles(); if (activeFile) openFile(activeFile.path); }
  };

  const stop = () => { abortRef.current?.abort(); };

  const changeModel = async (id) => { const r = await api.patch(`/code/projects/${pid}`, { model_id: id }); setProject(r.data); };
  const sync = () => { loadFiles(); loadProject(); toast.success("Sandbox synced"); };
  const blogIntegrationPrompt = "Integrate this project with my SalesMars blog system using the current workspace publishable blog API. Inspect the repo first, match the existing UI/design/routing style, remove any fake or hardcoded placeholder blog posts, fetch real published posts from the SalesMars public API, add blog list and article detail UI when the stack supports it, render a proper empty state if no posts are returned, and do not add any private tokens or secrets.";
  const integrateBlogs = async () => {
    try {
      await api.get(`/code/projects/${pid}/blog-context`);
      await send(blogIntegrationPrompt);
    } catch (err) {
      if (err.response?.status === 409) {
        const choices = err.response?.data?.detail?.workspaces || await loadWorkspaces();
        setWorkspaces(choices);
        if (choices.length === 0) toast.error("Create a blog workspace first.");
        else setWorkspacePickerOpen(true);
        return;
      }
      toast.error("Could not load blog integration context.");
    }
  };
  const linkAndIntegrate = async (workspaceId) => {
    setLinkingWorkspace(workspaceId);
    try {
      const r = await api.patch(`/code/projects/${pid}/workspace`, { workspace_id: workspaceId });
      setProject(r.data);
      setWorkspacePickerOpen(false);
      toast.success("Blog workspace linked");
      await send(blogIntegrationPrompt);
    } catch {
      toast.error("Could not link blog workspace");
    } finally {
      setLinkingWorkspace(null);
    }
  };
  const backToProjects = async () => {
    try {
      const r = await api.get("/workspaces");
      const latest = r.data?.[0];
      nav(latest ? `/app/w/${latest.id}/projects` : "/app");
    } catch {
      nav("/app");
    }
  };

  const retrySetup = async () => {
    setRetryingSetup(true);
    try {
      const payload = project.template === "github" ? { repo_url: retryRepoUrl, branch: retryBranch } : {};
      const response = await api.post(`/code/projects/${pid}/retry`, payload);
      setProject(response.data);
      let status = response.data.sandbox_status;
      for (let i = 0; status === "provisioning" && alive.current && i < 120; i++) {
        await new Promise((resolve) => setTimeout(resolve, provisionWait(i)));
        if (!alive.current) return;
        const updated = await loadProject();
        status = updated.sandbox_status;
      }
      if (status === "ready") {
        const files = await loadFiles();
        openFile(firstFile(files) || "src/App.jsx");
        toast.success("Project ready");
      } else {
        toast.error("Project setup failed again. Check the error and retry.");
      }
    } catch (error) {
      toast.error(formatError(error.response?.data?.detail));
    } finally {
      setRetryingSetup(false);
    }
  };

  if (!project) return <div className="min-h-screen grid place-items-center"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (project.sandbox_status === "provisioning")
    return <div className="min-h-screen grid place-items-center text-center"><div><Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-4" /><div className="font-display text-xl font-bold">Provisioning cloud sandbox…</div><p className="text-muted-foreground mt-1">Setting up your Daytona workspace.</p></div></div>;
  if (project.sandbox_status === "error")
    return <div className="min-h-screen grid place-items-center p-6"><div className="w-full max-w-lg space-y-4 rounded-xl border border-destructive/30 bg-card p-6"><h1 className="font-display text-xl font-bold">Project setup failed</h1><p className="text-sm text-muted-foreground break-words">{project.error || "The cloud sandbox could not be created."}</p>{project.template === "github" && <div className="space-y-3"><label className="block space-y-1 text-sm font-medium">GitHub repository URL<input value={retryRepoUrl} onChange={(event) => setRetryRepoUrl(event.target.value)} className="w-full rounded-md border bg-background px-3 py-2 font-normal" /></label><label className="block space-y-1 text-sm font-medium">Branch (optional)<input value={retryBranch} onChange={(event) => setRetryBranch(event.target.value)} className="w-full rounded-md border bg-background px-3 py-2 font-normal" /></label><p className="text-xs text-muted-foreground">Leave branch blank to use the repository default.</p></div>}<div className="flex justify-end gap-3"><button type="button" onClick={backToProjects} className="rounded-md border px-4 py-2 text-sm">Back to projects</button><button type="button" onClick={retrySetup} disabled={retryingSetup} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60">Retry setup</button></div></div></div>;

  const currentModel = models.find((m) => m.id === project.model_id);
  const turns = messages.filter((m) => m.role === "user").length;

  return (
    <div className="h-screen flex flex-col bg-background">
      <TopBar project={project} onBack={backToProjects} onSync={sync} onRun={runDev} onIntegrateBlogs={integrateBlogs} />
      <div className="flex-1 flex min-h-0">
        <AgentChat chatRef={chatRef} messages={messages} input={input} setInput={setInput} streaming={streaming}
          onSend={send} onStop={stop} models={models} providers={providers} currentModel={currentModel} onModel={changeModel} turns={turns}
          attachments={attachments} setAttachments={setAttachments} />
        <CenterBlock tab={tab} setTab={setTab} showFiles={showFiles} setShowFiles={setShowFiles}
          activeFile={activeFile} dirty={dirty} onSave={saveFile} theme={theme}
          onEditorChange={(v) => { setActiveFile((f) => ({ ...f, content: v ?? "" })); setDirty(true); }}
          previewLoading={previewLoading} previewUrl={previewUrl}
          termLines={termLines} termInput={termInput} setTermInput={setTermInput} onRunTerminal={runTerminal} />
        {showFiles && <FilesPanel tree={tree} activePath={activeFile?.path} onOpen={openFile} onRefresh={loadFiles} />}
      </div>
      <Dialog open={workspacePickerOpen} onOpenChange={setWorkspacePickerOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Choose blog workspace</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">Choose which SalesMars workspace should supply published blog posts for this code project.</p>
            <div className="space-y-2">
              {workspaces.map((workspace) => (
                <button
                  key={workspace.id}
                  onClick={() => linkAndIntegrate(workspace.id)}
                  disabled={!!linkingWorkspace}
                  className="flex w-full items-start gap-3 rounded-md border border-border p-4 text-left transition-colors hover:bg-accent disabled:opacity-60"
                >
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                    {linkingWorkspace === workspace.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Code2 className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{workspace.name}</div>
                    <div className="text-xs text-muted-foreground truncate">{workspace.website_url}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
