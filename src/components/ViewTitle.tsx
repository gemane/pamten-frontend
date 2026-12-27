import type { ReactNode } from 'react'

/** The title of a view that shows none (settings, a timeline, the list of the map's
 *  countries), for a screen reader only. Every view has exactly one level-1 heading:
 *  this one, or the title it shows (docs/development.md, "Headings and landmarks"). */
export default function ViewTitle({ children }: { children: ReactNode }) {
  return <h1 className="visually-hidden">{children}</h1>
}
