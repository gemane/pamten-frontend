import { countryName } from './isoCountries'
import type { EnsureResult, FullProfile } from '../types'

type T = (key: string, opts?: Record<string, unknown>) => string

/** Why the server did not ask the sources for a search, as a sentence — null when it
 *  did ask them. "Nothing found" may be said of a search that was made, and of no other:
 *  "Barclays" has one company, that was updated the same day, and the page said that the
 *  sources knew nothing of it (backend findings item 464). */
export function whyNotAsked(t: T, data: EnsureResult, query: string,
                            country: string | undefined, language: string): string | null {
  if (data.scraped) return null
  switch (data.reason) {
    case 'cooldown': {
      // Without a profile the company is one the server shows to nobody: no word about it.
      const name = (data.profile as FullProfile | null)?.entity?.name
      return name ? t('toast.scrapeCooldown', { name }) : null
    }
    case 'recently_missed':
      return country
        ? t('toast.scrapeAlreadyMissedIn', { query, country: countryName(country, language) })
        : t('toast.scrapeAlreadyMissed', { query })
    case 'busy':        return t('toast.scrapeBusy', { query })
    case 'in_progress': return t('toast.scrapeInProgress', { query })
    case 'disabled':    return t('toast.scrapeDisabled', { query })
    default:            return null
  }
}
