import { useEffect, useRef, useState } from 'react'

/** The answer a panel stands on, by what it was asked for: the `subject` (a company, a
 *  person) and the `question` about it (the day, the reading). `again` asks the same once
 *  more when it changes (refreshed sources).
 *
 *  - Another subject starts with nothing: `loading` until its answer is there.
 *  - Another question leaves the answer before on show until its own is there. When none
 *    comes, the one before is hidden, its numbers are not the ones chosen: `failed` says so
 *    and `retry` asks once more (backend findings item 448). Hidden, not dropped: the
 *    switch may go back to it.
 *  - The same asked again and not answered changes nothing. */
export function useAnswer<A>(subject: string | null, question: string, again: string, ask: () => Promise<A>) {
  const key = `${subject}|${question}`
  const [kept, setKept] = useState<{ subject: string | null; answer: A } | null>(null)
  const keptFor = useRef<string | null>(null)
  const [unanswered, setUnanswered] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (subject === null) return
    let live = true
    ask().then(answer => {
      if (!live) return
      keptFor.current = key
      setKept({ subject, answer })
      setUnanswered(null)
    }).catch(() => { if (live && keptFor.current !== key) setUnanswered(key) })
    return () => { live = false }
  }, [subject, key, again, attempt]) // eslint-disable-line react-hooks/exhaustive-deps -- `ask` is new in every render; what it depends on is in the three names

  const failed = unanswered === key
  const answer = !failed && kept?.subject === subject ? kept.answer : null
  const retry = () => {
    keptFor.current = null
    setKept(null)
    setUnanswered(null)
    setAttempt(a => a + 1)
  }
  return { answer, failed, loading: subject !== null && !failed && answer === null, retry }
}
