import { useCallback, useEffect, useMemo, useState } from 'react'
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
 *  item 414).
 *
 *  A question that got no answer is remembered too: `failed` says that the one
 *  on screen has none, `retry` asks it once more. Before, the panel went on
 *  "loading", and the map said there were no companies yet (item 421). */
export function useMapData(open: boolean, basis: MapBasis, selected: string | null) {
  const [counts, setCounts] = useState<Partial<Record<Reading, CountryEntityGroup[]>>>({})
  const [lists,  setLists]  = useState<Record<string, Entity[]>>({})
  const [unanswered, setUnanswered] = useState<Record<string, boolean>>({})
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(a => a + 1), [])

  const ask = useCallback(<T,>(question: string, request: Promise<{ data: T }>, keep: (data: T) => void) => {
    setUnanswered(u => ({ ...u, [question]: false }))
    request.then(({ data }) => keep(data)).catch(() => setUnanswered(u => ({ ...u, [question]: true })))
  }, [])

  // Asked once a visit; an empty answer, or none, is asked for again when the
  // tab is opened the next time.
  const counted = !!counts[basis]?.length
  useEffect(() => {
    if (!open || counted) return
    ask(basis, getEntitiesByCountry(basis), data => setCounts(c => ({ ...c, [basis]: data })))
  }, [open, basis, counted, attempt, ask])

  // Only under the registration basis: a subdivision is where a company is
  // registered, so it says nothing about where it is run. Failure is silent —
  // the breakdown is an extra, and the map is fine without it.
  const subdivided = !!counts.subdivision?.length
  useEffect(() => {
    if (!open || basis !== 'jurisdiction' || subdivided) return
    getEntitiesBySubdivision()
      .then(({ data }) => setCounts(c => ({ ...c, subdivision: data.filter(d => d.country) })))
      .catch(() => {})
  }, [open, basis, subdivided, attempt])

  // The unplaced companies' group has no country; it is selected by a sentinel,
  // because null already means "nothing selected".
  const reading: Reading = selected && isSubdivision(selected) ? 'subdivision' : basis
  const wanted = selected && `${reading}|${selected}`
  const listed = !wanted || wanted in lists
  useEffect(() => {
    if (!selected || !wanted || listed) return
    ask(wanted, reading === 'subdivision' ? getSubdivisionEntities(selected)
      : selected === NO_COUNTRY ? getEntitiesWithoutCountry(reading)
        : getCountryEntities(selected, reading), data => setLists(l => ({ ...l, [wanted]: data })))
  }, [selected, reading, wanted, listed, attempt, ask])

  const [countryData, subdivisionData] = useMemo(() => {
    const withLists = (r: Reading) => (counts[r] ?? NONE).map(d => {
      const entities = lists[`${r}|${d.country ?? NO_COUNTRY}`]
      return entities ? { ...d, entities } : d
    })
    return [withLists(basis), basis === 'jurisdiction' ? withLists('subdivision') : NONE]
  }, [counts, lists, basis])

  const failed = !!unanswered[basis] || !!(wanted && unanswered[wanted])
  return { countryData, subdivisionData, loading: open && !counts[basis] && !unanswered[basis], failed, retry }
}
