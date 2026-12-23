/** A reference we are willing to turn into a link.
 *
 *  http(s) only, and no scheme-guessing: prepending `https://` to a register's
 *  free text would fabricate a destination we were never given. Anything else —
 *  `javascript:`, a bare `www.…`, a sentence naming a filing — is still shown,
 *  as text. */
export function safeHref(reference: string | null | undefined): string | null {
  if (!reference) return null
  try {
    const url = new URL(reference)
    return url.protocol === 'http:' || url.protocol === 'https:' ? reference : null
  } catch {
    return null
  }
}
