"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { useLocale } from "next-intl"
import { toast } from "sonner"

import { setSectorAction } from "@/app/admin/categories/actions"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SECTORS, SECTOR_DOT, SECTOR_LABEL, type Sector } from "@/lib/sector"
import { cn } from "@/lib/utils"

/**
 * De sector van een projecttype of ruimte in /admin/categories, als
 * dropdown zoals de Stippen-kolom bij producten. Bewaart zelf en ververst.
 */
export function SectorCell({ kind, id, value }: { kind: "category" | "space"; id: string; value: Sector }) {
  const nl = useLocale() === "nl"
  const router = useRouter()
  const [current, setCurrent] = useState<Sector>(value)
  const [pending, start] = useTransition()
  const save = (next: Sector) => {
    if (next === current) return
    const previous = current
    setCurrent(next)
    start(async () => {
      const res = await setSectorAction({ kind, id, sector: next })
      if (!res.success) { setCurrent(previous); toast.error(res.error?.message ?? "Could not save the sector"); return }
      router.refresh()
    })
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="arco-table-status hover:opacity-70 transition-opacity cursor-pointer" disabled={pending} onClick={(e) => e.stopPropagation()}>
          <span className={cn("arco-table-status-dot", SECTOR_DOT[current])} />
          <span>{SECTOR_LABEL[current][nl ? "nl" : "en"]}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[140px]" onClick={(e) => e.stopPropagation()}>
        {SECTORS.map((s) => (
          <DropdownMenuItem key={s} className={cn("text-xs cursor-pointer flex items-center gap-1.5", s === current && "font-semibold bg-[#f5f5f4]")} onClick={() => save(s)}>
            <span className={cn("arco-table-status-dot", SECTOR_DOT[s])} />
            {SECTOR_LABEL[s][nl ? "nl" : "en"]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Pillen boven een tabel: alles, alleen wonen of alleen public ("beide" valt onder allebei). */
export function SectorFilter({ value, onChange }: { value: "residential" | "public" | null; onChange: (v: "residential" | "public" | null) => void }) {
  const nl = useLocale() === "nl"
  return (
    <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
      {(["residential", "public"] as const).map((s) => (
        <button key={s} type="button" className="filter-pill" data-active={value === s ? "true" : undefined} onClick={() => onChange(value === s ? null : s)} style={{ fontSize: 13 }}>
          {SECTOR_LABEL[s][nl ? "nl" : "en"]}
        </button>
      ))}
    </div>
  )
}
export const matchesSector = (sector: Sector, filter: "residential" | "public" | null) => filter === null || sector === filter || sector === "both"
