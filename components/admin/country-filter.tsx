"use client"

import { Fragment, useMemo } from "react"

import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { continentOf } from "@/lib/countries"

/**
 * De kop van een groep in een filtermenu (werelddeel, hoofdcategorie,
 * dienstgroep): de naam links uitgelijnd met "Clear selection", het aantal
 * rechts en het vinkje helemaal achteraan (zoals elke checkbox-rij in
 * components/ui/dropdown-menu).
 */
export const FILTER_GROUP_ROW = "text-xs font-medium"
/** Een rij onder een groepskop: ingesprongen. */
export const FILTER_CHILD_ROW = "text-xs pl-6 text-[#6b6b68]"

/** Landen waarvoor geen land bekend is. */
export const NO_COUNTRY = "—"

/**
 * Landenfilter voor de admintabellen (brands, companies, projects): landen
 * gegroepeerd per werelddeel, met aantallen. Een werelddeel aanvinken kiest
 * al zijn landen. `counts`: [land (Engelse naam) of NO_COUNTRY, aantal].
 */
export function CountryFilter({ counts, value, onChange, contentClassName = "" }: {
  counts: Array<[string, number]>
  value: string[]
  onChange: (next: string[]) => void
  contentClassName?: string
}) {
  const groups = useMemo(() => {
    const byContinent = new Map<string, Array<[string, number]>>()
    for (const [country, n] of counts) {
      if (country === NO_COUNTRY) continue
      const continent = continentOf(country)
      byContinent.set(continent, [...(byContinent.get(continent) ?? []), [country, n]])
    }
    return Array.from(byContinent.entries())
      .map(([continent, countries]) => ({
        continent,
        countries: countries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
        total: countries.reduce((sum, [, n]) => sum + n, 0),
      }))
      // Op aantal; "Other" altijd achteraan.
      .sort((a, b) => (a.continent === "Other" ? 1 : b.continent === "Other" ? -1 : b.total - a.total))
  }, [counts])
  const none = counts.find(([c]) => c === NO_COUNTRY)
  const toggle = (c: string) => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c])
  const label = value.length === 0 ? "All countries" : value.length === 1 ? (value[0] === NO_COUNTRY ? "No country" : value[0]) : `${value.length} countries`

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`w-[140px] h-9 px-3 text-xs border rounded-[3px] transition-colors flex items-center justify-between gap-2 shrink-0 ${value.length > 0 ? "border-[#1c1c1a] bg-[#fafaf9]" : "border-[#e5e5e4] bg-white hover:border-[#a1a1a0]"}`}
        >
          <span className={`truncate ${value.length === 0 ? "text-[#6b6b68]" : ""}`}>{label}</span>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-[#a1a1a0]"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={`min-w-[240px] max-h-[420px] overflow-y-auto z-[120] ${contentClassName}`}>
        <DropdownMenuItem onClick={(e) => { e.preventDefault(); if (value.length > 0) onChange([]) }} className="text-xs">
          Clear selection
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {groups.map(({ continent, countries, total }, gi) => {
          const names = countries.map(([c]) => c)
          const selected = names.filter((c) => value.includes(c)).length
          const checked: boolean | "indeterminate" = selected === 0 ? false : selected === names.length ? true : "indeterminate"
          return (
            <Fragment key={continent}>
              {gi > 0 && <DropdownMenuSeparator />}
              <DropdownMenuCheckboxItem
                checked={checked}
                onCheckedChange={(next) => onChange(next === true ? Array.from(new Set([...value, ...names])) : value.filter((c) => !names.includes(c)))}
                onSelect={(e) => e.preventDefault()}
                className={FILTER_GROUP_ROW}
              >
                <span className="flex-1">{continent}</span>
                <span className="ml-3 tabular-nums text-[#a1a1a0] font-normal">{total}</span>
              </DropdownMenuCheckboxItem>
              {countries.map(([c, n]) => (
                <DropdownMenuCheckboxItem key={c} checked={value.includes(c)} onCheckedChange={() => toggle(c)} onSelect={(e) => e.preventDefault()} className={FILTER_CHILD_ROW}>
                  <span className="flex-1">{c}</span>
                  <span className="ml-3 tabular-nums text-[#a1a1a0]">{n}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </Fragment>
          )
        })}
        {none && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={value.includes(NO_COUNTRY)} onCheckedChange={() => toggle(NO_COUNTRY)} onSelect={(e) => e.preventDefault()} className="text-xs text-[#6b6b68]">
              <span className="flex-1">No country</span>
              <span className="ml-3 tabular-nums text-[#a1a1a0]">{none[1]}</span>
            </DropdownMenuCheckboxItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
