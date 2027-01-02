/**
 * The exported PNG: the graph in a frame of its own background colour, with
 * a header band — the logo, the name and the subtitle on the left; the
 * company and the date on the right — and a footer band — a legend of what
 * the picture draws on the left; on the right what it leaves out (the
 * filters) and the link to the live graph. A picture pasted into a deck
 * then says what it shows, what it hides and where it came from: a graph
 * filtered to ≥ 5 % looked like the whole company.
 *
 * The frame and the header are laid out here, in numbers, and drawn through a
 * narrow slice of the canvas API — so the layout and the drawing calls can be
 * tested without a canvas (jsdom has none).
 */

/** Cytoscape renders the graph at this scale; the frame and the header follow. */
/** A size or weight token as a number: the canvas is set in the app's own type. */
const px = (name: string) => parseFloat(token(name))
const BOLD = px('font-weight-bold'), MEDIUM = px('font-weight-medium'), REGULAR = px('font-weight-regular')

export const EXPORT_SCALE = 2
/** The frame around the graph, CSS px (scaled on export). */
export const EXPORT_BORDER = 24
/** The brand as the sidebar shows it: the mark, a gap, the name over the
 *  subtitle — CSS px. */
export const BRAND_MARK = 44
export const BRAND_FONT = 28
export const BRAND_SUB_FONT = px('font-size-md')
export const BRAND_GAP = 10
export const BRAND_NAME = 'Owlgraph'
export const BRAND_SUBTITLE = 'Ownership Graph'
/** The company's name and the date, right-aligned — CSS px; a long name
 *  shrinks down to the minimum rather than running under the brand. */
export const TITLE_FONT = 20
export const TITLE_MIN_FONT = px('font-size-sm')
export const DATE_FONT = px('font-size-md')
/** The footer: the legend's swatches and labels, the filters, the link — CSS px. */
export const LEGEND_FONT = px('font-size-sm')
const LEGEND_SWATCH = 14
const LEGEND_LINE = 24
const LEGEND_ITEM_GAP = 18
const LEGEND_PAD = 6
export const FOOTER_FONT = px('font-size-md')
export const FOOTER_MIN_FONT = px('font-size-2xs')
/** Where the two rows of the band sit, as fractions of the mark's height. */
const ROW_1 = 0.35
const ROW_2 = 0.8
/** The wordmark's orange, as in the sidebar. */
export const BRAND_COLOR = token('warning')
/** The graph's background per theme (Graph.tsx's cy.png `bg`), and the text on it. */
export const EXPORT_BG: Record<'dark' | 'light', string> = { dark: token('page', 'dark'), light: token('page', 'light') }
export const EXPORT_TEXT: Record<'dark' | 'light', string> = { dark: token('text', 'dark'), light: token('text', 'light') }
export const EXPORT_MUTED: Record<'dark' | 'light', string> = { dark: token('text-muted', 'dark'), light: token('text-muted', 'light') }
/** The mark, where the export looks it up. */
export const LOGO_SRC = '/icons/logo-128.png'

import { BOX_KINDS, ENTITY_COLORS, ENTITY_SUBTYPES, boxLabel, typeLabelKey } from './entityColors'
import { token } from '../styles/tokens'
import type { Entity, GraphElement } from '../types'

type Rect = { x: number; y: number; w: number; h: number }

interface ExportLayout {
  width: number
  height: number
  /** The logo mark, square. */
  mark: Rect
  /** The name's left edge and vertical middle, and its font size; the
   *  subtitle under it. */
  name: { x: number; y: number; font: number }
  subtitle: { x: number; y: number; font: number }
  /** The company's name and the date: right edge, vertical middles, fonts. */
  title: { x: number; y: number; font: number; minFont: number }
  date: { x: number; y: number; font: number }
  /** Where the graph image goes: under the band, inside the frame. */
  graph: Rect
  /** The footer's two rows (vertical middles), its left edge for the legend,
   *  its right edge for the filters and the link, and the fonts. */
  footer: { x: number; right: number; y1: number; y2: number; font: number; minFont: number; legendFont: number }
}

/** Where everything goes, in export pixels, for a graph image of `graph`
 *  pixels (already at EXPORT_SCALE). The band is the mark's height plus the
 *  border above and below it. A graph narrower than the words around it
 *  (`least`, from `wordsNeed`) stands in the middle of a picture that wide. */
export function exportLayout(graph: { w: number; h: number }, scale = EXPORT_SCALE, least = 0): ExportLayout {
  const border = EXPORT_BORDER * scale
  const mark = BRAND_MARK * scale
  const band = border + mark + border
  const inner = Math.max(graph.w, Math.floor(least) + (least ? 1 : 0))   // whole pixels, never a hair too few
  const width = inner + 2 * border
  const textX = border + mark + BRAND_GAP * scale
  const footerTop = band + graph.h + border
  return {
    width,
    height: footerTop + mark + border,
    mark: { x: border, y: border, w: mark, h: mark },
    name: { x: textX, y: border + mark * ROW_1, font: BRAND_FONT * scale },
    subtitle: { x: textX, y: border + mark * ROW_2, font: BRAND_SUB_FONT * scale },
    title: { x: width - border, y: border + mark * ROW_1, font: TITLE_FONT * scale, minFont: TITLE_MIN_FONT * scale },
    date: { x: width - border, y: border + mark * ROW_2, font: DATE_FONT * scale },
    graph: { x: border + Math.round((inner - graph.w) / 2), y: band, w: graph.w, h: graph.h },
    footer: { x: border, right: width - border, y1: footerTop + mark * ROW_1, y2: footerTop + mark * ROW_2,
              font: FOOTER_FONT * scale, minFont: FOOTER_MIN_FONT * scale, legendFont: LEGEND_FONT * scale },
  }
}

/** The slice of CanvasRenderingContext2D the export draws with. */
export interface ExportContext {
  fillStyle: string | CanvasGradient | CanvasPattern
  strokeStyle: string | CanvasGradient | CanvasPattern
  lineWidth: number
  globalAlpha: number
  font: string
  textBaseline: CanvasTextBaseline
  textAlign: CanvasTextAlign
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): { width: number }
  drawImage(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void
  beginPath(): void
  arc(x: number, y: number, r: number, start: number, end: number): void
  moveTo(x: number, y: number): void
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void
  closePath(): void
  lineTo(x: number, y: number): void
  fill(): void
  stroke(): void
  setLineDash(segments: number[]): void
}

/** One entry of the legend: a node type (a square, a circle for a person, a
 *  diamond for a group) or a line kind (solid, dashed or dotted), as the graph
 *  draws it. */
export type LegendItem =
  | { kind: 'node'; label: string; fill: string; border: string; shape?: 'circle' | 'diamond' }
  | { kind: 'line'; label: string; color: string; dashed?: boolean; dotted?: boolean; opacity?: number }

export interface ExportText {
  /** The company at the centre. */
  title: string
  /** The date line: when it was exported, and "as of" when the graph is a past one. */
  date: string
  /** What the picture draws: the legend, only the kinds that are in it. */
  legend: LegendItem[]
  /** What the picture leaves out: the filters in force. */
  filters: string
  /** The live graph, for a reader of the picture. */
  link: string
  /** The app's font, so the header is set in the same face as on screen. */
  fontFamily: string
  theme: 'dark' | 'light'
}

const face = (text: ExportText, weight: number, size: number) => `${weight} ${size}px ${text.fontFamily}`

/** How wide a legend entry is, in the font that is set: its sample, a gap, its words. */
const entryWidth = (ctx: ExportContext, item: LegendItem, scale: number): number =>
  ((item.kind === 'node' ? LEGEND_SWATCH : LEGEND_LINE) + LEGEND_PAD) * scale + ctx.measureText(item.label).width

/** The room the words take inside the frame, in export pixels: `legend` is the
 *  narrowest block that holds every entry in its two rows, `all` what the header
 *  and the footer need side by side with the texts that shrink at their smallest.
 *  The graph of a company and its one holder is narrower than that: the link was
 *  written over the legend, and the entries beyond two were left out. */
export function wordsNeed(ctx: ExportContext, text: ExportText, scale = EXPORT_SCALE): { legend: number; all: number } {
  const width = (s: string, weight: number, size: number) => { ctx.font = face(text, weight, size * scale); return ctx.measureText(s).width }
  const gap = 2 * BRAND_GAP * scale
  const header = (BRAND_MARK + BRAND_GAP) * scale + Math.max(width(BRAND_NAME, BOLD, BRAND_FONT), width(BRAND_SUBTITLE, MEDIUM, BRAND_SUB_FONT))
    + gap + Math.max(width(text.title, BOLD, TITLE_MIN_FONT), width(text.date, MEDIUM, DATE_FONT))
  ctx.font = face(text, MEDIUM, LEGEND_FONT * scale)
  const entries = text.legend.map(item => entryWidth(ctx, item, scale))
  const row = (some: number[]) => some.reduce((sum, w) => sum + w + LEGEND_ITEM_GAP * scale, -LEGEND_ITEM_GAP * scale)
  const legend = entries.length ? Math.min(...entries.map((_, i) => Math.max(row(entries.slice(0, i + 1)), row(entries.slice(i + 1))))) : 0
  const right = Math.max(width(text.filters, MEDIUM, FOOTER_MIN_FONT), width(text.link, REGULAR, FOOTER_MIN_FONT))
  return { legend, all: Math.max(header, legend + (legend ? gap : 0) + right) }
}

/** Draw the frame, the header and the graph. */
export function drawExport(
  ctx: ExportContext, layout: ExportLayout,
  images: { graph: CanvasImageSource; logo: CanvasImageSource | null }, text: ExportText,
): void {
  const font = (weight: number, size: number) => face(text, weight, size)
  ctx.fillStyle = EXPORT_BG[text.theme]
  ctx.fillRect(0, 0, layout.width, layout.height)

  // the brand, left: without the mark the name starts where the mark would have
  const brandX = images.logo ? layout.name.x : layout.mark.x
  if (images.logo) ctx.drawImage(images.logo, layout.mark.x, layout.mark.y, layout.mark.w, layout.mark.h)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = BRAND_COLOR
  ctx.font = font(BOLD, layout.name.font)
  ctx.fillText(BRAND_NAME, brandX, layout.name.y)
  ctx.fillStyle = EXPORT_MUTED[text.theme]
  ctx.font = font(MEDIUM, layout.subtitle.font)
  ctx.fillText(BRAND_SUBTITLE, brandX, layout.subtitle.y)

  // the company and the date, right — the name shrunk to fit the room left
  // of the brand, down to the minimum
  ctx.textAlign = 'right'
  ctx.font = font(BOLD, layout.name.font)
  const nameW = ctx.measureText(BRAND_NAME).width
  ctx.font = font(MEDIUM, layout.subtitle.font)
  const subW = ctx.measureText(BRAND_SUBTITLE).width
  const gap = layout.name.x - layout.mark.x - layout.mark.w
  const room = layout.title.x - (brandX + Math.max(nameW, subW)) - 2 * gap
  // a text shrunk until it fits `room`, down to `minFont`; the font is left set
  const fit = (s: string, weight: number, size: number, minFont: number, room: number) => {
    ctx.font = font(weight, size)
    while (ctx.measureText(s).width > room && size > minFont) {
      size = Math.max(minFont, size - 2)
      ctx.font = font(weight, size)
    }
  }
  fit(text.title, BOLD, layout.title.font, layout.title.minFont, room)
  ctx.fillStyle = EXPORT_TEXT[text.theme]
  ctx.fillText(text.title, layout.title.x, layout.title.y)
  ctx.fillStyle = EXPORT_MUTED[text.theme]
  ctx.font = font(MEDIUM, layout.date.font)
  ctx.fillText(text.date, layout.date.x, layout.date.y)

  ctx.drawImage(images.graph, layout.graph.x, layout.graph.y, layout.graph.w, layout.graph.h)

  // the footer, right: the filters over the link, each shrunk to the room the
  // whole legend leaves
  const f = layout.footer
  const scale = layout.mark.w / BRAND_MARK
  const { legend } = wordsNeed(ctx, text, scale)
  const beside = f.right - f.x - (legend ? legend + 2 * gap : 0)
  ctx.textAlign = 'right'
  ctx.fillStyle = EXPORT_TEXT[text.theme]
  fit(text.filters, MEDIUM, f.font, f.minFont, beside)
  ctx.fillText(text.filters, f.right, f.y1)
  const filtersW = ctx.measureText(text.filters).width
  ctx.fillStyle = EXPORT_MUTED[text.theme]
  fit(text.link, REGULAR, f.font, f.minFont, beside)
  ctx.fillText(text.link, f.right, f.y2)
  const rightW = Math.max(filtersW, ctx.measureText(text.link).width)

  // the footer, left: the legend flowed across the two rows, in the room the
  // right block leaves; in a picture narrower than its words what does not fit
  // two rows is left out
  const swatch = LEGEND_SWATCH * scale, line = LEGEND_LINE * scale, itemGap = LEGEND_ITEM_GAP * scale, pad = LEGEND_PAD * scale
  const legendRight = f.right - rightW - 2 * gap
  ctx.textAlign = 'left'
  ctx.font = font(MEDIUM, f.legendFont)
  let x = f.x
  let row: number | null = f.y1
  for (const item of text.legend) {
    const sw = item.kind === 'node' ? swatch : line
    const w = entryWidth(ctx, item, scale)
    if (x + w > legendRight + 0.5 && x > f.x) { x = f.x; row = row === f.y1 ? f.y2 : null }
    if (row === null) break
    if (item.kind === 'node') {
      ctx.fillStyle = item.fill
      ctx.strokeStyle = item.border
      ctx.lineWidth = 1.5 * scale
      ctx.beginPath()
      if (item.shape === 'circle') ctx.arc(x + swatch / 2, row, swatch / 2, 0, 2 * Math.PI)
      else if (item.shape === 'diamond') {
        // on its point and with a dashed border, as in the graph; from point to
        // point a little more than a square's side, or it looks smaller than one
        const middle = x + swatch / 2, half = swatch * 0.6
        ctx.moveTo(middle, row - half)
        ctx.lineTo(middle + half, row); ctx.lineTo(middle, row + half); ctx.lineTo(middle - half, row)
        ctx.closePath()
        ctx.setLineDash([3 * scale, 2 * scale])
      } else {
        // rounded, as the graph draws a company: four sides, four corners
        const r = swatch * 0.22, top = row - swatch / 2, right = x + swatch, bottom = row + swatch / 2
        ctx.moveTo(x + r, top)
        ctx.arcTo(right, top, right, bottom, r); ctx.arcTo(right, bottom, x, bottom, r)
        ctx.arcTo(x, bottom, x, top, r); ctx.arcTo(x, top, right, top, r)
        ctx.closePath()
      }
      ctx.fill()
      ctx.stroke()
      ctx.setLineDash([])
    } else {
      ctx.strokeStyle = item.color
      ctx.lineWidth = 2.5 * scale
      ctx.setLineDash(item.dotted ? [1.5 * scale, 3 * scale] : item.dashed ? [5 * scale, 4 * scale] : [])
      ctx.globalAlpha = item.opacity ?? 1
      ctx.beginPath()
      ctx.moveTo(x, row)
      ctx.lineTo(x + line, row)
      ctx.stroke()
      ctx.globalAlpha = 1
      ctx.setLineDash([])
    }
    ctx.fillStyle = EXPORT_TEXT[text.theme]
    ctx.fillText(item.label, x + sw + pad, row)
    x += w + itemGap
  }
}

/** An image from a URL or data URI; null when it cannot be loaded (the
 *  export goes out without the mark rather than not at all). */
export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** The legend for THESE elements: the node types and line kinds the picture
 *  actually draws, in the ⓘ panel's order and colours — nine node types and
 *  seven line kinds would be a key to a different picture. `t` names them.
 *  `faint` says what is drawn faint in it and how much: a picture has no help
 *  beside it that would tell. */
export function legendItems(
  elements: GraphElement[], t: (key: string) => string, theme: 'dark' | 'light' = 'dark',
  faint: { unconfirmed: boolean; undocumented: boolean; opacity: number } | null = null,
): LegendItem[] {
  const nodeTypes = new Set<string>()
  const groups = new Set<string>()          // what the diamonds in the picture are called
  const lineKinds = new Set<string>()
  for (const el of elements) {
    const d = el.data as unknown as Record<string, unknown>
    if ('source' in d) {
      if (d.edgeType === 'role') lineKinds.add('role')
      else if (d.edgeType === 'votes') lineKinds.add('votingPower')
      else if (d.edgeType === 'member') lineKinds.add('member')
      else if (d.edgeType === 'owns') {
        if (d.directOrIndirect === 'indirect') lineKinds.add('indirect')
        if (d.ownershipType === 'full' || d.ownershipType === 'majority') lineKinds.add('fullMajority')
        else if (d.ownershipType === 'minority') lineKinds.add('minority')
        else if (d.ownershipType === 'controlling') lineKinds.add('controlling')
      }
    } else if (d.nodeType === 'person') nodeTypes.add('person')
    else {
      if (d.entitySubtype === 'voting_group') groups.add(typeLabelKey('entity', 'voting_group', (d.raw as Entity | undefined)?.kind))
      nodeTypes.add(typeof d.entitySubtype === 'string' && (ENTITY_SUBTYPES as readonly string[]).includes(d.entitySubtype) ? d.entitySubtype : 'company')
    }
  }
  const nodes: LegendItem[] = BOX_KINDS.filter(k => nodeTypes.has(k))
    .map(k => ({ kind: 'node', label: boxLabel(t, k, [...groups]), fill: ENTITY_COLORS[k].fill, border: ENTITY_COLORS[k].border,
                 shape: k === 'person' ? 'circle' : k === 'voting_group' ? 'diamond' : undefined }))
  const LINES: Record<string, { color: string; dashed?: boolean; dotted?: boolean }> = {
    fullMajority: { color: token('ownership-majority', theme) }, minority: { color: token('ownership-minority', theme) }, controlling: { color: token('ownership-controlling', theme) },
    votingPower: { color: token('edge-votes'), dashed: true }, // an indirect holding is dashed in its own colour: the sample is neutral, the dashes are the sign
    indirect: { color: token('text-muted', theme), dashed: true },
    role: { color: token('role', theme), dashed: true }, member: { color: token('entity-group'), dotted: true },   // dotted in the graph too
  }
  const lines: LegendItem[] = Object.keys(LINES).filter(k => lineKinds.has(k))
    .map(k => ({ kind: 'line', label: t(`legend.${k}`), ...LINES[k] }))
  const color = token('text-muted', theme)
  if (faint?.unconfirmed) lines.push({ kind: 'line', label: t('legend.unconfirmed'), color, opacity: faint.opacity })
  if (faint?.undocumented) lines.push({ kind: 'line', label: t('legend.undocumented'), color, opacity: faint.opacity, dashed: true })
  return [...nodes, ...lines]
}
