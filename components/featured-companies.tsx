"use client"

import { LogoFill } from "@/components/brand/brand-logo"
import Image from "next/image"
import { Link } from "@/i18n/navigation"
import { useEdition, useHomeTranslations } from "@/hooks/use-edition"

export interface FeaturedCompany {
  id: string
  name: string
  title: string
  location: string
  image: string
  logoUrl?: string | null
  href: string
}

interface FeaturedCompaniesProps {
  companies: FeaturedCompany[]
}

export function FeaturedCompanies({ companies }: FeaturedCompaniesProps) {
  const t = useHomeTranslations()
  const edition = useEdition()
  if (companies.length === 0) {
    return null
  }

  // Weer gewoon py-16 — zie de notitie in recent-projects. De bovenkant
  // was gehalveerd om deze sectie aan Uitgelichte projecten te koppelen;
  // sinds Hoe Arco werkt ertussen staat was die halve bovenmarge een
  // wees, en nam deze overgang 96px waar alle andere er 128 nemen.
  return (
    <section className="py-16 max-md:py-10 bg-white">
      <div className="wrap">
        <div className="section-header">
          <h2 className="arco-section-title">{t("featured_architects")}</h2>
          {/* Arco Public: alle bedrijven, niet alleen architecten. */}
          <Link href={edition === "public" ? "/professionals" : "/professionals?services=architect"} className="view-all-link">
            <span className="arco-text-link-label">{t("view_all_architects")}</span>
            <span aria-hidden>→</span>
          </Link>
        </div>

        <div className="discover-grid">
          {companies.map((company) => {
            const city = company.location?.split(",")[0]?.trim() || null
            const subtitle = [company.title, city].filter(Boolean).join(" · ")

            return (
              <Link
                key={company.id}
                href={company.href}
                className="discover-card"
              >
                {/* Image */}
                <div className="discover-card-image-wrap">
                  <div className="discover-card-image-layer">
                    {company.image ? (
                      // CLS fix: explicit dimensions, see projects-grid.tsx note.
                      <img
                        src={company.image}
                        alt={company.name}
                        width={600}
                        height={450}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div style={{ width: "100%", height: "100%", background: "#f0f0ee" }} />
                    )}
                  </div>
                </div>

                {/* Text — logo + name + subtitle */}
                <div className="pro-card-info">
                  {company.logoUrl ? (
                    <span className="pro-card-logo pro-card-logo-disc"><LogoFill src={company.logoUrl} /></span>
                  ) : (
                    <div className="pro-card-logo pro-card-logo-placeholder">
                      {company.name.charAt(0).toUpperCase()}
                    </div>
                  )}

                  <div>
                    <h3 className="discover-card-title">{company.name}</h3>
                    {subtitle && <p className="discover-card-sub">{subtitle}</p>}
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      </div>
    </section>
  )
}
