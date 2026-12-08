/** The browser tab's title for a view.
 *
 *  It was "Owlgraph – Corporate Ownership Map" on every page, so the browser's
 *  Back menu and its history listed the same line for each company visited and
 *  nobody could tell which entry led where. The title names what is on
 *  screen, most specific first: the company or person in the centre of the
 *  graph (or picked on the map), else the map's country, else the tab. */
export const SITE = 'Owlgraph'
export const HOME_TITLE = 'Owlgraph – Corporate Ownership Map'

export interface TitleParts {
  /** The graph's centre, or the node picked on the map. */
  name?: string | null
  /** The map's country, in the reader's language. */
  country?: string | null
  /** The tab's own label, for a tab that shows neither ("Data", "Settings"). */
  tab?: string | null
}

export function pageTitle({ name, country, tab }: TitleParts): string {
  const what = [name, country, tab].map(s => s?.replace(/\s+/g, ' ').trim()).find(Boolean)
  return what ? `${what} – ${SITE}` : HOME_TITLE
}
