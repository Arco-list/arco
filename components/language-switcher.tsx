"use client"

import { localeSegment, stripLocaleSegment } from "@/i18n/config"
import { useState, useRef, useEffect } from "react"
import { useLocale } from "next-intl"
import { Globe } from "lucide-react"
import { routing } from "@/i18n/routing"
import { FlagNL, FlagGB } from "@/components/flag-icons"

const languages = [
  { code: "nl", label: "Nederlands" },
  { code: "en", label: "English" },
] as const

const flags: Record<string, React.ReactNode> = {
  nl: <FlagNL size={18} />,
  en: <FlagGB size={18} />,
}

/** Naar dezelfde pagina in een andere taal (zelfde land): /nl-nl/x ↔ /en-nl/x. */
export function switchLocaleTo(newLocale: string) {
  const path = stripLocaleSegment(window.location.pathname)
  window.location.href = `/${localeSegment(newLocale)}${path === "/" ? "" : path}${window.location.search}`
}

/** Land en taal als twee regels, voor onderaan het mobiele menu. */
export function MobileRegionChoice() {
  const locale = useLocale()
  return (
    <div style={{ borderTop: "1px solid var(--arco-rule)", marginTop: 16, padding: "16px 20px 8px" }}>
      <p style={{ margin: "0 0 10px", fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "#a1a1a0" }}>
        {locale === "nl" ? "Land en taal" : "Country and language"}
      </p>
      <p className="text-sm" style={{ margin: "0 0 10px", color: "#1c1c1a", display: "flex", alignItems: "center", gap: 8 }}>
        <Globe size={14} /> {locale === "nl" ? "Nederland" : "Netherlands"}
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        {languages.map((lang) => (
          <button
            key={lang.code}
            type="button"
            onClick={() => { if (lang.code !== locale) switchLocaleTo(lang.code) }}
            className="filter-pill"
            data-active={lang.code === locale ? "true" : undefined}
            style={{ fontSize: 13 }}
          >
            {lang.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function LanguageSwitcher() {
  const locale = useLocale()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", handleClick)
    return () => document.removeEventListener("mousedown", handleClick)
  }, [])

  const switchLocale = (newLocale: string) => {
    // Use window.location.pathname for the real browser URL
    let path = window.location.pathname

    // Het pad zonder taalsegment, dan met het segment van de nieuwe taal (i18n/config.ts).
    path = stripLocaleSegment(path)

    window.location.href = `/${localeSegment(newLocale)}${path === "/" ? "" : path}`
  }

  const current = languages.find((l) => l.code === locale)
  const countryLabel = locale === "nl" ? "Nederland" : "Netherlands"

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="footer-lang text-sm font-normal flex items-center gap-1.5"
        style={{
          padding: "4px 8px",
          borderRadius: 3,
          border: "none",
          background: "none",
          cursor: "pointer",
        }}
      >
        <Globe size={14} />
        {/* Land · taal, zoals het adres (/nl-nl, /en-nl). Nu alleen
            Nederland; een nieuw land komt erbij zodra het live gaat. */}
        {countryLabel} · {current?.label}
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            bottom: "100%",
            right: 0,
            marginBottom: 4,
            background: "#232321",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 6,
            padding: "4px 0",
            minWidth: 180,
            zIndex: 50,
          }}
        >
          <div style={{ padding: "8px 14px 4px", fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(255,255,255,0.35)" }}>
            {locale === "nl" ? "Land" : "Country"}
          </div>
          <div className="text-sm" style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 14px", color: "rgba(255,255,255,0.8)", background: "rgba(255,255,255,0.06)" }}>
            {flags.nl}
            {countryLabel}
          </div>
          <div style={{ padding: "10px 14px 4px", fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(255,255,255,0.35)", borderTop: "1px solid rgba(255,255,255,0.08)", marginTop: 4 }}>
            {locale === "nl" ? "Taal" : "Language"}
          </div>
          {languages.map((lang) => (
            <button
              key={lang.code}
              type="button"
              onClick={() => switchLocale(lang.code)}
              className="text-sm transition-colors"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                width: "100%",
                textAlign: "left",
                padding: "8px 14px",
                border: "none",
                background: lang.code === locale ? "rgba(255,255,255,0.06)" : "none",
                color: lang.code === locale ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.45)",
                cursor: "pointer",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.08)")}
              onMouseLeave={(e) =>
                (e.currentTarget.style.background =
                  lang.code === locale ? "rgba(255,255,255,0.06)" : "transparent")
              }
            >
              {flags[lang.code]}
              {lang.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
