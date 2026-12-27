import { useEffect, useMemo, useState } from 'react'
import { getCountryEntities, getEntitiesByCountry, getEntitiesBySubdivision, getEntitiesWithoutCountry,
         getSubdivisionEntities } from '../services/api'
import type { CountryEntityGroup, Entity } from '../types'
import { isSubdivision } from '../utils/isoSubdivisions'
import { NO_COUNTRY, type MapBasis } from '../utils/mapBasis'

/** What a list or a number was counted by: one of the map's two readings of
 *  "country", or the subdivision (US-DE, CA-ON), which is a key space of its
 *  own: 'US-DE' is no country, and MapView would try to colour it. */
type Reading = MapBasis | 'subdivision'

const NONE: CountryEntityGroup[] = []

/** What the map tab shows of the whole graph: how many companies each country
 *  has, and the companies of the selected one, fetched when it is selected.
 *
 *  Every answer is kept under the question it answers, and what is on screen is
 *  looked up there. So none can stand under another question, however late or
 *  early it comes: the numbers by headquarters under "Registered" after two
 *  quick clicks, or the companies of a linked country, which came before the
 *  numbers and were lost — its panel then loaded for ever (backend findings
 *  item 414). */
export function useMapData(open: boolean, basis: MapBasis, selected: string | null) {
  const [counts, setCounts] = useState<Partial<Record<Reading, CountryEntityGroup[]>>>({})
  const [lists,  setLists]  = useState<Record<string, Entity[]>>({})

  // Asked once a visit; an empty answer (the server was not there) is asked
  // for again when the tab is opened the next time.
  const counted = !!counts[basis]?.length
  useEffect(() => {
    if (!open || counted) return
    getEntitiesByCountry(basis)
      .then(({ data }) => setCounts(c => ({ ...c, [basis]: data })))
      .catch(() => setCounts(c => ({ ...c, [basis]: c[basis] ?? [] })))
  }, [open, basis, counted])

  // Only under the registration basis: a subdivision is where a company is
  // registered, so it says nothing about where it is run. Failure is silent —
  // the breakdown is an extra, and the map is fine without it.
  const subdivided = !!counts.subdivision?.length
  useEffect(() => {
    if (!open || basis !== 'jurisdiction' || subdivided) return
    getEntitiesBySubdivision()
      .then(({ data }) => setCounts(c => ({ ...c, subdivision: data.filter(d => d.country) })))
      .catch(() => {})
  }, [open, basis, subdivided])

  // The unplaced companies' group has no country; it is selected by a sentinel,
  // because null already means "nothing selected".
  const reading: Reading = selected && isSubdivision(selected) ? 'subdivision' : basis
  const wanted = selected && `${reading}|${selected}`
  const listed = !wanted || wanted in lists
  useEffect(() => {
    if (!selected || !wanted || listed) return
    const asked = reading === 'subdivision' ? getSubdivisionEntities(selected)
      : selected === NO_COUNTRY ? getEntitiesWithoutCountry(reading)
        : getCountryEntities(selected, reading)
    asked.then(({ data }) => setLists(l => ({ ...l, [wanted]: data }))).catch(() => {})
  }, [selected, reading, wanted, listed])

  const [countryData, subdivisionData] = useMemo(() => {
    const withLists = (r: Reading) => (counts[r] ?? NONE).map(d => {
      const entities = lists[`${r}|${d.country ?? NO_COUNTRY}`]
      return entities ? { ...d, entities } : d
    })
    return [withLists(basis), basis === 'jurisdiction' ? withLists('subdivision') : NONE]
  }, [counts, lists, basis])

  return { countryData, subdivisionData, loading: open && !counts[basis] }
}
