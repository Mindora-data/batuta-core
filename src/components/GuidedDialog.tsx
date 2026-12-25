"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/components/language";
import { PROJECT_TEMPLATES, buildGuidedPrompt, templateText, type ProjectTemplate } from "@/lib/guided";
import type { MessageKey } from "@/lib/i18n";

export type GuidedView = "guided" | "templates";

const GOAL_CHIPS: MessageKey[] = ["guidedGoalChip1", "guidedGoalChip2", "guidedGoalChip3", "guidedGoalChip4"];
const FORMAT_CHIPS: MessageKey[] = ["guidedFormatChip1", "guidedFormatChip2", "guidedFormatChip3", "guidedFormatChip4"];

function Chip({ label, selected, onClick, testId }: { label: string; selected: boolean; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={selected}
      onClick={onClick}
      className={`min-h-9 rounded-full border px-3 text-[13px] transition-colors ${
        selected ? "border-ink bg-ink text-white" : "border-line bg-paper text-ink hover:border-ink"
      }`}
    >
      {label}
    </button>
  );
}

/**
 * Clean B&W dialog with two views: «Batuta te guía» (3 plain questions) and «Plantillas» (5 ready-made projects).
 * Nothing is sent from here without the person pressing «Enviar ahora».
 */
export function GuidedDialog(props: {
  initialView: GuidedView;
  canSend: boolean;
  onClose: () => void;
  onUsePrompt: (prompt: string, options: { rules?: string; send: boolean; fromConstraints?: boolean }) => void;
  onPickTemplate: (template: ProjectTemplate) => void;
}) {
  const { t, locale } = useI18n();
  const [view, setView] = useState<GuidedView>(props.initialView);
  const [goal, setGoal] = useState("");
  const [format, setFormat] = useState("");
  const [constraints, setConstraints] = useState("");
  const goalRef = useRef<HTMLTextAreaElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (view === "guided" ? goalRef.current : closeRef.current)?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
    // Focus only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const prompt = buildGuidedPrompt({ goal, format, constraints, locale });

  function usePrompt(send: boolean) {
    if (!prompt) return;
    props.onUsePrompt(prompt, { rules: constraints.trim() || undefined, send, fromConstraints: true });
  }

  const tabClass = (active: boolean) =>
    `min-h-10 flex-1 rounded-full px-3 text-sm font-medium transition-colors ${active ? "bg-ink text-white" : "text-muted hover:text-ink"}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-0 sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="guided-dialog-title"
        data-testid="guided-dialog"
        data-view={view}
        className="flex max-h-[92dvh] w-full max-w-xl flex-col border border-ink bg-paper text-ink sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <h2 id="guided-dialog-title" className="text-base font-medium">
            {t("guidedDialogTitle")}
          </h2>
          <button
            ref={closeRef}
            type="button"
            data-testid="guided-close"
            aria-label={t("close")}
            onClick={props.onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-muted hover:bg-soft hover:text-ink"
          >
            ×
          </button>
        </div>

        <div role="tablist" aria-label={t("guidedDialogTitle")} className="mx-4 mt-3 flex gap-1 rounded-full border border-line p-1 sm:mx-5">
          <button type="button" role="tab" aria-selected={view === "guided"} data-testid="guided-tab-guided" onClick={() => setView("guided")} className={tabClass(view === "guided")}>
            {t("guidedTabGuided")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "templates"}
            data-testid="guided-tab-templates"
            onClick={() => setView("templates")}
            className={tabClass(view === "templates")}
          >
            {t("guidedTabTemplates")}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-3 sm:px-5">
          {view === "guided" ? (
            <form
              data-testid="guided-form"
              onSubmit={(event) => {
                event.preventDefault();
                usePrompt(false);
              }}
            >
              <p className="text-sm leading-6 text-muted">{t("guidedIntro")}</p>

              <label htmlFor="guided-goal" className="mt-4 block text-[15px] font-medium">
                {t("guidedGoalLabel")}
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {GOAL_CHIPS.map((key, index) => {
                  const label = t(key);
                  return <Chip key={key} testId={`guided-goal-chip-${index + 1}`} label={label} selected={goal.trim() === label} onClick={() => setGoal(goal.trim() === label ? "" : label)} />;
                })}
              </div>
              <textarea
                ref={goalRef}
                id="guided-goal"
                data-testid="guided-goal"
                rows={2}
                value={goal}
                placeholder={t("guidedGoalPlaceholder")}
                onChange={(event) => setGoal(event.target.value)}
                className="mt-2 w-full resize-y rounded-xl border border-line bg-paper px-3 py-2 text-[15px] leading-6 outline-none placeholder:text-muted focus:border-ink"
              />

              <label htmlFor="guided-format" className="mt-4 block text-[15px] font-medium">
                {t("guidedFormatLabel")}
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {FORMAT_CHIPS.map((key, index) => {
                  const label = t(key);
                  return (
                    <Chip key={key} testId={`guided-format-chip-${index + 1}`} label={label} selected={format.trim() === label} onClick={() => setFormat(format.trim() === label ? "" : label)} />
                  );
                })}
              </div>
              <input
                id="guided-format"
                data-testid="guided-format"
                value={format}
                placeholder={t("guidedFormatPlaceholder")}
                onChange={(event) => setFormat(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-[15px] outline-none placeholder:text-muted focus:border-ink"
              />

              <label htmlFor="guided-constraints" className="mt-4 block text-[15px] font-medium">
                {t("guidedConstraintsLabel")}
              </label>
              <input
                id="guided-constraints"
                data-testid="guided-constraints"
                value={constraints}
                placeholder={t("guidedConstraintsPlaceholder")}
                onChange={(event) => setConstraints(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-[15px] outline-none placeholder:text-muted focus:border-ink"
              />

              <div className="mt-5 flex flex-wrap justify-end gap-2">
                {props.canSend ? (
                  <button
                    type="button"
                    data-testid="guided-send-now"
                    disabled={!prompt}
                    onClick={() => usePrompt(true)}
                    className="min-h-11 rounded-full border border-ink px-4 text-sm font-medium disabled:opacity-40"
                  >
                    {t("guidedSendNow")}
                  </button>
                ) : null}
                <button type="submit" data-testid="guided-put-in-box" disabled={!prompt} className="min-h-11 rounded-full bg-ink px-5 text-sm font-medium text-white disabled:opacity-40">
                  {t("guidedPutInBox")}
                </button>
              </div>
            </form>
          ) : (
            <div data-testid="guided-templates">
              <p className="text-sm leading-6 text-muted">{t("guidedTemplatesIntro")}</p>
              <ul className="mt-3 grid gap-2">
                {PROJECT_TEMPLATES.map((template) => (
                  <li key={template.id}>
                    <button
                      type="button"
                      data-testid={`guided-template-${template.id}`}
                      onClick={() => props.onPickTemplate(template)}
                      className="w-full rounded-xl border border-line bg-paper px-4 py-3 text-left transition-colors hover:border-ink"
                    >
                      <span className="block text-[15px] font-medium leading-6">{templateText(template, "title", locale)}</span>
                      <span className="mt-0.5 block text-sm leading-5 text-muted">{templateText(template, "summary", locale)}</span>
                      <span className="mt-2 block border-l-2 border-line pl-2 text-xs leading-5 text-muted">
                        <span className="font-medium text-ink">{t("guidedTemplatesRulesNote")}</span>{" "}
                        {templateText(template, "rules", locale)
                          .split("\n")
                          .map((line) => line.replace(/^-\s*/, ""))
                          .join(" · ")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
