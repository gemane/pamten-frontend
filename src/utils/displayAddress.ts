/**
 * Which version of a company's address to show first: the one in the script it
 * is registered in, or the one in Latin letters.
 *
 * Baidu's head office is registered as 北京市海淀区上地十街10号百度大厦A座, and
 * GLEIF keeps "Baidu Campus, No. 10, Shangdi 10th Street, …" beside it. The
 * rule is the one for a company's name (utils/displayName): a reader of the
 * script sees the original first, everybody else the version they can read, and
 * the other one stands beneath. Nothing is translated here: where the register
 * keeps no Latin version the original stands alone.
 *
 * The original stays the one to ask with (the companies at one address,
 * OpenStreetMap): it is what the address is known by.
 */
import { languageOf, otherScript, viewerScripts } from './displayName'

export interface DisplayAddress {
  primary: string
  /** the other version, shown beneath */
  secondary: string | null
}

/** The address in the viewer's order; null when there is none. The same rule
 *  serves a city on its own. */
export function displayAddress(
  own: string | null | undefined,
  latin: string | null | undefined,
  scripts = viewerScripts(),
): DisplayAddress | null {
  const text = own?.trim()
  if (!text) return null
  const script = otherScript(text)
  // "BEIJING" from one source beside another's "Beijing" is one city twice,
  // not two scripts.
  if (!script || !latin) return { primary: text, secondary: null }
  return scripts.has(script) ? { primary: text, secondary: latin } : { primary: latin, secondary: text }
}

/** What language an address is in (utils/displayName.languageOf). It ends in
 *  the country it lies in, which need not be the company's: a company of the
 *  Cayman Islands is run from Beijing. */
export const addressLanguage = (text: string): string | undefined =>
  languageOf(text, /, ([A-Z]{2})$/.exec(text)?.[1])
