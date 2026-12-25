"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { GuidedDialog, type GuidedView } from "@/components/GuidedDialog";
import { VerificationReportDialog } from "@/components/VerificationReportDialog";
import { scanCitations } from "@/lib/citations";
import { buildContinueGuidancePrompt, mergeRules, templateText, type ProjectTemplate, type RuleMergeMode } from "@/lib/guided";
import { LanguageProvider, LanguageSwitch, useI18n } from "@/components/language";
import { MarkdownView } from "@/components/Markdown";
import { IconArrowUp, IconChat, IconFiles, IconSetup } from "@/components/icons";
import { defaultModelFor } from "@/lib/catalog";
import { aiName, providerLabel } from "@/lib/defaults";
import { classifyUpload, writeMeta } from "@/lib/files";
import { uid } from "@/lib/id";
import type { LocalAiStatus } from "@/lib/ollama";
import { isModelInstalled, parsePullProgressLine, RECOMMENDED_OLLAMA_MODELS } from "@/lib/ollama-pull";
import { applyFileWrite, historyFromChat, reviewerFor, runOrchestration, trimConversationHistory } from "@/lib/orchestration";
import { bundlePreview, preferredHtml } from "@/lib/preview";
import { isUncheckedResult } from "@/lib/review-note";
import type { Activity, CatalogProviderId, CompletionResult, ModelCaller, ProjectFile, ServerKeyFlags, Worker } from "@/lib/types";
import type { MessageKey } from "@/lib/i18n";
import { buildZip } from "@/lib/zip";
import { normalizeOpenAIBaseUrl, OPENAI_COMPAT_PRESETS, OPENAI_COMPATIBLE_PROVIDER, presetForBaseUrl, type OpenAICompatPresetId } from "@/lib/openai-compatible";

type TabId = "chat" | "files" | "settings";

type LocalAiChoice = {
  id: string;
  provider: "ollama" | "openai-compatible" | CatalogProviderId;
  baseUrl?: string;
  model: string;
  label: string;
  tag?: "recommended" | "light";
  enabled: boolean;
};

type LocalChatMessage = {
  id: string;
  role: "user" | "leader";
  content: string;
  activities?: Activity[];
  unchecked?: boolean;
};

const STORAGE_KEYS = "batuta:core:keys";
const STORAGE_STATE = "batuta:core:state";
const STORAGE_COMPAT = "batuta:core:openai-compatible";

type CompatConfig = { baseUrl: string; models: string[] };
/** «Fuentes citadas»: project files named in an answer, each opens the file in the Files tab. */
function CitedSources({ text, files, onOpen }: { text: string; files: ProjectFile[]; onOpen: (name: string) => void }) {
  const { t } = useI18n();
  const scan = useMemo(() => scanCitations(text, files), [text, files]);
  if (scan.cited.length === 0 && scan.missing.length === 0) return null;
  return (
    <div data-testid="cited-sources" className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      {scan.cited.length > 0 ? <span className="mr-0.5">{t("citedSources")}</span> : null}
      {scan.cited.map((cited) => (
        <button
          key={cited.name}
          type="button"
          data-testid="cited-source"
          data-file={cited.name}
          aria-label={t("citedSourceOpen", { name: cited.name })}
          title={t("citedSourceOpen", { name: cited.name })}
          onClick={() => onOpen(cited.name)}
          className="inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border border-line bg-paper px-3 text-[13px] text-ink transition-colors hover:border-ink"
        >
          <span className="truncate">{cited.name}</span>
          {cited.hints.length > 0 ? <span className="shrink-0 text-muted">· {cited.hints.join(", ")}</span> : null}
        </button>
      ))}
      {scan.missing.length > 0 ? (
        <span data-testid="cited-missing" className="basis-full">
          {t("citedMissing", { names: scan.missing.join(", ") })}
        </span>
      ) : null}
    </div>
  );
}

const OPTIONAL_PROVIDERS: CatalogProviderId[] = ["openai", "anthropic", "gemini", "deepseek", "mistral", "groq", "openrouter"];

function modelTag(model: string): "recommended" | "light" | undefined {
  const lower = model.toLowerCase();
  if (lower.startsWith("qwen3.5:9b")) return "recommended";
  if (lower.startsWith("gemma4:e4b")) return "light";
  return undefined;
}


function compatServerName(baseUrl: string, locale: string): string {
  const preset = presetForBaseUrl(baseUrl);
  if (preset === "lmstudio") return "LM Studio";
  if (preset === "vllm") return "vLLM";
  if (preset === "llamacpp") return "llama.cpp";
  try {
    return new URL(baseUrl).host;
  } catch {
    return locale === "en" ? "Custom server" : "Servidor propio";
  }
}

function LocalShell() {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<TabId>("chat");
  const [localAi, setLocalAi] = useState<LocalAiStatus | null>(null);
  const [serverKeys, setServerKeys] = useState<Partial<ServerKeyFlags>>({});
  const [ownKeys, setOwnKeys] = useState<Record<string, string>>({});
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});
  const [enabledIds, setEnabledIds] = useState<Record<string, boolean>>({});
  const [directorId, setDirectorId] = useState<string>("");
  const [reviewEnabled, setReviewEnabled] = useState<boolean>(true);
  const [instructions, setInstructions] = useState<string>("");
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [messages, setMessages] = useState<LocalChatMessage[]>([]);
  const [draft, setDraft] = useState<string>("");
  const [running, setRunning] = useState<boolean>(false);
  const [liveActivities, setLiveActivities] = useState<Activity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pullAbortRef = useRef<AbortController | null>(null);
  const [pullingModel, setPullingModel] = useState<string | null>(null);
  const [pullStatus, setPullStatus] = useState<string>("");
  const [pullPercent, setPullPercent] = useState<number | null>(null);
  const [pullMessage, setPullMessage] = useState<string | null>(null);
  const [pullError, setPullError] = useState<string | null>(null);
  const [customModel, setCustomModel] = useState<string>("");
  const [guidedView, setGuidedView] = useState<GuidedView | null>(null);
  const [guidedNote, setGuidedNote] = useState<MessageKey | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement | null>(null);
  const [compat, setCompat] = useState<CompatConfig | null>(null);
  const [compatPreset, setCompatPreset] = useState<OpenAICompatPresetId>("lmstudio");
  const [compatUrl, setCompatUrl] = useState<string>("http://localhost:1234/v1");
  const [compatKeyDraft, setCompatKeyDraft] = useState<string>("");
  const [compatDetecting, setCompatDetecting] = useState<boolean>(false);
  const [compatMessage, setCompatMessage] = useState<string | null>(null);
  const [compatManual, setCompatManual] = useState<boolean>(false);
  const [compatManualModel, setCompatManualModel] = useState<string>("");

  const checkLocalAi = useCallback(async () => {
    try {
      const response = await fetch("/api/local-models", { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as LocalAiStatus;
        setLocalAi(data);
      }
    } catch {
      setLocalAi({ allowed: true, running: false, models: [] });
    }
  }, []);

  const pullLocalModel = useCallback(
    async (rawModel: string) => {
      const model = rawModel.trim().toLowerCase();
      if (!model) return;
      pullAbortRef.current?.abort();
      const controller = new AbortController();
      pullAbortRef.current = controller;
      setPullingModel(model);
      setPullStatus("");
      setPullPercent(0);
      setPullError(null);
      setPullMessage(null);
      try {
        const res = await fetch("/api/local-models/pull", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(data?.error || ("HTTP " + res.status));
        }
        if (res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() ?? "";
            for (const line of lines) {
              const evt = parsePullProgressLine(line);
              if (!evt) continue;
              if (evt.error) throw new Error(evt.error);
              setPullStatus(evt.status);
              if (evt.percent !== undefined) setPullPercent(evt.percent);
            }
          }
          if (buffer.trim()) {
            const evt = parsePullProgressLine(buffer);
            if (evt?.error) throw new Error(evt.error);
            if (evt?.percent !== undefined) setPullPercent(evt.percent);
          }
        }
        setPullPercent(100);
        setPullMessage(t("pullDone", { model }));
        setCustomModel("");
        await checkLocalAi();
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          const detail = err instanceof Error ? err.message : String(err);
          setPullError(t("pullFailed", { model, error: detail }));
        }
      } finally {
        pullAbortRef.current = null;
        setPullingModel(null);
      }
    },
    [checkLocalAi, t],
  );

  const cancelPull = useCallback(() => {
    pullAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    void checkLocalAi();
    void fetch("/api/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { serverKeys?: ServerKeyFlags } | null) => {
        if (data?.serverKeys) setServerKeys(data.serverKeys);
      })
      .catch(() => {});
    try {
      const savedKeys = JSON.parse(localStorage.getItem(STORAGE_KEYS) || "{}") as Record<string, string>;
      if (savedKeys && typeof savedKeys === "object") setOwnKeys(savedKeys);
      const savedCompat = JSON.parse(localStorage.getItem(STORAGE_COMPAT) || "null") as CompatConfig | null;
      if (savedCompat && typeof savedCompat.baseUrl === "string" && Array.isArray(savedCompat.models)) {
        setCompat({ baseUrl: savedCompat.baseUrl, models: savedCompat.models.filter((m): m is string => typeof m === "string" && Boolean(m.trim())) });
        setCompatUrl(savedCompat.baseUrl);
        setCompatPreset(presetForBaseUrl(savedCompat.baseUrl));
      }
      const saved = JSON.parse(localStorage.getItem(STORAGE_STATE) || "null") as {
        enabledIds?: Record<string, boolean>;
        directorId?: string;
        reviewEnabled?: boolean;
        instructions?: string;
        files?: ProjectFile[];
        messages?: LocalChatMessage[];
      } | null;
      if (saved) {
        if (saved.enabledIds) setEnabledIds(saved.enabledIds);
        if (saved.directorId) setDirectorId(saved.directorId);
        if (typeof saved.reviewEnabled === "boolean") setReviewEnabled(saved.reviewEnabled);
        if (typeof saved.instructions === "string") setInstructions(saved.instructions);
        if (Array.isArray(saved.files)) setFiles(saved.files);
        if (Array.isArray(saved.messages)) setMessages(saved.messages);
      }
    } catch {
      /* ignore private mode */
    }
  }, [checkLocalAi]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_STATE,
        JSON.stringify({ enabledIds, directorId, reviewEnabled, instructions, files, messages }),
      );
    } catch {
      /* ignore */
    }
  }, [enabledIds, directorId, reviewEnabled, instructions, files, messages]);

  const choices = useMemo<LocalAiChoice[]>(() => {
    const list: LocalAiChoice[] = [];
    for (const model of localAi?.models ?? []) {
      const id = `ollama:${model}`;
      list.push({
        id,
        provider: "ollama",
        model,
        label: aiName("ollama", model),
        tag: modelTag(model),
        enabled: enabledIds[id] ?? true,
      });
    }
    if (compat) {
      for (const model of compat.models) {
        const id = OPENAI_COMPATIBLE_PROVIDER + ":" + compat.baseUrl + ":" + model;
        list.push({
          id,
          provider: "openai-compatible",
          model,
          baseUrl: compat.baseUrl,
          label: model + " · " + compatServerName(compat.baseUrl, locale),
          enabled: enabledIds[id] ?? true,
        });
      }
    }
    for (const provider of OPTIONAL_PROVIDERS) {
      const hasKey = Boolean(ownKeys[provider]?.trim() || serverKeys[provider]);
      if (!hasKey) continue;
      const model = defaultModelFor(provider, []);
      const id = `${provider}:${model}`;
      list.push({
        id,
        provider,
        model,
        label: `${providerLabel(provider)} · ${model}`,
        enabled: enabledIds[id] ?? true,
      });
    }
    return list;
  }, [localAi, ownKeys, serverKeys, enabledIds, compat, locale]);

  const activeChoices = useMemo(() => choices.filter((c) => c.enabled), [choices]);

  const director = useMemo(() => {
    if (activeChoices.length === 0) return null;
    const picked = activeChoices.find((c) => c.id === directorId);
    if (picked) return picked;
    const rec = activeChoices.find((c) => c.tag === "recommended");
    return rec ?? activeChoices[0];
  }, [activeChoices, directorId]);

  const workers = useMemo<Worker[]>(() => {
    if (!director) return [];
    const others = activeChoices.filter((c) => c.id !== director.id);
    const pool = others.length > 0 ? others : [director];
    return pool.map((choice, idx) => ({
      id: `w-${idx + 1}`,
      name: choice.label,
      provider: choice.provider,
      model: choice.model,
      role: locale === "es" ? "Ejecuta tareas y revisa entregas." : "Executes tasks and reviews deliverables.",
      enabled: true,
    }));
  }, [activeChoices, director, locale]);

  const localCount = activeChoices.filter((c) => c.provider === "ollama").length;

  function toggleChoice(id: string) {
    setEnabledIds((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  }

  function saveOwnKey(provider: CatalogProviderId) {
    const value = (draftKeys[provider] ?? "").trim();
    if (!value) return;
    const next = { ...ownKeys, [provider]: value };
    setOwnKeys(next);
    setDraftKeys((prev) => ({ ...prev, [provider]: "" }));
    try {
      localStorage.setItem(STORAGE_KEYS, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }

  function removeOwnKey(provider: CatalogProviderId) {
    const next = { ...ownKeys };
    delete next[provider];
    setOwnKeys(next);
    try {
      localStorage.setItem(STORAGE_KEYS, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }


  function persistCompat(next: CompatConfig | null) {
    setCompat(next);
    try {
      if (next) localStorage.setItem(STORAGE_COMPAT, JSON.stringify(next));
      else localStorage.removeItem(STORAGE_COMPAT);
    } catch {
      /* ignore */
    }
  }

  function persistCompatKey() {
    const value = compatKeyDraft.trim();
    const next = { ...ownKeys };
    if (value) next[OPENAI_COMPATIBLE_PROVIDER] = value;
    else delete next[OPENAI_COMPATIBLE_PROVIDER];
    setOwnKeys(next);
    try {
      localStorage.setItem(STORAGE_KEYS, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    return value || ownKeys[OPENAI_COMPATIBLE_PROVIDER] || "";
  }

  function addCompatModels(baseUrl: string, models: string[]) {
    const same = compat && compat.baseUrl === baseUrl;
    const merged = same ? [...compat.models] : [];
    for (const model of models) if (!merged.includes(model)) merged.push(model);
    persistCompat({ baseUrl, models: merged });
  }

  async function detectCompatModels() {
    setCompatMessage(null);
    let baseUrl: string;
    try {
      baseUrl = normalizeOpenAIBaseUrl(compatUrl);
    } catch {
      setCompatMessage(t("compatUrlLabel") + ": http://localhost:1234/v1");
      return;
    }
    setCompatUrl(baseUrl);
    const apiKey = persistCompatKey();
    setCompatDetecting(true);
    try {
      const response = await fetch("/api/openai-compatible/models", {
        method: "POST",
        headers: { "content-type": "application/json", "accept-language": locale },
        body: JSON.stringify({ baseUrl, apiKey }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; baseUrl?: string; models?: string[]; error?: string; manual?: boolean } | null;
      if (data?.ok && Array.isArray(data.models)) {
        addCompatModels(data.baseUrl ?? baseUrl, data.models);
        setCompatManual(false);
        setCompatMessage(t("compatFound", { count: data.models.length }));
      } else {
        setCompatManual(data?.manual !== false);
        setCompatMessage(data?.error || "HTTP " + response.status);
      }
    } catch {
      setCompatManual(true);
      setCompatMessage(locale === "en" ? "Could not reach Batuta Core." : "No se pudo contactar con Batuta Core.");
    } finally {
      setCompatDetecting(false);
    }
  }

  function addCompatManualModel() {
    const model = compatManualModel.trim();
    if (!model) return;
    let baseUrl: string;
    try {
      baseUrl = normalizeOpenAIBaseUrl(compatUrl);
    } catch {
      setCompatMessage(t("compatUrlLabel") + ": http://localhost:1234/v1");
      return;
    }
    persistCompatKey();
    addCompatModels(baseUrl, [model]);
    setCompatManualModel("");
    setCompatMessage(t("compatFound", { count: 1 }));
  }

  async function handleSend(event: FormEvent) {
    event.preventDefault();
    await sendText(draft.trim());
  }

  async function sendText(text: string, options: { keepDraft?: boolean } = {}) {
    if (!text || running || !director) return;
    setError(null);
    setGuidedNote(null);
    if (!options.keepDraft) setDraft("");
    const userMsg: LocalChatMessage = { id: uid("m"), role: "user", content: text };
    const nextHistory = trimConversationHistory(historyFromChat(messages));
    setMessages((prev) => [...prev, userMsg]);
    setRunning(true);
    setLiveActivities([]);
    const controller = new AbortController();
    abortRef.current = controller;

    const callModel: ModelCaller = async ({ role, worker, messages: modelMessages, tools, temperature, signal }) => {
      const target = role === "leader" ? director : worker ?? director;
      const apiKey = target.provider === "ollama" ? "" : ownKeys[target.provider] ?? "";
      const choice = choices.find((c) => c.provider === target.provider && c.model === target.model && (target.provider !== "openai-compatible" || c.baseUrl));
      const compatBase = target.provider === "openai-compatible" ? choice?.baseUrl ?? compat?.baseUrl : undefined;
      const response = await fetch("/api/complete", {
        method: "POST",
        headers: { "content-type": "application/json", "accept-language": locale },
        signal: signal ?? controller.signal,
        body: JSON.stringify({
          provider: target.provider,
          model: target.model,
          apiKey,
          ...(compatBase ? { baseUrl: compatBase } : {}),
          messages: modelMessages,
          tools,
          temperature,
        }),
      });
      const data = (await response.json().catch(() => null)) as (CompletionResult & { error?: string }) | null;
      if (!response.ok || !data || data.error) {
        throw new Error(data?.error || `HTTP ${response.status}`);
      }
      return data;
    };

    try {
      const reviewer = reviewEnabled ? reviewerFor({ provider: director.provider, model: director.model }, workers) ?? undefined : undefined;
      const output = await runOrchestration({
        userMessage: text,
        files,
        leader: { provider: director.provider, model: director.model, instructions },
        workers,
        callModel,
        locale,
        instructions,
        history: nextHistory,
        signal: controller.signal,
        ...(reviewer ? { reviewWithSecondModel: true, reviewer } : {}),
        onActivity: (activity) => setLiveActivities((prev) => [...prev, activity]),
      });
      setFiles(output.files);
      setMessages((prev) => [
        ...prev,
        {
          id: uid("m"),
          role: "leader",
          content: output.message,
          activities: output.activities,
          unchecked: isUncheckedResult(output),
        },
      ]);
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files;
    if (!picked || picked.length === 0) return;
    let next = files;
    for (const file of Array.from(picked)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const classified = await classifyUpload(file.name, bytes, file.type);
      next = applyFileWrite(next, file.name, classified.content, "user", Date.now(), locale, writeMeta(classified), { allowRelativePaths: true }).files;
    }
    setFiles(next);
    event.target.value = "";
  }

  function handleDownloadZip() {
    const bytes = buildZip(files.map((f) => ({ name: f.name, content: f.content })));
    const blob = new Blob([bytes as unknown as BlobPart], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "batuta-project.zip";
    a.click();
    URL.revokeObjectURL(url);
  }

  const activeFile = files.find((f) => f.name === selectedFile) ?? files[0] ?? null;
  const hasAnswer = messages.some((message) => message.role === "leader" && message.content.trim().length > 0);
  const canSend = Boolean(director) && !running;

  /** Puts a prepared request in the box so the person can review it. Keeps anything already typed, below it. */
  function putInBox(text: string) {
    setDraft((current) => (current.trim() && current.trim() !== text.trim() ? [text, current.trim()].join("\n\n") : text));
    setGuidedNote(null);
    window.requestAnimationFrame(() => {
      const field = draftRef.current;
      if (!field) return;
      field.focus();
      field.setSelectionRange(text.length, text.length);
    });
  }

  function noticeForRules(mode: RuleMergeMode, fromConstraints: boolean): MessageKey {
    if (mode === "filled") return fromConstraints ? "guidedNoticeConstraints" : "guidedNoticeFilled";
    if (mode === "appended") return "guidedNoticeAppended";
    if (mode === "already") return "guidedNoticeAlready";
    return "guidedNoticeBox";
  }

  /** Project instructions (Files tab) are this app's project rules. Existing text is never removed. */
  function applyRules(rules: string | undefined, fromConstraints: boolean): MessageKey {
    if (!rules?.trim()) return "guidedNoticeBox";
    // Constraints from question 3 only fill empty instructions; templates append below existing ones.
    if (fromConstraints && instructions.trim()) return "guidedNoticeBox";
    const merged = mergeRules(instructions, rules);
    if (merged.mode === "filled" || merged.mode === "appended") setInstructions(merged.text);
    return noticeForRules(merged.mode, fromConstraints);
  }

  function onGuidedPrompt(prompt: string, options: { rules?: string; send: boolean; fromConstraints?: boolean }) {
    const notice = applyRules(options.rules, Boolean(options.fromConstraints));
    setGuidedView(null);
    if (options.send && canSend) {
      void sendText(prompt, { keepDraft: true });
      return;
    }
    putInBox(prompt);
    window.requestAnimationFrame(() => setGuidedNote(notice));
  }

  function onPickTemplate(template: ProjectTemplate) {
    const notice = applyRules(templateText(template, "rules", locale), false);
    setGuidedView(null);
    putInBox(templateText(template, "prompt", locale));
    window.requestAnimationFrame(() => setGuidedNote(notice));
  }

  /** Mid-conversation: ask the Director for next steps. Puts the request in the box when no AI is connected. */
  function onContinueGuidance() {
    if (running) return;
    const text = buildContinueGuidancePrompt(locale);
    if (!canSend) {
      putInBox(text);
      return;
    }
    void sendText(text, { keepDraft: true });
  }

  function openCitedFile(name: string) {
    setSelectedFile(name);
    setPreviewHtml(null);
    setTab("files");
  }

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-paper px-4 py-2">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <img src="/batuta-mark.png" alt="" width={28} height={28} className="h-7 w-7" />
            <span className="text-[1.1rem] font-medium tracking-tight">{t("brand")}</span>
            <span className="hidden rounded-full border border-line px-2.5 py-0.5 text-[11px] text-muted sm:inline">
              {t("localBadge")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="status-pill"
              onClick={() => setTab("settings")}
              className="flex min-h-9 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] text-ink hover:border-ink"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${activeChoices.length === 0 ? "border border-ink" : "bg-ink"}`} />
              <span>
                {activeChoices.length === 0
                  ? t("pillNoAi")
                  : localCount > 0 && localCount === activeChoices.length
                    ? t("pillLocalReady", { count: localCount })
                    : t("pillReady", { count: activeChoices.length })}
              </span>
            </button>
            <LanguageSwitch />
          </div>
        </div>
        <nav className="mx-auto mt-2 flex w-full max-w-4xl gap-1" aria-label="Main">
          {(
            [
              ["chat", t("tabChat"), IconChat],
              ["files", `${t("tabFiles")}${files.length ? ` (${files.length})` : ""}`, IconFiles],
              ["settings", t("tabSettings"), IconSetup],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              data-testid={`tab-${id}`}
              onClick={() => setTab(id)}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium ${
                tab === id ? "bg-ink text-white" : "text-muted hover:text-ink"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-6">
        {tab === "chat" ? (
          <div className="flex flex-1 flex-col">
            {activeChoices.length === 0 ? (
              <div className="mx-auto my-8 max-w-lg rounded-box border border-ink p-6 text-center">
                <h1 className="text-xl font-medium">{t("setupNeededTitle")}</h1>
                <p className="mt-2 text-sm leading-6 text-muted">
                  {localAi?.running ? t("localNoModelsOneClick") : t("localNotRunningGuide")}
                </p>
                {localAi?.running ? (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {RECOMMENDED_OLLAMA_MODELS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={Boolean(pullingModel)}
                        onClick={() => void pullLocalModel(item.id)}
                        className={"min-h-10 rounded-full px-4 text-sm font-medium disabled:opacity-50 " + (item.tag === "recommended" ? "bg-ink text-white" : "border border-ink text-ink hover:bg-soft")}
                      >
                        {pullingModel === item.id
                          ? t("downloadingModel", { model: item.id })
                          : t("downloadModel", { model: item.id })}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <a
                      href="https://ollama.com/download"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-10 items-center rounded-full bg-ink px-4 text-sm font-medium text-white"
                    >
                      {t("ollamaDownloadLink")}
                    </a>
                    <button
                      type="button"
                      onClick={() => void checkLocalAi()}
                      className="min-h-10 rounded-full border border-ink px-4 text-sm font-medium"
                    >
                      {t("checkAgain")}
                    </button>
                  </div>
                )}
                {pullingModel ? (
                  <div className="mt-4 text-left">
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>
                        {t("downloadingModel", { model: pullingModel })}
                        {pullStatus ? " · " + pullStatus : ""}
                      </span>
                      <span>{pullPercent !== null ? pullPercent + "%" : ""}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-soft">
                      <div
                        className="h-full bg-ink transition-all"
                        style={{ width: (pullPercent ?? 10) + "%" }}
                      />
                    </div>
                  </div>
                ) : null}
                {pullError ? <p className="mt-3 text-xs text-ink">{pullError}</p> : null}
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => setTab("settings")}
                    className="text-xs text-muted underline hover:text-ink"
                  >
                    {t("goSettings")}
                  </button>
                </div>
              </div>
            ) : null}

            {messages.length === 0 ? (
              <div className="mx-auto my-10 max-w-xl text-center">
                <h1 className="text-2xl font-medium tracking-tight sm:text-3xl">{t("emptyChatTitle")}</h1>
                <p className="mt-3 text-sm leading-6 text-muted">{t("emptyChatSub")}</p>
                {director ? (
                  <p className="mt-4 text-xs text-muted">
                    {t("directorTitle")}: <span className="font-medium text-ink">{director.label}</span>
                  </p>
                ) : null}
                <div data-testid="guided-entry" className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    data-testid="guided-open-start"
                    onClick={() => setGuidedView("guided")}
                    className="inline-flex min-h-10 items-center rounded-full border border-line px-4 text-sm text-ink transition-colors hover:border-ink"
                  >
                    {t("guidedStartEntry")}
                  </button>
                  <button
                    type="button"
                    data-testid="guided-open-templates"
                    onClick={() => setGuidedView("templates")}
                    className="inline-flex min-h-10 items-center rounded-full border border-line px-4 text-sm text-muted transition-colors hover:border-ink hover:text-ink"
                  >
                    {t("guidedTemplatesEntry")}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="flex-1 space-y-4">
              {messages.map((msg) => (
                <article
                  key={msg.id}
                  className={`rounded-box border px-4 py-3 ${
                    msg.role === "user" ? "ml-auto max-w-2xl border-ink bg-soft" : "border-line bg-paper"
                  }`}
                >
                  {msg.activities && msg.activities.length > 0 ? (
                    <ul className="mb-2 space-y-1 border-b border-line pb-2 text-xs text-muted">
                      {msg.activities.slice(-6).map((act) => (
                        <li key={act.id}>· {act.label}</li>
                      ))}
                    </ul>
                  ) : null}
                  {msg.role === "leader" ? (
                    <>
                      <MarkdownView source={msg.content} />
                      <CitedSources text={msg.content} files={files} onOpen={openCitedFile} />
                    </>
                  ) : (
                    <p className="whitespace-pre-wrap text-sm leading-6">{msg.content}</p>
                  )}
                  {msg.unchecked ? <p className="mt-2 text-xs text-muted">{t("reviewUnchecked")}</p> : null}
                </article>
              ))}
              {running ? (
                <div className="rounded-box border border-line px-4 py-3 text-xs text-muted">
                  <p className="font-medium text-ink">{t("working")}</p>
                  {liveActivities.slice(-5).map((act) => (
                    <p key={act.id} className="mt-1">
                      · {act.label}
                    </p>
                  ))}
                </div>
              ) : null}
              {error ? <p className="rounded-field border border-ink px-3 py-2 text-sm">{error}</p> : null}
            </div>

            {messages.length > 0 ? (
              <div data-testid="chat-actions" className="mt-4 flex flex-wrap items-center justify-end gap-3">
                {hasAnswer ? (
                  <button
                    type="button"
                    data-testid="report-open"
                    aria-label={t("reportEntryLabel")}
                    title={t("reportEntryLabel")}
                    onClick={() => setReportOpen(true)}
                    className="min-h-10 shrink-0 rounded-full border border-line px-3 text-sm text-ink hover:border-ink"
                  >
                    {t("reportEntry")}
                  </button>
                ) : null}
                <button
                  type="button"
                  data-testid="guided-open-continue"
                  disabled={running}
                  onClick={onContinueGuidance}
                  className="min-h-10 text-sm text-muted underline decoration-line underline-offset-4 hover:text-ink hover:decoration-ink disabled:opacity-40"
                >
                  {t("guidedContinueEntry")}
                </button>
              </div>
            ) : null}

            {guidedNote ? (
              <p role="status" data-testid="guided-notice" className="mt-2 px-1 text-sm leading-6 text-muted">
                {t(guidedNote)}
              </p>
            ) : null}

            <form onSubmit={(e) => void handleSend(e)} className="mt-3">
              <div className="rounded-box border border-ink bg-paper p-2">
                <textarea
                  ref={draftRef}
                  rows={3}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={t("chatPlaceholder")}
                  className="w-full resize-none bg-transparent px-2 py-2 text-base leading-6 outline-none placeholder:text-muted"
                />
                <div className="flex items-center justify-between gap-2 px-1 pb-1">
                  {messages.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setMessages([])}
                      className="min-h-9 text-xs text-muted underline hover:text-ink"
                    >
                      {t("newChat")}
                    </button>
                  ) : (
                    <span />
                  )}
                  {running ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="min-h-10 rounded-full border border-ink px-4 text-sm font-medium"
                    >
                      {t("stop")}
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!draft.trim() || !director}
                      className="inline-flex min-h-10 items-center gap-1 rounded-full bg-ink px-5 text-sm font-medium text-white disabled:opacity-40"
                    >
                      {t("send")}
                      <IconArrowUp className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        ) : null}

        {tab === "files" ? (
          <div className="space-y-6">
            <section className="rounded-box border border-line p-4">
              <h2 className="text-sm font-medium">{t("instructionsTitle")}</h2>
              <textarea
                rows={3}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder={t("instructionsPlaceholder")}
                className="mt-2 w-full rounded-field border border-line bg-paper p-2.5 text-sm outline-none focus:border-ink"
              />
            </section>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const name = `nota-${files.length + 1}.md`;
                  setFiles((prev) => applyFileWrite(prev, name, "", "user", Date.now(), locale, undefined, { allowRelativePaths: true }).files);
                  setSelectedFile(name);
                }}
                className="min-h-10 rounded-full border border-ink px-4 text-sm font-medium"
              >
                {t("addFile")}
              </button>
              <label className="inline-flex min-h-10 cursor-pointer items-center rounded-full border border-line px-4 text-sm hover:border-ink">
                {t("uploadFiles")}
                <input type="file" multiple className="hidden" onChange={(e) => void handleUpload(e)} />
              </label>
              {files.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadZip}
                    className="min-h-10 rounded-full border border-line px-4 text-sm hover:border-ink"
                  >
                    {t("downloadZip")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const entry = preferredHtml(files);
                      setPreviewHtml(entry ? bundlePreview(entry, files) : null);
                    }}
                    className="min-h-10 rounded-full border border-line px-4 text-sm hover:border-ink"
                  >
                    {t("preview")}
                  </button>
                </>
              ) : null}
            </div>

            {previewHtml ? (
              <div className="rounded-box border border-ink p-3">
                <div className="mb-2 flex justify-end">
                  <button type="button" onClick={() => setPreviewHtml(null)} className="text-xs underline">
                    {t("closePreview")}
                  </button>
                </div>
                <iframe
                  title={t("preview")}
                  sandbox="allow-scripts"
                  srcDoc={previewHtml}
                  className="h-96 w-full rounded-field border border-line bg-white"
                />
              </div>
            ) : null}

            {files.length === 0 ? (
              <p className="text-sm text-muted">{t("filesEmpty")}</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
                <ul className="space-y-1">
                  {files.map((file) => (
                    <li key={file.name}>
                      <button
                        type="button"
                        onClick={() => setSelectedFile(file.name)}
                        className={`w-full truncate rounded-field px-3 py-2 text-left text-sm ${
                          activeFile?.name === file.name ? "bg-ink text-white" : "border border-line text-ink hover:border-ink"
                        }`}
                      >
                        {file.name}
                      </button>
                    </li>
                  ))}
                </ul>
                {activeFile ? (
                  <div className="rounded-box border border-line p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-sm font-medium">{activeFile.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setFiles((prev) => prev.filter((f) => f.name !== activeFile.name));
                          setSelectedFile(null);
                        }}
                        className="text-xs text-muted underline hover:text-ink"
                      >
                        {t("deleteFile")}
                      </button>
                    </div>
                    <textarea
                      rows={14}
                      value={activeFile.content}
                      onChange={(e) => {
                        const content = e.target.value;
                        setFiles((prev) =>
                          prev.map((f) => (f.name === activeFile.name ? { ...f, content, updatedAt: Date.now() } : f)),
                        );
                      }}
                      className="w-full rounded-field border border-line bg-paper p-3 font-mono text-xs leading-5 outline-none focus:border-ink"
                    />
                  </div>
                ) : null}
              </div>
            )}
          </div>
        ) : null}

        {tab === "settings" ? (
          <div className="space-y-6">
            <section className="rounded-box border border-ink p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-medium">{t("myAisTitle")}</h2>
                  <p className="mt-1 text-sm text-muted">{t("myAisSub")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void checkLocalAi()}
                  className="min-h-9 rounded-full border border-line px-3.5 text-xs font-medium hover:border-ink"
                >
                  {t("refreshLocal")}
                </button>
              </div>

              <div className="mt-4 rounded-field bg-soft p-3.5 text-sm">
                <p className="font-medium">{t("localSectionTitle")}</p>
                {localAi?.running ? (
                  localAi.models.length > 0 ? (
                    <p className="mt-1 text-xs text-muted">{t("localRunning")}</p>
                  ) : (
                    <p className="mt-1 text-xs text-muted">{t("localNoModelsOneClick")}</p>
                  )
                ) : (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-muted">
                      {t("localNotRunning")} {t("localNotRunningGuide")}
                    </p>
                    <div className="flex items-center gap-2">
                      <a
                        href="https://ollama.com/download"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-8 items-center rounded-full bg-ink px-3 text-xs font-medium text-white"
                      >
                        {t("ollamaDownloadLink")}
                      </a>
                      <button
                        type="button"
                        onClick={() => void checkLocalAi()}
                        className="min-h-8 rounded-full border border-ink px-3 text-xs font-medium"
                      >
                        {t("checkAgain")}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {localAi?.running ? (
                <div
                  data-testid="ollama-installer"
                  className="mt-3 rounded-field border border-line p-3.5"
                >
                  <p className="text-sm font-medium">{t("installLocalTitle")}</p>
                  <p className="mt-0.5 text-xs text-muted">{t("installLocalSub")}</p>
                  <ul className="mt-3 divide-y divide-line border-t border-line">
                    {RECOMMENDED_OLLAMA_MODELS.map((item) => {
                      const installed = isModelInstalled(localAi.models, item.id);
                      const isPulling = pullingModel === item.id;
                      return (
                        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-medium">{item.id}</span>
                            <span
                              className={"rounded-full border px-2 py-0.5 text-[11px] " + (item.tag === "recommended" ? "border-ink text-ink" : "border-line text-muted")}
                            >
                              {item.tag === "recommended" ? t("recommended") : t("lightOption")}
                            </span>
                          </div>
                          {installed ? (
                            <span className="rounded-full border border-line px-2.5 py-0.5 text-xs text-muted">
                              {t("modelInstalled")}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(pullingModel)}
                              onClick={() => void pullLocalModel(item.id)}
                              className="min-h-8 rounded-full bg-ink px-3.5 text-xs font-medium text-white disabled:opacity-50"
                            >
                              {isPulling
                                ? t("downloadingModel", { model: item.id })
                                : t("downloadModel", { model: item.id })}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (customModel.trim()) void pullLocalModel(customModel);
                    }}
                    className="mt-3 flex items-center gap-2 border-t border-line pt-3"
                  >
                    <input
                      type="text"
                      value={customModel}
                      onChange={(e) => setCustomModel(e.target.value)}
                      placeholder={t("customModelPlaceholder")}
                      disabled={Boolean(pullingModel)}
                      className="min-h-9 min-w-0 flex-1 rounded-field border border-line bg-paper px-3 font-mono text-xs outline-none focus:border-ink disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={Boolean(pullingModel) || !customModel.trim()}
                      className="min-h-9 rounded-full border border-ink px-3.5 text-xs font-medium disabled:opacity-40"
                    >
                      {t("downloadCustom")}
                    </button>
                  </form>

                  {pullingModel ? (
                    <div className="mt-3 rounded-field bg-soft p-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium">
                          {t("downloadingModel", { model: pullingModel })}
                          {pullStatus ? " · " + pullStatus : ""}
                        </span>
                        <div className="flex items-center gap-2">
                          {pullPercent !== null ? <span className="font-mono">{pullPercent}%</span> : null}
                          <button
                            type="button"
                            onClick={cancelPull}
                            className="text-xs text-muted underline hover:text-ink"
                          >
                            {t("cancelDownload")}
                          </button>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-line bg-paper">
                        <div
                          className="h-full bg-ink transition-all"
                          style={{ width: (pullPercent ?? 10) + "%" }}
                        />
                      </div>
                    </div>
                  ) : null}

                  {pullMessage ? <p className="mt-2.5 text-xs font-medium text-ink">{pullMessage}</p> : null}
                  {pullError ? <p className="mt-2.5 text-xs text-ink">{pullError}</p> : null}
                </div>
              ) : null}


              <div data-testid="openai-compatible-card" className="mt-3 rounded-field border border-line p-3.5">
                <p className="text-sm font-medium">{t("compatTitle")}</p>
                <p className="mt-0.5 text-xs text-muted">{t("compatSub")}</p>
                <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t("compatTitle")}>
                  {OPENAI_COMPAT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={"compat-preset-" + preset.id}
                      aria-pressed={compatPreset === preset.id}
                      onClick={() => {
                        setCompatPreset(preset.id);
                        if (preset.baseUrl) setCompatUrl(preset.baseUrl);
                        setCompatMessage(null);
                      }}
                      className={"min-h-8 rounded-full border px-3 text-xs font-medium " + (compatPreset === preset.id ? "border-ink bg-ink text-white" : "border-line hover:border-ink")}
                    >
                      {preset.id === "other" ? t("compatPresetOther") : preset.label}
                    </button>
                  ))}
                </div>
                <label className="mt-3 block text-xs text-muted" htmlFor="compat-url">
                  {t("compatUrlLabel")}
                </label>
                <input
                  id="compat-url"
                  data-testid="compat-url"
                  value={compatUrl}
                  onChange={(e) => {
                    setCompatUrl(e.target.value);
                    setCompatPreset(presetForBaseUrl(e.target.value));
                  }}
                  placeholder="http://localhost:1234/v1"
                  className="mt-1 min-h-10 w-full rounded-field border border-line bg-paper px-3 text-sm outline-none focus:border-ink"
                />
                <label className="mt-3 block text-xs text-muted" htmlFor="compat-key">
                  {t("compatKeyLabel")}
                </label>
                <input
                  id="compat-key"
                  data-testid="compat-key"
                  type="password"
                  autoComplete="off"
                  value={compatKeyDraft}
                  onChange={(e) => setCompatKeyDraft(e.target.value)}
                  placeholder={ownKeys[OPENAI_COMPATIBLE_PROVIDER] ? "••••••••" : ""}
                  className="mt-1 min-h-10 w-full rounded-field border border-line bg-paper px-3 text-sm outline-none focus:border-ink"
                />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="compat-detect"
                    disabled={compatDetecting}
                    onClick={() => void detectCompatModels()}
                    className="min-h-9 rounded-full bg-ink px-4 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {compatDetecting ? t("compatDetecting") : t("compatDetect")}
                  </button>
                  {compat ? (
                    <button
                      type="button"
                      data-testid="compat-remove"
                      onClick={() => {
                        persistCompat(null);
                        setCompatMessage(null);
                      }}
                      className="min-h-9 rounded-full border border-line px-3 text-xs font-medium hover:border-ink"
                    >
                      {t("compatRemove")}
                    </button>
                  ) : null}
                </div>
                {compatMessage ? (
                  <p data-testid="compat-message" role="status" className="mt-2.5 text-xs text-ink">
                    {compatMessage}
                  </p>
                ) : null}
                {compat && compat.models.length > 0 ? (
                  <ul data-testid="compat-models" className="mt-2 flex flex-wrap gap-1.5">
                    {compat.models.map((model) => (
                      <li key={model} className="rounded-full border border-line px-2.5 py-1 text-xs">
                        {model}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {compatManual ? (
                  <div className="mt-3">
                    <label className="block text-xs text-muted" htmlFor="compat-manual">
                      {t("compatManualLabel")}
                    </label>
                    <div className="mt-1 flex flex-wrap gap-2">
                      <input
                        id="compat-manual"
                        data-testid="compat-manual"
                        value={compatManualModel}
                        onChange={(e) => setCompatManualModel(e.target.value)}
                        className="min-h-10 min-w-0 flex-1 rounded-field border border-line bg-paper px-3 text-sm outline-none focus:border-ink"
                      />
                      <button
                        type="button"
                        data-testid="compat-manual-add"
                        disabled={!compatManualModel.trim()}
                        onClick={addCompatManualModel}
                        className="min-h-10 rounded-full border border-ink px-4 text-xs font-medium disabled:opacity-50"
                      >
                        {t("compatManualAdd")}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

              {choices.length > 0 ? (
                <ul className="mt-4 divide-y divide-line border-t border-line">
                  {choices.map((choice) => (
                    <li key={choice.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{choice.label}</p>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                          <span>{choice.provider === "ollama" ? "Ollama · local" : choice.provider === "openai-compatible" ? choice.baseUrl : providerLabel(choice.provider)}</span>
                          {choice.tag === "recommended" ? (
                            <span className="rounded-full border border-ink px-2 py-0.5 text-[11px] text-ink">
                              {t("recommended")}
                            </span>
                          ) : null}
                          {choice.tag === "light" ? (
                            <span className="rounded-full border border-line px-2 py-0.5 text-[11px]">
                              {t("lightOption")}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={choice.enabled}
                        onClick={() => toggleChoice(choice.id)}
                        className={`h-7 w-12 rounded-full border p-0.5 transition-colors ${
                          choice.enabled ? "border-ink bg-ink" : "border-line bg-soft"
                        }`}
                      >
                        <span
                          className={`block h-5 w-5 rounded-full bg-paper transition-transform ${
                            choice.enabled ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            <section className="rounded-box border border-line p-5">
              <h2 className="text-lg font-medium">{t("directorTitle")}</h2>
              <p className="mt-1 text-sm text-muted">{t("directorSub")}</p>
              {activeChoices.length > 0 ? (
                <select
                  value={director?.id ?? ""}
                  onChange={(e) => setDirectorId(e.target.value)}
                  className="mt-3 min-h-11 w-full rounded-field border border-line bg-paper px-3 text-sm outline-none focus:border-ink"
                >
                  {activeChoices.map((choice) => (
                    <option key={choice.id} value={choice.id}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              ) : null}

              <label className="mt-4 flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={reviewEnabled}
                  onChange={(e) => setReviewEnabled(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-ink"
                />
                <span>
                  <span className="font-medium">{t("reviewToggle")}</span>
                  <span className="block text-xs text-muted">{t("reviewHint")}</span>
                </span>
              </label>
            </section>

            <section className="rounded-box border border-line p-5">
              <h2 className="text-lg font-medium">{t("ownKeysTitle")}</h2>
              <p className="mt-1 text-sm text-muted">{t("ownKeysSub")}</p>
              <div className="mt-4 space-y-3">
                {OPTIONAL_PROVIDERS.map((provider) => {
                  const hasClient = Boolean(ownKeys[provider]?.trim());
                  const hasServer = Boolean(serverKeys[provider]);
                  return (
                    <div key={provider} className="flex flex-wrap items-center gap-2">
                      <span className="w-28 text-sm font-medium">{providerLabel(provider)}</span>
                      {hasServer ? (
                        <span className="text-xs text-muted">{t("serverKey")}</span>
                      ) : hasClient ? (
                        <>
                          <span className="text-xs text-muted">{t("keySaved")}</span>
                          <button
                            type="button"
                            onClick={() => removeOwnKey(provider)}
                            className="text-xs underline"
                          >
                            {t("clearKey")}
                          </button>
                        </>
                      ) : (
                        <>
                          <input
                            type="password"
                            value={draftKeys[provider] ?? ""}
                            onChange={(e) => setDraftKeys((prev) => ({ ...prev, [provider]: e.target.value }))}
                            placeholder={`API key (${provider})`}
                            className="min-h-10 min-w-0 flex-1 rounded-field border border-line bg-paper px-3 text-sm outline-none focus:border-ink"
                          />
                          <button
                            type="button"
                            onClick={() => saveOwnKey(provider)}
                            className="min-h-10 rounded-full border border-ink px-4 text-xs font-medium"
                          >
                            {t("saveKey")}
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}
      </main>

      {reportOpen ? (
        <VerificationReportDialog
          input={{
            projectName: "Batuta Core",
            rules: instructions,
            files: files.map((file) => ({ name: file.name })),
            messages,
          }}
          onClose={() => setReportOpen(false)}
        />
      ) : null}
      {guidedView ? (
        <GuidedDialog
          initialView={guidedView}
          canSend={canSend}
          onClose={() => setGuidedView(null)}
          onUsePrompt={onGuidedPrompt}
          onPickTemplate={onPickTemplate}
        />
      ) : null}

      <footer className="border-t border-line px-4 py-4 text-center text-xs text-muted">
        {t("openSourceFooter")} ·{" "}
        <a href="https://github.com/Mindora-data/batuta-core" target="_blank" rel="noreferrer" className="underline hover:text-ink">
          GitHub
        </a>{" "}
        ·{" "}
        <a href="https://batuta.mindoralabs.net" target="_blank" rel="noreferrer" className="underline hover:text-ink">
          batuta.mindoralabs.net
        </a>
      </footer>
    </div>
  );
}

export function LocalApp() {
  return (
    <LanguageProvider>
      <LocalShell />
    </LanguageProvider>
  );
}
