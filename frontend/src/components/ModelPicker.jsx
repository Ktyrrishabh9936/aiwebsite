import { useEffect, useState } from "react";
import api from "../lib/api";
import { providerName } from "./AiStatus";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import "../styles/salesmars.css";
import "./VoiceAgent.css";

// Claude models first (the default is one of them), Bedrock models last.
const rank = (model) => (model.provider === "anthropic" ? 0 : String(model.provider || "").startsWith("bedrock") ? 2 : 1);
const ordered = (models) => [...(models || [])].sort((a, b) => rank(a) - rank(b));

/** `compact` is the one-line chip the app's top bar shows on every page. */
export function ModelPicker({ value, onChange, compact = false }) {
  const [models, setModels] = useState([]);
  const loadModels = () => api.get("/models").then((r) => setModels(ordered(r.data.models))).catch(() => {});
  useEffect(() => { loadModels(); }, []);

  const current = models.find((m) => m.id === value);
  return (
    <DropdownMenu onOpenChange={(open) => open && loadModels()}>
      <DropdownMenuTrigger asChild>
        {compact ? <button type="button" data-testid="model-picker" className="sm va-model-chip" aria-label={`AI model: ${current?.label || "not chosen"}`} title={current ? `${current.label} · ${providerName(current.provider)}` : "Choose the AI model"}>
          <span className="va-dot" data-state={current?.configured ? "connected" : "expired"} aria-hidden="true" />
          <span>{current?.label || "AI model"}</span>
          <span aria-hidden="true">▾</span>
        </button> : <button type="button" data-testid="model-picker" className="sm va-model-btn">
          <span className="va-dot" data-state={current?.configured ? "connected" : "expired"} aria-hidden="true" />
          <span><span>{current?.label || "Select model"}</span><span>{current ? `${providerName(current.provider)} · ${current.configured ? "Key configured" : "Key needed"}` : "Choose workspace AI"}</span></span>
          <span aria-hidden="true">▾</span>
        </button>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="sm va-menu">
        <div className="va-sub" style={{ padding: "6px 8px 2px", margin: 0 }}>AI models</div>
        {models.map((m) => (
          <DropdownMenuItem key={m.id} data-testid={`model-option-${m.id}`} onClick={() => onChange(m.id)} className="va-menu-item" aria-checked={m.id === value}>
            <span>{m.label}<span>{providerName(m.provider)}</span></span>
            <span className="va-chip" data-tone={m.configured ? undefined : "warn"}>{m.configured ? m.tier : "key needed"}</span>
            {m.id === value && <span aria-hidden="true">✓</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
