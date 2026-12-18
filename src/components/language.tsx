"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { LANG_COOKIE, LANG_STORAGE_KEY, parseLocale, translate, type Locale, type MessageKey } from "@/lib/i18n";

type LanguageValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
};

const LanguageContext = createContext<LanguageValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("es");

  useEffect(() => {
    try {
      const stored = parseLocale(localStorage.getItem(LANG_STORAGE_KEY));
      setLocaleState(stored);
      document.cookie = `${LANG_COOKIE}=${stored}; Path=/; Max-Age=31536000; SameSite=Lax`;
    } catch {
      setLocaleState("es");
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = "Batuta";
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute("content", translate(locale, "metaDescription"));
  }, [locale]);

  const value = useMemo<LanguageValue>(() => {
    return {
      locale,
      setLocale: (next) => {
        setLocaleState(next);
        try {
          localStorage.setItem(LANG_STORAGE_KEY, next);
          document.cookie = `${LANG_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
        } catch {
          /* ignore private mode */
        }
      },
      t: (key, vars) => translate(locale, key, vars),
    };
  }, [locale]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useI18n(): LanguageValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error("Language is not ready.");
  return value;
}

export function LanguageSwitch() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div role="group" aria-label={t("language")} className="inline-flex items-center gap-1 text-[13px] font-medium tracking-wide">
      <button
        type="button"
        data-testid="lang-es"
        aria-pressed={locale === "es"}
        onClick={() => setLocale("es")}
        className={`flex min-h-11 min-w-11 items-center justify-center ${locale === "es" ? "text-ink" : "text-muted"}`}
      >
        ES
      </button>
      <span aria-hidden="true" className="text-[#D4D4D4]">
        /
      </span>
      <button
        type="button"
        data-testid="lang-en"
        aria-pressed={locale === "en"}
        onClick={() => setLocale("en")}
        className={`flex min-h-11 min-w-11 items-center justify-center ${locale === "en" ? "text-ink" : "text-muted"}`}
      >
        EN
      </button>
    </div>
  );
}
