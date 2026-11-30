"use client"

import { useCallback } from "react"
import { useTranslations } from "next-intl"

import { usePathname } from "@/i18n/navigation"
import { editionOfPath, type Edition } from "@/lib/edition"

/** De editie van de huidige pagina (lib/edition). */
export function useEdition(): Edition {
  return editionOfPath(usePathname())
}

/**
 * De teksten van de homepagesecties (namespace "home"), met in Arco Public
 * de eigen tekst uit "public_home" waar die bestaat. Zo hoeft public alleen
 * de zinnen te overschrijven die anders zijn.
 */
export function useHomeTranslations(): (key: string) => string {
  const edition = useEdition()
  const t = useTranslations("home") as unknown as ((key: string) => string)
  const tp = useTranslations("public_home") as unknown as ((key: string) => string) & { has: (key: string) => boolean }
  return useCallback(
    (key: string) => (edition === "public" && tp.has(key) ? tp(key) : t(key)),
    [edition, t, tp],
  )
}
