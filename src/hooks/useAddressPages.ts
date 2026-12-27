import { useCallback, useEffect, useState } from 'react'
import { getCompaniesAtAddress } from '../services/api'
import type { Entity } from '../types'

/** Pages of the companies at one address, the list growing by "show more":
 *  `address` as the company states it, `selfId` the company itself, which is
 *  never listed (the endpoint names everyone at the door), `firstPage` how
 *  many the first request asks for.
 *
 *  One list for one company: the component that uses it is given a React `key`
 *  of the two, so the next company starts with nothing, and an answer that
 *  comes late belongs to a list no longer on screen. Without it the rows of
 *  the address before stood in the next one's list (backend findings item
 *  414). */
export function useAddressPages(address: string, selfId: string, firstPage: number) {
  const [rows, setRows] = useState<Entity[]>([])
  const [count, setCount] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [offset, setOffset] = useState(0)            // where the next page starts on the server
  const load = useCallback(async (from: number) => {
    setBusy(true)
    try {
      // the first page may be short, the next ones are full
      const { data } = from === 0 ? await getCompaniesAtAddress(address, from, firstPage)
        : await getCompaniesAtAddress(address, from)
      setRows(prev => {
        const seen = new Set(prev.map(e => e.id))
        return [...prev, ...data.entities.filter(e => e.id !== selfId && !seen.has(e.id))]
      })
      setCount(data.count - 1)                       // without the company itself
      setOffset(from + data.entities.length)
    } catch { /* the rows shown stay; the button stays to try again */ }
    finally { setBusy(false) }
  }, [address, selfId, firstPage])
  useEffect(() => { void load(0) }, [load])
  return { rows, count, busy, more: () => load(offset) }
}
