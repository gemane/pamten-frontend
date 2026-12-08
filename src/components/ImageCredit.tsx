/** A node's image, fetched through our own API, and the credit its licence
 *  asks for.
 *
 *  The panel used to load a person's photo from Wikipedia and a company's
 *  logo from Wikimedia straight from the browser — the reader's address and
 *  what they looked at went to a third party on every open, and the image
 *  came without attribution. Now the backend resolves the file, checks its
 *  licence, caches it and serves bytes plus credit (`GET /media/{kind}/{id}`);
 *  the browser talks only to the API. A node the API has no licensed image
 *  for simply shows none.
 *
 *  The credit is visible, not a hover: "Photo: Jane Doe · CC BY-SA 4.0 ·
 *  Wikimedia Commons", author and licence linked to the Commons file page
 *  and the licence text, which is what "attribution reasonable to the
 *  medium" means for a 72-pixel portrait. */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getMediaImage, mediaFileUrl, type MediaImage, type MediaKind } from '../services/api'

export interface NodeImage { src: string; large?: string; credit: MediaImage }

export function useMediaImage(kind: MediaKind, id: string | undefined): NodeImage | null {
  const [image, setImage] = useState<NodeImage | null>(null)
  useEffect(() => {
    setImage(null)
    if (!id) return
    let live = true
    Promise.resolve()
      .then(() => getMediaImage(kind, id))
      .then(r => {
        if (live && r?.data) setImage({
          src: mediaFileUrl(r.data.url),
          large: r.data.large_url ? mediaFileUrl(r.data.large_url) : undefined,
          credit: r.data,
        })
      })
      .catch(() => { /* no licensed image, or the source is down: no image */ })
    return () => { live = false }
  }, [kind, id])
  return image
}

/** The longest author line the caption shows; the rest is behind the link. */
export const AUTHOR_MAX = 48

/** An author field as the caption shows it. Commons' field is free text and
 *  some uploaders paste whole addresses into it (Investor AB's logo: two
 *  80-character links to the artwork), which filled four lines under a
 *  small logo. An address is shown as its site, and a line still too long
 *  ends in "…"; the full text stays on the linked file page and in the
 *  link's tooltip. */
export function shortAuthor(author: string): string {
  const text = author
    // a bracket or full stop closing the sentence is not part of the address
    .replace(/https?:\/\/[^\s<>"]+?(?=[).,;]*(?:[\s<>"]|$))/gi, url => {
      try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
    })
    .replace(/\s+/g, ' ').trim()
  return text.length > AUTHOR_MAX ? `${text.slice(0, AUTHOR_MAX - 1).trimEnd()}…` : text
}

interface CreditPart { text: string; href: string; title?: string }

/** The caption parts in order: who, under what, from where. A public-domain
 *  file with no author named reads "Public domain · Wikimedia Commons". */
export function creditParts(credit: MediaImage): CreditPart[] {
  const parts: CreditPart[] = []
  if (credit.author) {
    const text = shortAuthor(credit.author)
    parts.push({ text, href: credit.file_page, ...(text !== credit.author ? { title: credit.author } : {}) })
  }
  parts.push({ text: credit.license, href: credit.license_url || credit.file_page })
  parts.push({ text: credit.source, href: credit.file_page })
  return parts
}

export default function ImageCredit({ credit, kind }: { credit: MediaImage; kind: MediaKind }) {
  const { t } = useTranslation()
  const label = t(kind === 'person' ? 'panel.photoCredit' : 'panel.logoCredit')
  return (
    <div className="panel-image-credit" data-testid="image-credit">
      {label}:{' '}
      {creditParts(credit).map((p, i) => (
        <span key={i}>
          {i > 0 && ' · '}
          <a href={p.href} title={p.title} target="_blank" rel="noreferrer">{p.text}</a>
        </span>
      ))}
    </div>
  )
}
