const WAITS = [5_000, 15_000, 45_000]

/** Ask for something a page shows without being told to (its numbers, its list of
 *  countries), and ask again a few times while no answer comes. A message would say
 *  nothing to the reader, who asked for nothing; but a page opened while the server
 *  started anew stayed without them until it was loaded again (backend findings
 *  item 448). Gives back what stops it, for the effect's cleanup. */
export function untilAnswered<T>(ask: () => Promise<{ data: T }>, keep: (data: T) => void): () => void {
  let live = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const attempt = (waits: number[]) => {
    ask().then(({ data }) => { if (live) keep(data) }, () => {
      if (live && waits.length > 0) timer = setTimeout(() => attempt(waits.slice(1)), waits[0])
    })
  }
  attempt(WAITS)
  return () => { live = false; clearTimeout(timer) }
}
