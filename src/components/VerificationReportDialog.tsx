"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/components/language";
import {
  buildVerificationReport,
  reportFileName,
  reportSummaryText,
  reportToHtml,
  reportToMarkdown,
  type VerificationReportInput,
} from "@/lib/verificationReport";

function downloadText(text: string, name: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * «Informe de verificación»: preview of what the report includes, plus
 * «Descargar Markdown (.md)», «Imprimir / Guardar PDF» and a .html fallback. Everything happens in the browser.
 */
export function VerificationReportDialog(props: { input: Omit<VerificationReportInput, "locale" | "generatedAt">; onClose: () => void }) {
  const { t, locale } = useI18n();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;
  const [copied, setCopied] = useState(false);
  const [printBlocked, setPrintBlocked] = useState(false);

  const report = useMemo(
    () => buildVerificationReport({ ...props.input, locale, generatedAt: Date.now() }),
    // The dialog is built from the state at the moment it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale],
  );

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, []);

  function downloadMd() {
    downloadText(reportToMarkdown(report), reportFileName(report, "md"), "text/markdown;charset=utf-8");
  }

  function downloadHtml() {
    downloadText(reportToHtml(report), reportFileName(report, "html"), "text/html;charset=utf-8");
  }

  function printPdf() {
    const win = window.open("", "_blank");
    if (!win) {
      setPrintBlocked(true);
      downloadHtml();
      return;
    }
    setPrintBlocked(false);
    win.document.open();
    win.document.write(reportToHtml(report, { autoPrint: true }));
    win.document.close();
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(reportSummaryText(report));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const rows: { label: string; value: string; testId: string }[] = [
    { label: t("reportProject"), value: report.projectName, testId: "report-project" },
    { label: t("reportRequests"), value: String(report.requests.length), testId: "report-requests" },
    { label: t("reportSteps"), value: String(report.stepCount), testId: "report-steps" },
    { label: t("reportReviews"), value: String(report.reviewCount), testId: "report-reviews" },
    { label: t("reportRules"), value: report.rules ? String(report.rules.split("\n").filter((line) => line.trim()).length) : t("reportNone"), testId: "report-rules" },
    {
      label: t("reportCitedFiles"),
      value: report.citedFiles.length ? report.citedFiles.map((cited) => cited.name).join(", ") : t("reportNone"),
      testId: "report-cited",
    },
  ];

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
        aria-labelledby="verification-report-title"
        data-testid="verification-report-dialog"
        className="flex max-h-[92dvh] w-full max-w-lg flex-col border border-ink bg-paper text-ink sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <h2 id="verification-report-title" className="text-base font-medium">
            {t("reportTitle")}
          </h2>
          <button
            ref={closeRef}
            type="button"
            data-testid="report-close"
            aria-label={t("close")}
            onClick={props.onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-muted hover:bg-soft hover:text-ink"
          >
            ×
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-3 sm:px-5">
          <p className="text-sm leading-6 text-muted">{t("reportIntro")}</p>
          <dl className="mt-3 divide-y divide-line rounded-xl border border-line">
            {rows.map((row) => (
              <div key={row.testId} className="flex items-start justify-between gap-4 px-3 py-2 text-sm">
                <dt className="shrink-0 text-muted">{row.label}</dt>
                <dd data-testid={row.testId} className="min-w-0 break-words text-right font-medium">
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button type="button" data-testid="report-download-md" onClick={downloadMd} className="min-h-11 flex-1 rounded-full bg-ink px-4 text-sm font-medium text-white">
              {t("reportDownloadMd")}
            </button>
            <button type="button" data-testid="report-print" onClick={printPdf} className="min-h-11 flex-1 rounded-full border border-ink px-4 text-sm font-medium">
              {t("reportPrint")}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" data-testid="report-download-html" onClick={downloadHtml} className="min-h-11 text-sm text-muted underline decoration-line underline-offset-4 hover:text-ink">
              {t("reportDownloadHtml")}
            </button>
            <button type="button" data-testid="report-copy" onClick={() => void copySummary()} className="min-h-11 text-sm text-muted underline decoration-line underline-offset-4 hover:text-ink">
              {copied ? t("reportCopied") : t("reportCopy")}
            </button>
          </div>
          <p className="text-xs leading-5 text-muted">{t("reportHtmlHint")}</p>
          {printBlocked ? (
            <p role="status" data-testid="report-print-blocked" className="mt-2 text-sm leading-6">
              {t("reportPrintBlocked")}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
