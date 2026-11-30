"use client"

import { useState, type ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import { Link, usePathname } from "@/i18n/navigation"
import Image from "next/image"
import { useTranslations } from "next-intl"
import { LanguageSwitcher } from "@/components/language-switcher"
import { useAuth } from "@/contexts/auth-context"
import { ArcoPublicLockup } from "@/components/brand/arco-public-wordmark"
import { editionOfPath, PUBLIC_HOME, PUBLIC_PROJECTS } from "@/lib/edition"

/**
 * Een kolom in de footer. Op desktop een kop met de links eronder; op een
 * telefoon een uitklapbare rij met een pijltje (zoals JamesEdition), zodat
 * de footer kort blijft.
 */
function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="footer-col" data-open={open}>
      <button type="button" className="footer-col-toggle arco-eyebrow footer-heading" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{title}</span>
        <ChevronDown size={18} className="footer-col-chevron" aria-hidden />
      </button>
      <div className="footer-col-links">{children}</div>
    </div>
  )
}

/**
 * Wissel tussen de twee edities: Arco (wonen) en Arco Public. Staat naast
 * de taal, want het is dezelfde soort keuze: welke versie van de site.
 * Voorlopig alleen voor admins, zolang /public niet open is.
 */
function EditionSwitch() {
  const isPublic = editionOfPath(usePathname()) === "public"
  const item = (active: boolean) => (active ? "footer-edition active" : "footer-edition")
  return (
    <nav aria-label="Arco edition" className="footer-edition-switch">
      <Link href="/" className={item(!isPublic)} aria-current={!isPublic ? "page" : undefined}>Arco</Link>
      <span aria-hidden className="footer-edition-sep">·</span>
      <Link href={PUBLIC_HOME} className={item(isPublic)} aria-current={isPublic ? "page" : undefined}>Arco Public</Link>
    </nav>
  )
}

export function Footer() {
  const t = useTranslations("footer")
  const tn = useTranslations("nav")
  // Photography landing and brands are admin-only for now — same
  // user_types check the header uses for its admin-only nav items.
  const { profile } = useAuth()
  const hasAdminRole = (profile?.user_types as string[] | null)?.includes("admin") ?? false
  // Arco Public (lib/edition): eigen logo, pay-off en projectenlink.
  const isPublic = editionOfPath(usePathname()) === "public"
  const tp = useTranslations("public_home")

  return (
    <>
      <style jsx global>{`
        .footer-top-grid { display: grid; grid-template-columns: 1.2fr 1.8fr; gap: 40px; padding-bottom: 40px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); margin-bottom: 28px; }
        .footer-links-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 48px; }
        .footer-col { display: flex; flex-direction: column; gap: 8px; }
        .footer-col-links { display: flex; flex-direction: column; gap: 8px; }
        /* Desktop: de kop is gewoon een kop. */
        .footer-col-toggle { display: flex; align-items: center; justify-content: space-between; margin: 0 0 6px; padding: 0; background: none; border: 0; text-align: left; cursor: default; }
        .footer-col-chevron { display: none; }
        .footer-bottom-flex { display: flex; justify-content: space-between; align-items: center; }
        .footer-bottom-right { display: flex; align-items: center; gap: 20px; }
        .footer-edition-switch { display: flex; align-items: center; gap: 8px; font-size: 14px; line-height: 1.5; }
        .footer-edition { color: #888886; text-decoration: none; transition: color 0.15s ease; }
        .footer-edition:hover { color: #FAFAF9; }
        .footer-edition.active { color: #FAFAF9; }
        .footer-edition-sep { color: #5a5a58; }
        @media (max-width: 768px) {
          /* De laatste kolom (Bedrijf) heeft zelf al een lijn eronder: de
             lijn van het blok zou er een tweede onder zetten. */
          .footer-top-grid { grid-template-columns: 1fr !important; gap: 32px !important; border-bottom: none; padding-bottom: 0; }
          /* Telefoon: elke kolom een uitklapbare rij met een lijn eronder. */
          .footer-links-grid { grid-template-columns: 1fr !important; gap: 0 !important; }
          .footer-col { gap: 0; border-bottom: 1px solid rgba(255, 255, 255, 0.12); }
          .footer-col-toggle { width: 100%; box-sizing: border-box; padding: 20px 0; margin: 0; cursor: pointer; }
          .footer-col-chevron { display: block; color: rgba(255, 255, 255, 0.85); transition: transform 0.2s; }
          .footer-col[data-open="true"] .footer-col-chevron { transform: rotate(180deg); }
          .footer-col-links { display: none; padding-bottom: 20px; gap: 12px; }
          .footer-col[data-open="true"] .footer-col-links { display: flex; }
          .footer-bottom-flex { gap: 12px; }
          /* Met de editiewissel: wissel en taal boven, copyright eronder. */
          .footer-bottom-flex.has-edition { flex-direction: column-reverse; align-items: flex-start; }
          .footer-bottom-flex.has-edition .footer-bottom-right { width: 100%; justify-content: space-between; }
        }

      `}</style>

      <footer className="bg-[#161614] text-white/50 py-12 pb-8">
        <div className="wrap">

          <div className="footer-top-grid">
            <div>
              <div className="mb-5">
                {isPublic ? (
                  <Link href={PUBLIC_HOME} aria-label="Arco Public">
                    <ArcoPublicLockup height={48 * 50 / 180} logoSrc="/images/arco-logo-white.svg" color="#888886" />
                  </Link>
                ) : (
                  <Image src="/images/arco-logo-white.svg" alt="Arco" width={48} height={17} className="h-auto w-[48px]" />
                )}
              </div>
              <p className="footer-meta max-w-[220px] leading-relaxed">
                {isPublic ? tp("footer_tagline") : t("tagline")}
              </p>
            </div>

            <div className="footer-links-grid">
              <FooterColumn title={t("discover")}>
                <Link href={isPublic ? PUBLIC_PROJECTS : "/projects"} className="footer-link">{tn("projects")}</Link>
                <Link href="/professionals" className="footer-link">{tn("professionals")}</Link>
                {/* Producten, merken en showrooms: alleen voor admins zolang
                    de productlaag niet publiek is. */}
                {hasAdminRole && (
                  <>
                    <Link href="/products" className="footer-link">{tn("products")}</Link>
                    <Link href="/brands" className="footer-link">{tn("admin_brands")}</Link>
                    <Link href="/showrooms" className="footer-link">{tn("showrooms")}</Link>
                  </>
                )}
              </FooterColumn>

              <FooterColumn title={t("businesses")}>
                <Link href="/businesses/architects" className="footer-link">{tn("for_architects")}</Link>
                <Link href="/businesses/professionals" className="footer-link">{tn("for_professionals")}</Link>
                {hasAdminRole && (
                  <Link href="/businesses/photography" className="footer-link">{tn("photography")}</Link>
                )}
                <Link href="/pricing" className="footer-link">{tn("pricing")}</Link>
              </FooterColumn>

              <FooterColumn title={t("company")}>
                <Link href="/about" className="footer-link">{t("about")}</Link>
                <Link href="/help-center" className="footer-link">{t("help_faq")}</Link>
                <Link href="/privacy" className="footer-link">{t("privacy")}</Link>
                <Link href="/terms" className="footer-link">{t("terms")}</Link>
              </FooterColumn>
            </div>
          </div>

          <div className={hasAdminRole ? "footer-bottom-flex has-edition" : "footer-bottom-flex"}>
            <span className="footer-meta">
              {t("copyright", { year: new Date().getFullYear() })}
            </span>
            <div className="footer-bottom-right">
              {hasAdminRole && <EditionSwitch />}
              <LanguageSwitcher />
            </div>
          </div>

        </div>
      </footer>
    </>
  )
}
