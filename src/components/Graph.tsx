import { forwardRef, Fragment, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { FiX, FiPlusCircle } from 'react-icons/fi'
import cytoscape from 'cytoscape'
import type { EdgeData, Entity, GraphElement, NodeData } from '../types'
import { ENTITY_COLORS, ENTITY_SUBTYPES } from '../utils/entityColors'
import { token } from '../styles/tokens'
import { getStats, type StatsResponse } from '../services/api'
import { keepsEdge, stakePctAmong, filterLabel, type StakeFilter, type StakeFacts } from './GraphStakeFilter'
import type { StakeView } from '../utils/stakeView'
import StakeViewSwitch from './StakeViewSwitch'
import GraphFilters from './GraphFilters'
import { DEFAULT_ASPECT, computeTreeLayout, nodeSize, routePoints, segmentStyle, type Measure, type Route, type TreeLayout } from '../utils/treeLayout'
import { arcSpacing, layoutArc, rowCentres } from '../utils/arcPack'
import { byStakeDesc } from '../utils/ordering'
import { displayName } from '../utils/displayName'
import { employeesText, revenueText } from '../utils/figures'
import { relabelNamesakes } from '../utils/namesakes'
import { entityBoxLabel, personBoxLabel } from '../utils/deathMark'
import { withLineLabels, withOtherReading } from '../utils/lineLabels'
import { asOfYear, edgePresence, endedBy, nodeExists, tenureOfEdge, type Presence, type Lifespan } from '../utils/asOf'
import { isEarlierReport } from '../utils/staleReason'
import { EXPORT_SCALE, LOGO_SRC, drawExport, exportLayout, legendItems, loadImage, wordsNeed, type ExportText } from '../utils/exportPng'
import { START_EXAMPLES, type StartExample } from '../utils/startExamples'
import { untilAnswered } from '../utils/untilAnswered'

export interface GraphHandle {
  exportPng: () => Promise<void>
}

interface TooltipState {
  x: number
  y: number
  lines: string[]
}

/** A label is drawn only while its text is at least this many device pixels
 *  tall — below that it was an unreadable grey smear over the boxes.
 *  Cytoscape judges this per texture level (zoom × pixel ratio rounded up to
 *  a power of two), so 4 means: 12 px names and 10 px stakes stay down to a
 *  zoom of ¼ on a plain screen (⅛ on a 2× one) — small, but there, as long
 *  as they can be made out at all — and vanish at that step. The hover
 *  tooltip names a node at any zoom. */
/** How far a dimmed line and a dimmed node fade: one pair for both reasons, a
 *  holding no source confirms any more (`stale`) and one the sources do not
 *  document for the chosen day (`unknown`) — the panel dims both rows alike. */
export const DIM_EDGE = 0.35
export const DIM_NODE = 0.3

/** Every line of the graph, in px: holdings, voting power and roles alike. */
export const EDGE_WIDTH = 5

export const MIN_LABEL_PX = 4

export function buildStylesheet(theme: 'dark' | 'light'): cytoscape.StylesheetStyle[] {
  const dimNode = { 'background-opacity': DIM_NODE, 'border-opacity': DIM_NODE, color: token('text-muted', theme) }
  // Colours come from styles/tokens.css: a canvas cannot use var(--name).
  const edgeLabelBg = token('page', theme)
  const edgeColor   = token('text-muted', theme)
  const edgeLine    = token('edge', theme)
  return [
    // ── Nodes ──────────────────────────────────────────────
    {
      selector: 'node',
      style: {
        label: 'data(label)',
        color: token('white'),
        'text-valign': 'center',
        'text-halign': 'center',
        'font-size': '12px',
        'font-weight': 600,
        'text-wrap': 'wrap',
        'text-max-width': '120px',
        'width': 'label',
        'height': 'label',
        padding: '14px',
        // Zoomed out far enough that the text would be a smear, the label is
        // not drawn; the box keeps its size (see MIN_LABEL_PX).
        'min-zoomed-font-size': MIN_LABEL_PX,
      },
    },
    {
      // Base entity style; the subtype rules below override only the colours, so
      // an unrecognised subtype keeps this one. All of it comes from the shared
      // palette in utils/entityColors.ts, which the node panel's row markers and
      // the legend read too — one definition, so they cannot drift apart.
      selector: 'node[nodeType = "entity"]',
      style: {
        'background-color': ENTITY_COLORS.company.fill, shape: 'roundrectangle',
        'border-width': 2, 'border-color': ENTITY_COLORS.company.border,
        // A dissolved company carries "† 2023" under the name, as a dead person does
        label: (ele: cytoscape.NodeSingular) =>
          entityBoxLabel(ele.data('label') ?? '', ele.data('raw') as { dissolved_on?: string | null } | undefined),
      },
    },
    {
      // A person who has died carries "† 2018" under the name, whichever way
      // the box came in — one rule here instead of at every builder.
      selector: 'node[nodeType = "person"]',
      style: {
        label: (ele: cytoscape.NodeSingular) =>
          personBoxLabel(ele.data('label') ?? '', ele.data('raw') as { death_date?: string | null } | undefined),
      },
    },
    ...ENTITY_SUBTYPES.map(subtype => ({
      selector: `node[entitySubtype = "${subtype}"]`,
      style: {
        'background-color': ENTITY_COLORS[subtype].fill,
        'border-color': ENTITY_COLORS[subtype].border,
      },
    })),
    {
      // A voting group is an agreement between parties, not a firm — a diamond
      // says so at a glance. The generated subtype selectors above set colour
      // only, so the shape needs a rule of its own.
      selector: 'node[entitySubtype = "voting_group"]',
      style: { shape: 'diamond', 'border-style': 'dashed' },
    },
    {
      // Last, so a person wins over any subtype that happens to be set on it.
      selector: 'node[nodeType = "person"]',
      style: {
        'background-color': ENTITY_COLORS.person.fill, shape: 'ellipse',
        'border-width': 2, 'border-color': ENTITY_COLORS.person.border,
      },
    },
    {
      // Scale padding (= visual size) for owner nodes by their importance
      selector: 'node[importance > 0]',
      style: { padding: 'mapData(importance, 0, 60, 14, 34)' },
    },
    {
      // The focused (centered) corporation — render it the largest so it anchors the view,
      // with rounder corners so it reads as the hub. Explicit doubled width (the
      // other nodes size to their label; the hub gets a fixed, wider box so it
      // stands out from the subsidiaries and owners around it regardless of how
      // short the company name is), with the wrap width widened to match so a
      // long name uses the room instead of wrapping early.
      selector: 'node.center',
      style: { width: 240, 'text-max-width': '210px', padding: '38px',
               'font-size': '16px', 'font-weight': 700, 'corner-radius': '34px',
               'min-zoomed-font-size': 0 },   // the hub is named at any zoom
    },
    {
      selector: 'node:selected',
      style: { 'border-width': 3, 'border-color': token('node-selected') },
    },
    {
      selector: 'node.expanding',
      style: { 'border-width': 3, 'border-color': token('node-selected'), 'border-style': 'dashed' },
    },

    // ── Edges ──────────────────────────────────────────────
    {
      selector: 'edge',
      style: {
        // One thickness for every line. Width used to follow the stake (2 to 7 px) and
        // said again what the colour and the label already say; a tree of 100 %
        // holdings beside a few small ones looked uneven for no reason.
        width: EDGE_WIDTH,
        'target-arrow-shape': 'triangle',
        'curve-style': 'bezier',
        'font-size': '10px',
        'text-wrap': 'wrap',
        'text-max-width': '120px',
        color: edgeColor,
        'text-background-color': edgeLabelBg,
        'text-background-opacity': 1,
        'text-background-padding': '3px',
        'line-color': edgeLine,
        'target-arrow-color': edgeLine,
        'min-zoomed-font-size': MIN_LABEL_PX,
      },
    },
    {
      // Held long enough to be moved: a halo says so until it is let go.
      selector: 'node.movable',
      style: { 'overlay-color': token('accent'), 'overlay-opacity': 0.2, 'overlay-padding': 6 },
    },
    {
      // The subsidiary tree: a line it already explains (the holder is further
      // up the same branch) is not drawn — it would cut across the picture.
      selector: 'edge.implied',
      style: { display: 'none' },
    },
    {
      // …and a co-holder from another branch is drawn faintly: it is real, but
      // it is the one kind of line that has to cross the tree.
      selector: 'edge.coholder',
      style: { opacity: 0.3, 'z-index': 0 },
    },
    {
      // Owner / role edges: source is the outer node → label near source
      selector: 'edge[edgeDir = "in"]',
      style: { 'source-label': 'data(label)', 'source-text-offset': EDGE_LABEL_OFFSET },
    },
    {
      // Subsidiary edges: target is the outer node → label near target
      selector: 'edge[edgeDir = "out"]',
      style: { 'target-label': 'data(label)', 'target-text-offset': EDGE_LABEL_OFFSET },
    },
    {
      selector: 'edge[ownershipType = "full"], edge[ownershipType = "majority"]',
      style: { 'line-color': token('ownership-majority', theme), 'target-arrow-color': token('ownership-majority', theme) },
    },
    {
      selector: 'edge[ownershipType = "minority"]',
      style: { 'line-color': token('ownership-minority', theme), 'target-arrow-color': token('ownership-minority', theme) },
    },
    {
      selector: 'edge[ownershipType = "controlling"]',
      style: { 'line-color': token('ownership-controlling', theme), 'target-arrow-color': token('ownership-controlling', theme) },
    },
    {
      selector: 'edge[edgeType = "role"]',
      style: {
        'line-style': 'dashed',
        'line-color': token('role', theme),
        'target-arrow-color': token('role', theme),
      },
    },
    {
      selector: 'edge[edgeType = "votes"]',
      style: {
        'line-color': token('edge-votes'),
        'target-arrow-color': token('edge-votes'),
        'line-style': 'dashed',
        color: token('edge-votes-text', theme),
      },
    },
    {
      // Membership in a filing group: not ownership, so it must not look like
      // an OWNS edge. Dotted, in the group's own amber, with no
      // percentage on it — there is no share to state. After the rule for every
      // line, as all of these: the last rule wins, and while this one stood
      // before it the line was grey and had an arrow.
      selector: 'edge[edgeType = "member"]',
      style: {
        'line-color': token('entity-group'), 'line-style': 'dotted',
        'target-arrow-color': token('entity-group'), 'target-arrow-shape': 'none',
        opacity: 0.85,
      },
    },
    {
      // An ultimate-parent link that survived the shortcut filter: nothing else
      // reaches that company, so it must be drawn — but it is not a direct
      // holding and should not look like one. Dashed, the same language the
      // voting-power edges already use. Colour is left to the ownership-type
      // rules below, so only the stroke pattern differs.
      selector: 'edge[directOrIndirect = "indirect"]',
      style: { 'line-style': 'dashed' },
    },
    // The as-of view: a relationship the sources do not document for the
    // chosen day is drawn, but faded and dashed — "may have existed", not
    // "existed". A node all of whose links are like that fades with them.
    // A holding no source confirms any more is dimmed in the panel's list; the graph
    // dims its line the same, and a node all of whose links are dimmed with them. It
    // stays a solid line: it is documented, only not confirmed lately.
    // Dimmed as the panel dims a row — a fainter fill and muted words, not the whole
    // thing made see-through: white words on a 45 % box could not be read.
    { selector: 'edge.stale', style: { 'line-opacity': DIM_EDGE } },
    { selector: 'edge.unknown', style: { 'line-style': 'dashed', 'line-opacity': DIM_EDGE } },
    { selector: 'node.stale, node.unknown', style: dimNode },
    {
      // A centred person who owns AND runs a company: this is the role's line,
      // routed along the holding's — its dashes on top make one two-tone line.
      // The holding's label names the roles too (TreeLayout.labels).
      selector: 'edge.dual',
      style: { 'target-label': '', 'z-index': 2, 'line-dash-pattern': [7, 7], 'target-arrow-shape': 'none' },
    },
  ]
}

// Semi-ellipse layout constants.
// Nodes sit on x = a·cos(t), y = ±b·sin(t) for t ∈ [T_START, T_END].
// a is the narrowest that keeps the boxes apart (utils/arcPack); b is fixed.
// At t = π/2 the node is directly above/below Google; at t = T_START/T_END
// nodes are wide to the sides with a smaller vertical offset — flat ellipse shape.
const T_START      = Math.PI / 6   // 30° — side nodes are 0.5·b above/below Google
const T_END        = Math.PI * 5/6 // 150°
const MIN_ZOOM      = 0.08          // how far the user (and a fit) can zoom out: a hundred owners' arc
const TREE_MIN_ZOOM = 0.02          // …in "all levels", where the whole tree must still fit
const MAX_ZOOM      = 4
/** A fit keeps this much canvas clear around the graph — on a large canvas;
 *  a small one gives a twelfth of its shorter side (a phone's 354 px: 30). */
const FIT_PADDING   = 80
/** On a canvas this narrow (the stylesheet's phone breakpoint) the buttons
 *  laid over its top — Clear, Filters, ⓘ — would cover the owners… */
const SMALL_CANVAS  = 640
/** …so the fit starts below them: their 12 px from the top and 32 px height,
 *  and a gap. */
const CONTROLS_INSET = 44
const CONTROLS_GAP   = 12
const SUB_B        = 280            // fixed vertical semi-axis for subsidiaries
const OWNER_B_MIN  = 120            // vertical distance for most-important owner
const OWNER_B_MAX  = 300            // vertical distance for least-important owner
const ARC_DEPTH    = 0.3            // a crowded arc's height, as a share of its half-width
const LEVEL_GAP    = 220            // vertical px between hop levels beyond the 1st

// Pure function — works on the React elements array, no Cytoscape required.
// Returns a map of nodeId → {x, y} to use when calling cy.add().
/** The elements that survive a stake filter: ownership edges below the band
 *  go, and what they alone connected with the centre (which always stays); role
 *  edges are never filtered. Pure, so the re-layout it feeds is testable. */
export function filterVisibleElements(
  elements: GraphElement[],
  filter: StakeFilter,
  centerId: string | null,
  asOf: string | null = null,
): GraphElement[] {
  return classifyElements(elements, filter, centerId, asOf).visible
}

/** The stake filter, the switch for earlier reports and the as-of day together:
 *  which elements are drawn, and which of those are only UNKNOWN for that day
 *  (drawn dimmed).
 *
 *  Rules, with `asOf` null reducing to the two filters alone:
 *  - a node founded after the day does not exist, and takes its edges with it;
 *  - an ownership edge below the stake band is hidden (role edges never are);
 *  - an earlier report, as the panel folds it away, is hidden with
 *    `earlierReports` off;
 *  - an edge absent on the day (started later, ended by then) is hidden;
 *  - what no visible edge connects with the centre any more is hidden with the
 *    edge that did: a holder's 4.6 % of DaVita under "≥5%", and DaVita's 735
 *    companies with it. The centre always stays;
 *  - a voting group whose holding is hidden goes, and its parties' lines with
 *    it: it stands between them and the company, and leads nowhere without it;
 *  - a visible edge the sources do not document for that day is `unknown`,
 *    and so is a node all of whose visible edges are;
 *  - a visible edge no source confirms any more is `stale`, on any day, and so
 *    is a node none of whose visible edges is firm (neither stale nor unknown)
 *    — the rows the panel dims. The centre never dims. */
export function classifyElements(
  elements: GraphElement[],
  filter: StakeFilter,
  centerId: string | null,
  asOf: string | null = null,
  earlierReports = true,
): { visible: GraphElement[]; unknownEdges: Set<string>; unknownNodes: Set<string>;
     staleEdges: Set<string>; staleNodes: Set<string> } {
  const exists = new Map<string, boolean>()
  for (const el of elements) {
    const d = el.data
    if (!('source' in d)) exists.set(d.id, nodeExists(d.raw as Lifespan, asOf))
  }
  // The holdings in each company, side by side: a count-only insider holding
  // is judged by the share total a neighbour's filing states (borrowedTotal).
  const factsOf = (d: EdgeData): StakeFacts => ({
    stake: d.stakePct, shares: d.shares, sharesOutstanding: d.sharesOutstanding,
    shareClass: d.shareClass, filingType: d.filingType, past: endedBy(d, null) || !!d.stale })
  const holdingsIn = new Map<string, StakeFacts[]>()
  for (const el of elements) {
    const d = el.data
    if ('source' in d && d.edgeType === 'owns') {
      holdingsIn.set(d.target, [...(holdingsIn.get(d.target) ?? []), factsOf(d)])
    }
  }
  const presence = new Map<string, Presence>()
  const edgeVisible = (d: EdgeData): boolean => {
    if (exists.get(d.source) === false || exists.get(d.target) === false) return false
    if (d.edgeType !== 'role') {
      const eff = stakePctAmong(factsOf(d), holdingsIn.get(d.target) ?? [])
      if (!keepsEdge(eff, filter)) return false
    }
    if (!earlierReports && isEarlierReport(tenureOfEdge(d), asOf)) return false
    const p = edgePresence(tenureOfEdge(d), asOf)
    presence.set(d.id, p)
    return p !== 'absent'
  }
  const kept = new Map<string, EdgeData>()
  const holders = new Set<string>()        // with a holding among the elements…
  const shownHolders = new Set<string>()   // …and with one that is visible
  for (const { data: d } of elements) {
    if (!('source' in d)) continue
    const isHolding = d.edgeType === 'owns' || d.edgeType === 'votes'
    if (isHolding) holders.add(d.source)
    if (!edgeVisible(d)) continue
    kept.set(d.id, d)
    if (isHolding) shownHolders.add(d.source)
  }
  for (const d of kept.values()) {
    if (d.edgeType === 'member' && d.target !== centerId && holders.has(d.target) && !shownHolders.has(d.target)) kept.delete(d.id)
  }
  const neighbours = new Map<string, string[]>()
  const link = (from: string, to: string) => {
    const known = neighbours.get(from)
    if (known) known.push(to)
    else neighbours.set(from, [to])
  }
  for (const d of kept.values()) { link(d.source, d.target); link(d.target, d.source) }
  // The centre always stays — it is what the user asked to see, founded
  // whenever. A neighbour that did not exist yet has no visible edge (edgeVisible
  // drops every edge to it), so it goes with them.
  const reached = new Set<string>()
  const todo = centerId && exists.has(centerId) ? [centerId] : [...neighbours.keys()]
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    if (reached.has(id)) continue
    reached.add(id)
    for (const next of neighbours.get(id) ?? []) if (!reached.has(next)) todo.push(next)
  }
  const visible = elements.filter(({ data: d }) =>
    'source' in d ? kept.has(d.id) && reached.has(d.source) : reached.has(d.id))
  const unknownEdges = new Set<string>()
  const unknownNodes = new Set<string>()
  if (asOf) {
    const documented = new Set<string>()
    for (const d of kept.values()) if (presence.get(d.id) === 'present') documented.add(d.source).add(d.target)
    for (const { data: d } of visible) {
      if ('source' in d) { if (presence.get(d.id) === 'unknown') unknownEdges.add(d.id) }
      else if (d.id !== centerId && !documented.has(d.id)) unknownNodes.add(d.id)
    }
  }
  const staleEdges = new Set<string>()
  const staleNodes = new Set<string>()
  const linked = new Set<string>()
  const firm = new Set<string>()
  for (const el of visible) {
    const d = el.data
    if (!('source' in d)) continue
    linked.add(d.source).add(d.target)
    if (d.stale) staleEdges.add(d.id)
    if (!d.stale && !unknownEdges.has(d.id)) firm.add(d.source).add(d.target)
  }
  for (const id of linked) {
    if (id !== centerId && !firm.has(id) && !unknownNodes.has(id)) staleNodes.add(id)
  }
  return { visible, unknownEdges, unknownNodes, staleEdges, staleNodes }
}


/** What the canvas must change to show `elements`: everything (a new centre,
 *  or nothing in common), or the difference — what to add AND what to take
 *  away. It only ever added: turning "all levels" off rebuilt the list with
 *  the direct holdings alone, found nothing new, and left Chubb's nine levels
 *  on screen however often the button was pressed.
 *
 *  An edge whose end will not be on the canvas is left out and named in
 *  `dropped`, and so is an id given twice: Cytoscape throws on either, and the
 *  throw blanked the whole page for one line ("Can not create edge … with
 *  nonexistent source", 2026-11-12 — two loads in flight; App now keeps them
 *  apart, this keeps any other slip from costing the page). */
export function diffElements(
  existingIds: Set<string>,
  elements: GraphElement[],
  centerChanged: boolean,
): { isReset: boolean; toAdd: GraphElement[]; toRemove: string[]; dropped: string[] } {
  const isReset = centerChanged || !elements.some(el => existingIds.has(el.data.id))
  const wanted = new Set(elements.map(el => el.data.id))
  const candidates = isReset ? elements : elements.filter(el => !existingIds.has(el.data.id))
  const toRemove = isReset ? [] : [...existingIds].filter(id => !wanted.has(id))
  // The nodes on the canvas once the change is made: the ones kept plus the
  // ones added (an edge id is never a node's, so the kept set may hold edges).
  const nodes = new Set<string>(isReset ? [] : [...existingIds].filter(id => wanted.has(id)))
  for (const el of candidates) if (!('source' in el.data)) nodes.add(el.data.id)
  const seen = new Set<string>()
  const dropped: string[] = []
  const toAdd = candidates.filter(el => {
    const d = el.data as EdgeData
    const ok = !seen.has(d.id) && (!('source' in d) || (nodes.has(d.source) && nodes.has(d.target)))
    seen.add(d.id)
    if (!ok) dropped.push(d.id)
    return ok
  })
  return { isReset, toAdd, toRemove, dropped }
}

/** Where every node goes, and how the tree's lines run: owners (and people)
 *  on their arc above the centre, the subsidiaries below it as a tree —
 *  columns, right-angled lines. The same for "Direct" and "All levels", so one
 *  level of subsidiaries looks like the first level of all of them. One
 *  computation serves the positions, the routes and the hidden lines. */
export function layoutGraph(
  elements: GraphElement[],
  centerId: string | null,
  measure?: Measure,
  aspect?: number,
): { positions: Map<string, { x: number; y: number }>; tree: TreeLayout } {
  const tree = computeTreeLayout(elements, centerId, measure, aspect)
  return { positions: computeArcPositions(elements, centerId, tree.positions, measure), tree }
}

/** The size Cytoscape draws a node at — the tree is laid out on the real
 *  boxes, so a column's left edges line up exactly. */
const measureWith = (cy: cytoscape.Core): Measure => id => {
  const n = cy.$id(id)
  return n.nonempty() ? { w: n.outerWidth(), h: n.outerHeight() } : undefined
}

type Rect = { x1: number; y1: number; w: number; h: number }

/** The part of the canvas a graph is fitted into (canvas pixels): the whole
 *  canvas less the padding on a desktop. On a phone, where the canvas is a
 *  third of the screen, the padding is what the canvas can spare — 80 px on
 *  every side of 390 left the tree the middle 60 % — and the buttons laid over
 *  its top are kept clear, or they covered the owners. */
export function fitRegion(canvas: { w: number; h: number }): Rect {
  const pad = Math.min(FIT_PADDING, Math.round(Math.min(canvas.w, canvas.h) / 12))
  const top = canvas.w <= SMALL_CANVAS ? CONTROLS_INSET + CONTROLS_GAP : pad
  return { x1: pad, y1: top, w: canvas.w - 2 * pad, h: canvas.h - top - pad }
}

/** The shape the tree is packed towards: the fit region's, width over height
 *  (a wide desktop canvas 1.6, a phone's canvas under its buttons 1.2); the
 *  default when the canvas has no size yet. */
export function canvasAspect(canvas: { w: number; h: number }): number {
  const { w, h } = fitRegion(canvas)
  return w > 0 && h > 0 ? w / h : DEFAULT_ASPECT
}

/** Where to put the viewport so `bb` (the graph's bounding box, model
 *  coordinates) fills the fit region: `cy.fit`, into a rectangle. */
export function fitViewport(
  canvas: { w: number; h: number }, bb: Rect, zoomRange: { min: number; max: number },
): { zoom: number; pan: { x: number; y: number } } | null {
  if (bb.w <= 0 && bb.h <= 0) return null
  const room = fitRegion(canvas)
  if (room.w <= 0 || room.h <= 0) return null
  const zoom = Math.min(zoomRange.max, Math.max(zoomRange.min,
    Math.min(room.w / Math.max(bb.w, 1), room.h / Math.max(bb.h, 1))))
  return { zoom, pan: {
    x: room.x1 + (room.w - bb.w * zoom) / 2 - bb.x1 * zoom,
    y: room.y1 + (room.h - bb.h * zoom) / 2 - bb.y1 * zoom,
  } }
}

/** Fit the drawn elements into the canvas's fit region. */
function fitGraph(cy: cytoscape.Core) {
  const shown = cy.elements().filter(el => el.style('display') !== 'none')
  const view = fitViewport({ w: cy.width(), h: cy.height() }, shown.boundingBox(),
                           { min: cy.minZoom(), max: cy.maxZoom() })
  if (view) cy.viewport(view)
}

const aspectOf = (cy: cytoscape.Core) => canvasAspect({ w: cy.width(), h: cy.height() })

const ROUTE_STYLE = 'curve-style edge-distances segment-weights segment-distances'
const LABEL_STYLE = 'target-label target-text-offset target-text-margin-x target-text-margin-y'

/** Bend one tree line at right angles between its ends' CURRENT positions. */
function routeEdge(edge: cytoscape.EdgeSingular, route: Route) {
  const s = edge.source().position(), t = edge.target().position()
  const seg = segmentStyle(s, t, routePoints(s, t, route))
  if (!seg) { edge.removeStyle(ROUTE_STYLE); return }
  edge.style({ 'curve-style': 'segments', 'edge-distances': 'node-position',
               'segment-weights': seg.weights, 'segment-distances': seg.distances })
}

/** The tree's lines, after its nodes are placed: each placing line routed at
 *  right angles, each line the tree makes redundant marked `implied` (hidden),
 *  each co-holder's marked `coholder` (faint); every other line as the
 *  stylesheet draws it. The route stays on the edge so a dragged node's lines
 *  can follow it. */
export function applyTreeRoutes(cy: cytoscape.Core, tree: TreeLayout) {
  cy.edges().forEach(edge => {
    const route = tree.routes.get(edge.id())
    edge.scratch('_route', route ?? null)
    if (route) routeEdge(edge, route)
    else edge.removeStyle(ROUTE_STYLE)
    edge.toggleClass('implied', tree.implied.has(edge.id()))
    edge.toggleClass('coholder', tree.coHolders.has(edge.id()))
    // Owns AND runs: the role's dashes run on top of the holding's line, and
    // the holding's label names both.
    edge.toggleClass('dual', tree.dual.has(edge.id()))
    // The label: in the room the layout kept above the company, beside the
    // line — not on it, where it sat across the bars and the other labels.
    edge.removeStyle(LABEL_STYLE)
    const label = tree.labels.get(edge.id())
    if (!route || !label) return
    const fromTop = route.kind === 'top'
    edge.style({
      'target-label': label.text,
      'target-text-offset': fromTop ? label.h / 2 + 4 : 1,
      'target-text-margin-x': fromTop ? label.w / 2 + 8 : label.w / 2,
      'target-text-margin-y': fromTop ? 0 : -(edge.target().outerHeight() / 2 + label.h / 2 + 1),
    })
  })
}

/** How far from its outer node an owner's or a free subsidiary's label sits. */
export const EDGE_LABEL_OFFSET = 60

type Box = { x: number; y: number; w: number; h: number }

/** The stretch of the straight line between two boxes' centres that lies outside
 *  both: where a label has room. 0 when the boxes touch or overlap. */
export function freeLength(a: Box, b: Box): number {
  const dx = b.x - a.x, dy = b.y - a.y
  const d = Math.hypot(dx, dy)
  if (d === 0) return 0
  // from a box's centre to its edge along the line: the nearer of the two sides it meets
  const inside = (box: Box) => Math.min(dx === 0 ? Infinity : (box.w / 2) / Math.abs(dx / d),
                                         dy === 0 ? Infinity : (box.h / 2) / Math.abs(dy / d))
  return Math.max(0, d - inside(a) - inside(b))
}

/** The label's distance from its outer node: the usual one, but never past the
 *  middle of the line. With a fixed distance a holder standing close to the company
 *  had its percentage pushed under the company's box (Sergey Brin → Alphabet, 2.92 %). */
export function labelOffset(free: number): number {
  return Math.min(EDGE_LABEL_OFFSET, free / 2)
}

/** Give every free line (one the tree does not route) its label distance for where
 *  its two nodes stand now. `edges`: all of them after a layout, a dragged node's on a drag. */
export function placeEdgeLabels(edges: cytoscape.EdgeCollection): void {
  edges.forEach(edge => {
    if (edge.scratch('_route')) return                      // the tree places its own
    const dir = edge.data('edgeDir')
    if (dir !== 'in' && dir !== 'out') return
    const box = (n: cytoscape.NodeSingular): Box => ({ ...n.position(), w: n.outerWidth(), h: n.outerHeight() })
    const offset = labelOffset(freeLength(box(edge.source()), box(edge.target())))
    edge.style(dir === 'in' ? 'source-text-offset' : 'target-text-offset', offset)
  })
}

/** Owners (and people) on an arc above the centre; what the centre points at
 *  on an arc below it; anything further out stacked above or below the node it
 *  hangs on.
 *
 *  `placed`: nodes that already have their place — the graph passes the tree
 *  (the companies below the centre). They are taken as they are: they get no
 *  slot on the lower arc, which then holds only what the tree leaves over (a
 *  vote, a membership), and whatever hangs on one of them is stacked from
 *  where it really is. Before, the whole lower arc was computed and thrown
 *  away, and an expanded subsidiary's other owners were stacked above the arc
 *  slot it no longer occupied. */
export function computeArcPositions(
  elements: GraphElement[],
  centerId: string | null,
  placed?: Map<string, { x: number; y: number }>,
  measure?: Measure,
): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>()
  if (!centerId) return pos
  for (const [id, p] of placed ?? []) pos.set(id, p)

  // Build edge adjacency from element data
  const incomersOf  = new Map<string, string[]>()
  const outgoersOf  = new Map<string, string[]>()
  const nodeImportance = new Map<string, number>()
  const nodeLabel   = new Map<string, string>()
  const groupIds    = new Set<string>()          // 13D voting groups (entitySubtype voting_group)
  // key: edgeKey(src, tgt) → the holding's stake and share count, as the
  // panel's rows have them: from the owns line; a voting line only stands in
  // when there is no owns line.
  const holding     = new Map<string, { stake: number | null; shares: number | null; owns: boolean }>()
  const edgeKey = (a: string, b: string) => a + '\u0000' + b   // sep can't occur in node ids
  // The box each node is drawn in — measured, else the stylesheet's rules in
  // numbers — so the arcs can keep the boxes apart.
  const sizes = new Map<string, { w: number; h: number }>()
  const size = (id: string) => sizes.get(id) ?? { w: 152, h: 60 }

  for (const el of elements) {
    const d = el.data
    if (!('source' in d)) {
      const m = measure?.(d.id)
      sizes.set(d.id, m && m.w > 0 && m.h > 0 ? m : nodeSize(d, d.id === centerId))
    }
    if ('source' in d) {
      const src = d.source
      const tgt = d.target
      if (!outgoersOf.has(src)) outgoersOf.set(src, [])
      outgoersOf.get(src)!.push(tgt)
      if (!incomersOf.has(tgt)) incomersOf.set(tgt, [])
      incomersOf.get(tgt)!.push(src)
      const key  = edgeKey(src, tgt)
      const owns = d.edgeType !== 'votes'
      const prev = holding.get(key)
      if (!prev || (owns && !prev.owns)) {
        holding.set(key, { stake: d.stakePct ?? null, shares: d.shares ?? null, owns })
      }
    } else if (d.id) {
      if (d.importance != null) nodeImportance.set(d.id, d.importance)
      nodeLabel.set(d.id, d.label ?? '')
      if (d.entitySubtype === 'voting_group') groupIds.add(d.id)
    }
  }

  // Order arc nodes the same way the side panel does (utils/ordering, the
  // one comparator): largest stake first, then the holdings that only know
  // a share count, then by name. The small 13F holders have no percentage,
  // and in name order they did not match the panel's list.
  const cmpByStake = (key: (id: string) => string) => byStakeDesc<string>(
    id => holding.get(key(id))?.stake, id => nodeLabel.get(id) ?? '', id => holding.get(key(id))?.shares)

  pos.set(centerId, { x: 0, y: 0 })

  const topIds    = (incomersOf.get(centerId) ?? []).filter(id => id !== centerId)
  const topSet    = new Set(topIds)
  const bottomIds = (outgoersOf.get(centerId) ?? [])
    .filter(id => !topSet.has(id) && id !== centerId && !placed?.has(id))

  // Left-to-right order along each arc follows the panel's stake ordering.
  topIds.sort(cmpByStake(id => edgeKey(id, centerId)))       // owners → center
  bottomIds.sort(cmpByStake(id => edgeKey(centerId, id)))    // center → subsidiaries
  // A voting group the centre is a party to belongs below it — the member's
  // votes flow through the group into the company it controls — but it is no
  // holding: it sits after the subsidiaries, not sorted in among them as if
  // the centre owned it (Berkshire's DaVita group, 2026-10-26).
  bottomIds.sort((a, b) => Number(groupIds.has(a)) - Number(groupIds.has(b)))

  const importances = topIds.map(id => nodeImportance.get(id) ?? 0)
  const maxImp      = Math.max(...importances, 1)

  // Semi-ellipse for what the centre points at (below it) and is not `placed`:
  // the boxes packed along it, none touching (utils/arcPack).
  if (bottomIds.length > 0) {
    const sizes = bottomIds.map(size)
    const xy = layoutArc(sizes, {
      bOf: (_, a) => Math.max(SUB_B, a * ARC_DEPTH), sign: 1, tStart: T_START, tEnd: T_END,
      aMin: 350, ...arcSpacing(sizes),
    })
    bottomIds.forEach((id, i) => pos.set(id, xy[i]))
  }

  // Semi-ellipse for owners (above Google).
  // On one row b varies per node by importance: more important → smaller b →
  // closer to Google. A crowd is packed close in two to four rows, and there
  // the rows are what the eye follows: one b for all (importance still shows
  // in the box's size and shade), and the arc as deep as it is wide.
  if (topIds.length > 0) {
    const sizes = topIds.map(size)
    const spacing = arcSpacing(sizes)
    const bOf = (i: number, a: number) => {
      if (spacing.rows > 1) return Math.max(OWNER_B_MAX, a * ARC_DEPTH)
      const imp = nodeImportance.get(topIds[i]) ?? 0
      return OWNER_B_MAX - Math.sqrt(imp / maxImp) * (OWNER_B_MAX - OWNER_B_MIN)
    }
    const xy = layoutArc(sizes, {
      bOf, sign: -1, tStart: T_START, tEnd: T_END, aMin: 300, ...spacing,
    })
    topIds.forEach((id, i) => pos.set(id, xy[i]))
  }

  // BFS: position any nodes beyond the 1st hop (expanded graph).
  // For every queued node, owners go ABOVE it and subsidiaries go BELOW it,
  // regardless of which direction the node was reached from.
  const positioned = new Set<string>(pos.keys())
  const queue: string[] = [...topIds, ...bottomIds, ...[...(placed?.keys() ?? [])].filter(id => id !== centerId)]
  let qi = 0
  while (qi < queue.length) {
    const id = queue[qi++]
    const parentPos = pos.get(id)!

    // A row of boxes side by side, centred over (under) the node, each as
    // wide as it is drawn.
    const newOwners = (incomersOf.get(id) ?? []).filter(nid => !positioned.has(nid))
    newOwners.sort(cmpByStake(nid => edgeKey(nid, id)))
    const ownerX = rowCentres(newOwners.map(nid => size(nid).w), parentPos.x)
    newOwners.forEach((nid, i) => {
      pos.set(nid, { x: ownerX[i], y: parentPos.y - LEVEL_GAP })
      positioned.add(nid)
      queue.push(nid)
    })

    const newSubs = (outgoersOf.get(id) ?? []).filter(nid => !positioned.has(nid))
    newSubs.sort(cmpByStake(nid => edgeKey(id, nid)))
    const subX = rowCentres(newSubs.map(nid => size(nid).w), parentPos.x)
    newSubs.forEach((nid, i) => {
      pos.set(nid, { x: subX[i], y: parentPos.y + LEVEL_GAP })
      positioned.add(nid)
      queue.push(nid)
    })
  }

  return pos
}

function pickRandom<T>(arr: T[], n: number): T[] {
  const shuffled = [...arr].sort(() => Math.random() - 0.5)
  return shuffled.slice(0, n)
}


/** How much a node grows while its panel row is in focus — "slightly". */
export const FOCUS_SCALE = 1.2
/** …and how much darker it is drawn meanwhile (Cytoscape's `background-blacken`,
 *  0 = its own colour, 1 = black). Twenty percent larger alone was easy to miss
 *  among a column of same-coloured boxes; a shade darker makes it the one that
 *  stands out, whatever its colour (company, person, group). */
export const FOCUS_DARKEN = 0.28
const FOCUS_BASE = '_focusBase'
// Cytoscape's animation runtime accepts `spring(tension, friction)` (a
// Runge-Kutta spring sized to the animation's duration) but its type
// definitions list only the named/cubic-bezier easings — hence the cast.
const FOCUS_SPRING = 'spring(420, 18)' as unknown as cytoscape.Css.TransitionTimingFunction

interface FocusBase { padding: number; fontSize: number; textMaxWidth: number }

/**
 * Emphasise the node whose owner/subsidiary row is in focus in the panel, and
 * let the previous one go.
 *
 * The node grows by animating its padding, font size AND wrap width by the same
 * factor: every node except the hub sizes to its label (`width: label`), so the
 * box, the text and the border grow together. The wrap width matters as much as
 * the font — left at 120px, a larger font breaks the name onto more lines and the
 * node grows taller and narrower instead of simply larger. The grow uses a spring easing — a small overshoot and settle
 * reads as organic where a linear tween reads as a UI toggle — and the release
 * an ease-out. The value the node had before the first grow is kept in scratch,
 * so a node re-focused while it is still shrinking grows from where the
 * stylesheet puts it, not from a half-animated size. When the release finishes
 * the inline styles are removed, so the stylesheet (importance sizing, the
 * selected border) is back in charge.
 *
 * `animate: false` (prefers-reduced-motion) applies the same sizes instantly.
 * The hub is left alone: it is already the largest thing on screen and is never
 * one of its own panel's rows.
 */
export function applyNodeFocus(cy: cytoscape.Core, prevId: string | null, nextId: string | null,
                               animate: boolean): void {
  if (prevId && prevId !== nextId) releaseNode(cy.getElementById(prevId), animate)
  if (nextId) growNode(cy.getElementById(nextId), animate)
}

function growNode(n: cytoscape.CollectionReturnValue, animate: boolean): void {
  if (n.empty() || !n.isNode() || n.hasClass('center')) return
  n.stop(true)
  let base = n.scratch(FOCUS_BASE) as FocusBase | undefined
  if (!base) {
    base = { padding: n.numericStyle('padding'), fontSize: n.numericStyle('font-size'),
             textMaxWidth: n.numericStyle('text-max-width') }
    n.scratch(FOCUS_BASE, base)
  }
  const target = { padding: base.padding * FOCUS_SCALE, 'font-size': base.fontSize * FOCUS_SCALE,
                   'text-max-width': `${base.textMaxWidth * FOCUS_SCALE}px` }
  n.style({ 'z-index': 10, 'background-blacken': FOCUS_DARKEN })
  if (animate) n.animate({ style: target, easing: FOCUS_SPRING, duration: 480 })
  else n.style(target)
}

function releaseNode(n: cytoscape.CollectionReturnValue, animate: boolean): void {
  if (n.empty() || !n.isNode()) return
  const base = n.scratch(FOCUS_BASE) as FocusBase | undefined
  if (!base) return
  n.stop(true)
  // its own colour back at once: only the box in focus is the darker one, not
  // also the one still shrinking
  n.removeStyle('background-blacken')
  const restore = () => {
    n.removeStyle('padding font-size text-max-width z-index')
    n.removeScratch(FOCUS_BASE)
  }
  if (animate) {
    n.animate({ style: { padding: base.padding, 'font-size': base.fontSize,
                         'text-max-width': `${base.textMaxWidth}px` },
                easing: 'ease-out-cubic', duration: 360, complete: restore })
  } else {
    restore()
  }
}

/**
 * Report the node under the mouse — the other direction of the panel/graph link:
 * the node panel lights up the owner or subsidiary row for it. `null` when the
 * mouse leaves the node. Mouse events only, so a tap on a phone does not
 * trigger it (the phone has the panel's centre line instead).
 */
export function bindNodeHover(cy: cytoscape.Core, onHover: (id: string | null) => void): void {
  cy.on('mouseover', 'node', evt => onHover(evt.target.id()))
  cy.on('mouseout', 'node', () => onHover(null))
}

/** How long a box must be held still before a drag moves it. */
export const HOLD_TO_MOVE_MS = 500

/** Moving a box takes a hold first: HOLD_TO_MOVE_MS still on it, then the
 *  drag. A quick drag on a box pans the picture instead, exactly as a drag on
 *  the background does — in a dense tree there is hardly any background to
 *  grab, and a flick meant to scroll kept carrying a box off with it. A box
 *  held long enough shows a halo (class `movable`) until it is let go; a move
 *  before the hold is up makes the whole gesture a pan. */
export function bindHoldToMove(cy: cytoscape.Core, holdMs = HOLD_TO_MOVE_MS): void {
  let hold: { node: cytoscape.NodeSingular; at: cytoscape.Position; last: cytoscape.Position | null
              timer: ReturnType<typeof setTimeout>; armed: boolean } | null = null
  cy.on('grab', 'node', evt => {
    const node = evt.target as cytoscape.NodeSingular
    if (hold) clearTimeout(hold.timer)
    const p = evt.renderedPosition
    hold = { node, at: { ...node.position() }, last: p ? { x: p.x, y: p.y } : null, armed: false,
             timer: setTimeout(() => { if (hold?.node === node) { hold.armed = true; node.addClass('movable') } }, holdMs) }
  })
  cy.on('drag', 'node', evt => {
    if (!hold || evt.target !== hold.node || hold.armed) return
    clearTimeout(hold.timer)                      // moved before the hold was up: this gesture pans
    const p = evt.renderedPosition
    if (p && hold.last) cy.panBy({ x: p.x - hold.last.x, y: p.y - hold.last.y })
    if (p) hold.last = { x: p.x, y: p.y }
    hold.node.position(hold.at)                    // the box stays; the picture moves under the pointer
  })
  cy.on('free', 'node', evt => {
    if (!hold || evt.target !== hold.node) return
    clearTimeout(hold.timer)
    hold.node.removeClass('movable')
    hold = null
  })
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

interface GraphProps {
  elements: GraphElement[]
  centerId?: string | null
  selectedNode?: NodeData | null
  onNodeClick: (data: NodeData) => void
  onExampleClick?: (example: StartExample) => void
  onClear?: (() => void) | null
  onNavigateTo?: (nodeData: NodeData) => void
  onExpand?: (id: string) => void
  onToast?: (message: string, variant?: string) => void
  expandingId?: string | null
  theme: 'dark' | 'light'
  /** Shared with the node-panel list so one control filters both views. */
  stakeFilter: StakeFilter
  onStakeFilterChange: (filter: StakeFilter) => void
  /** Whether the holdings of earlier reports are drawn. The panel's list keeps
   *  them either way, folded away (utils/staleReason `isEarlierReport`). */
  earlierReports?: boolean
  onEarlierReportsChange?: (shown: boolean) => void
  /** "All levels": the whole subsidiary tree below the centre is loaded, not
   *  only its first level (both are drawn as a tree). Shared with the panel,
   *  which indents its list. */
  allLevels?: boolean
  onAllLevelsChange?: (on: boolean) => void
  /** Which reading of a holding is on screen — ownership or voting power
   *  (utils/stakeView); the switch is in the Filters panel. */
  stakeView?: StakeView
  onStakeViewChange?: (view: StakeView) => void
  /** The day the graph shows (time travel), YYYY-MM-DD; null = the present. */
  asOf?: string | null
  /** A year chosen (as its 31 December) or null = back to the present. */
  onAsOfChange?: (asOf: string | null) => void
  /** The country the SEARCH is scoped to ('' = all), set in the Filters panel. */
  country?: string
  onCountryChange?: (country: string) => void
  countries?: { country: string; count: number }[]
  /** Node whose row is in focus in the node panel — grown slightly (see applyNodeFocus). */
  focusedId?: string | null
  /** Called with the id of the node under the mouse, null when it leaves (see bindNodeHover). */
  onNodeHover?: (id: string | null) => void
}

const NO_COUNTRIES: { country: string; count: number }[] = []

/** A node already on the canvas keeps the data it was added with; a namesake
 *  arriving (or leaving) changes its label all the same — "Perfect Corp."
 *  becomes "Perfect Corp. (Japan)" once the US one is expanded next to it. */
export function syncLabels(cy: cytoscape.Core, elements: GraphElement[]): void {
  for (const el of elements) {
    if ('source' in el.data) continue
    const node = cy.$id(el.data.id)
    if (node.nonempty() && node.data('label') !== el.data.label) node.data('label', el.data.label)
  }
}

/** The reading the elements are in — ownership or voting power — as their
 *  holdings carry it (utils/stakeView); null where none does. An element
 *  already on the canvas keeps the data it was added with, so when the
 *  reading changes every line's number, label, width and colour is stale:
 *  the canvas is then drawn anew, as for a new centre. Read off the ELEMENTS,
 *  not the switch: the switch flips at once and its elements arrive later. */
export function readingOf(elements: GraphElement[]): 'ownership' | 'voting' | null {
  for (const el of elements) {
    const d = el.data
    if ('source' in d && d.edgeType === 'owns' && d.stakeView) return d.stakeView
  }
  return null
}

/** What the minimum stake can judge on this graph: the holdings that state a
 *  percentage, out of the holdings there are. A line of votes stands beside its
 *  holding's own and a party's to its voting group is no holding: neither counts. */
export function statedStakes(elements: GraphElement[]): { stated: number; total: number } {
  const owns = elements.map(el => el.data).filter((d): d is EdgeData => 'source' in d && d.edgeType === 'owns')
  return { stated: owns.filter(d => d.stakePct != null).length, total: owns.length }
}

/** How many holdings of earlier reports the graph has, drawn or left out: of
 *  those the minimum stake and the day leave, as the panel counts its own. */
export function countEarlierReports(
  elements: GraphElement[],
  filter: StakeFilter,
  centerId: string | null,
  asOf: string | null = null,
): number {
  return classifyElements(elements, filter, centerId, asOf).visible
    .filter(({ data: d }) => 'source' in d && d.edgeType === 'owns' && isEarlierReport(tenureOfEdge(d), asOf)).length
}

/** The lines beside the pointer over a node: a company's facts in the words of
 *  the panel, a person's description. */
export function nodeTooltip(d: NodeData, t: TFunction, language: string, canExpand: boolean): string[] {
  const lines: string[] = [d.label]
  const company = d.nodeType === 'entity' ? d.raw as Entity | undefined : undefined
  if (company) {
    // its other name (legal or Latin), where it has one
    const other = displayName(company).secondary
    if (other && other !== d.label) lines.push(other)
  }
  if (d.entitySubtype)   lines.push(d.entitySubtype.charAt(0).toUpperCase() + d.entitySubtype.slice(1))
  if (company) {
    const facts: [string, string | number | null | undefined][] = [
      ['panel.country', company.country], ['panel.founded', company.founded],
      ['panel.revenue', revenueText(company, language)], ['panel.employees', employeesText(company, language)],
    ]
    for (const [key, fact] of facts) if (fact) lines.push(`${t(key)}: ${fact}`)
  }
  const description = d.raw?.description
  if (description)       lines.push(description.slice(0, 80) + (description.length > 80 ? '…' : ''))
  if (d.nodeType === 'entity' && canExpand) lines.push(t('graph.expandHint'))
  return lines
}

/** The lines beside the pointer over a line: a role, or what kind of holding
 *  it is, its percentage in the reading shown and the votes. A percentage of
 *  one share class says of which, the least a holder has says that it is, and
 *  one a filer reports for others too says so, as the panel's row does. */
export function edgeTooltip(d: EdgeData, t: TFunction): string[] {
  if (d.edgeType === 'role') return [`${t('tooltip.role')}: ${d.label}`]
  const lines: string[] = []
  if (d.ownershipType)     lines.push(`${t('tooltip.type')}: ${d.ownershipType}`)
  if (d.stakePct != null) {
    const pct = d.ofClass ? t('panel.classPart', { pct: d.stakePct, cls: d.ofClass.name ?? t('panel.oneClass') })
      : d.partial ? t('ownershipType.atLeast', { pct: d.stakePct }) : `${d.stakePct}%`
    lines.push(`${t('tooltip.stake')}: ${pct}${d.others ? ` (${t('panel.withOthers', { count: d.others })})` : ''}`)
  }
  if (d.votingPowerPct != null) lines.push(`${t('tooltip.votingPower')}: ${d.votingPowerPct}%`)
  return lines
}

const Graph = forwardRef<GraphHandle, GraphProps>(function Graph(
  { elements: rawElements, centerId, selectedNode, onNodeClick, onExampleClick, onClear, onNavigateTo, onExpand, expandingId, theme, stakeFilter, onStakeFilterChange, earlierReports = true, onEarlierReportsChange, allLevels = false, onAllLevelsChange, stakeView = 'ownership', onStakeViewChange, asOf = null, onAsOfChange, country = '', onCountryChange, countries = NO_COUNTRIES, focusedId = null, onNodeHover }: GraphProps,
  ref
) {
  const { t, i18n } = useTranslation()
  const belowLabel = useCallback((n: number) => t('graph.below', { count: n }), [t])
  // Two companies of one name on the canvas carry their country after it
  // ("Agrointegral Andina S.A.S. (Ecuador)") — before the layout measures them.
  // Names told apart, then each holding's line label completed with what hangs
  // below the company it reaches — the same wording as the panel's chip.
  const otherReading = useCallback((pct: number, atLeast?: boolean | null) => t('graph.labelOwns', { pct: atLeast ? `≥ ${pct}` : pct }), [t])
  const elements = useMemo(
    () => withLineLabels(withOtherReading(relabelNamesakes(rawElements, i18n.language), otherReading), belowLabel),
    [rawElements, i18n.language, belowLabel, otherReading])
  const containerRef    = useRef<HTMLDivElement>(null)
  const cyRef           = useRef<cytoscape.Core | null>(null)
  const prevCenterIdRef = useRef<string | null | undefined>(null)
  const layoutModeRef = useRef<boolean>(allLevels)   // the mode the elements on screen belong to (sets the zoom floor)
  const readingRef = useRef<'ownership' | 'voting' | null>(null)   // the reading the elements on screen are in
  const prevFocusIdRef  = useRef<string | null>(null)
  // The handlers are bound once when the graph is created; a ref keeps them
  // calling the current callback rather than the one from the first render.
  const onNodeHoverRef  = useRef(onNodeHover)
  onNodeHoverRef.current = onNodeHover
  const [tooltip, setTooltip]     = useState<TooltipState | null>(null)
  const [examples, setExamples]   = useState(() => pickRandom(START_EXAMPLES, 3))
  const [taglineIdx, setTaglineIdx] = useState(0)
  const [stats, setStats]         = useState<StatsResponse | null>(null)

  useEffect(() => {
    const id = setInterval(() => setExamples(pickRandom(START_EXAMPLES, 3)), 60_000)
    return () => clearInterval(id)
  }, [])

  // Data-scale counts for the welcome screen (best-effort — hidden if unavailable).
  useEffect(() => untilAnswered(getStats, setStats), [])

  useEffect(() => {
    const id = setInterval(() => setTaglineIdx(i => 1 - i), 30_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    cyRef.current = cytoscape({
      container: containerRef.current,
      style: buildStylesheet(theme),
      layout: { name: 'preset' },
      userZoomingEnabled: true,
      userPanningEnabled: true,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
    })

    const cy = cyRef.current

    cy.on('tap', 'node', (evt) => {
      onNodeClick(evt.target.data() as NodeData)
    })

    // A dragged node takes its right-angled tree lines with it.
    cy.on('drag', 'node', (evt) => {
      evt.target.connectedEdges().forEach((edge: cytoscape.EdgeSingular) => {
        const route = edge.scratch('_route') as Route | null
        if (route) routeEdge(edge, route)
      })
      // …and a free line's label keeps clear of both its nodes
      placeEdgeLabels(evt.target.connectedEdges())
    })

    cy.on('dblclick', 'node', (evt) => {
      const nodeData = evt.target.data() as NodeData
      if (nodeData.nodeType === 'entity') {
        onExpand?.(nodeData.id)
      } else {
        onNavigateTo?.(nodeData)
      }
    })

    cy.on('mouseover', 'node', (evt) => {
      const me  = evt.originalEvent as MouseEvent
      setTooltip({ x: me.clientX, y: me.clientY, lines: nodeTooltip(evt.target.data(), t, i18n.language, !!onExpand) })
    })

    bindNodeHover(cy, id => onNodeHoverRef.current?.(id))
    bindHoldToMove(cy)

    cy.on('mouseover', 'edge', (evt) => {
      const me  = evt.originalEvent as MouseEvent
      const lines = edgeTooltip(evt.target.data(), t)
      if (lines.length > 0) setTooltip({ x: me.clientX, y: me.clientY, lines })
    })

    cy.on('mousemove', (evt) => {
      const me = evt.originalEvent as MouseEvent
      if (evt.target === cy) {
        setTooltip(null)
      } else {
        setTooltip(prev => prev ? { ...prev, x: me.clientX, y: me.clientY } : null)
      }
    })

    // Mobile: clear tooltip on tap outside a node/edge, or when panning/zooming
    cy.on('tap', (evt) => { if (evt.target === cy) setTooltip(null) })
    cy.on('pan zoom', () => setTooltip(null))

    return () => cy.destroy()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    cy.style(buildStylesheet(theme) as cytoscape.StylesheetStyle[])
  }, [theme])

  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    cy.nodes().removeClass('expanding')
    if (expandingId) cy.$id(expandingId).addClass('expanding')
  }, [expandingId])

  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return

    if (elements.length === 0) {
      cy.elements().remove()
      return
    }

    const centerChanged = centerId !== prevCenterIdRef.current
    prevCenterIdRef.current = centerId
    // … and a changed reading (ownership ↔ voting power) is a new picture too
    const reading = readingOf(elements)
    const readingChanged = reading !== readingRef.current
    readingRef.current = reading
    const existingIds = new Set(cy.elements().map(el => el.id()))
    const { isReset, toAdd, toRemove, dropped } = diffElements(existingIds, elements, centerChanged || readingChanged)
    if (dropped.length > 0) console.warn('Graph: left out elements whose ends are missing or ids repeat', dropped)
    // The mode follows the ELEMENTS, not the switch: the switch flips at once,
    // its elements arrive a moment later, and re-fitting the old elements to
    // the new mode's zoom floor in between made the picture swell before every
    // change. Adopted here, when the elements that belong to it land.
    const modeChanged = layoutModeRef.current !== allLevels
    layoutModeRef.current = allLevels

    if (isReset) {
      cy.elements().remove()
      cy.add(toAdd as cytoscape.ElementDefinition[])
    } else {
      if (toAdd.length === 0 && toRemove.length === 0 && !modeChanged) return
      // Edges first: removing a node takes its edges with it, and removing an
      // already-removed edge afterwards would be a lookup of nothing.
      for (const id of toRemove) cy.$id(id).remove()
      cy.add(toAdd as cytoscape.ElementDefinition[])
    }
    syncLabels(cy, elements)

    // Mark the hub BEFORE laying out and fitting: node.center is a fixed 240px
    // box, much wider than its label, and fitting with the base width first
    // left a lone company (Al Jazeera Media Network — no owners or
    // subsidiaries) zoomed to maxZoom, then widened past the viewport edges.
    // Fit must see the real size. (The effect below re-marks on a centre-only
    // change; this covers the fresh-graph fit.)
    cy.nodes().removeClass('center')
    if (centerId) cy.$id(centerId).addClass('center')

    // Step 1: run concentric layout — this reliably fits the viewport (proven to work).
    // Step 2: on layoutstop, instantly move nodes to arc positions while viewport stays correct.
    // A whole tree is far wider than one ring of subsidiaries — Chubb's nine
    // levels ran off both edges because the fit stopped at the usual floor.
    cy.minZoom(allLevels ? TREE_MIN_ZOOM : MIN_ZOOM)
    const { positions, tree } = layoutGraph(elements, centerId ?? null, measureWith(cy), aspectOf(cy))
    const place = () => {
      if (positions.size === 0) return
      cy.nodes().forEach(node => {
        const p = positions.get(node.id())
        if (p) node.position(p)
      })
      applyTreeRoutes(cy, tree)
      placeEdgeLabels(cy.edges())
      fitGraph(cy)
    }
    // The same company with more or fewer elements (a node expanded, "all
    // levels" switched): go straight to the final positions. The concentric
    // pass below fits the viewport to a ring first, and on a graph that is
    // already on screen that showed as the whole picture swelling for a moment
    // before settling.
    if (!isReset) {
      cy.batch(place)
      return
    }
    const layout = cy.layout({
      name: 'concentric',
      animate: false,
      fit: true,
      padding: 80,
      concentric: (node: cytoscape.NodeSingular) =>
        (centerId && node.id() === centerId) ? 10 : 1,
      levelWidth: () => 1,
    })
    layout.on('layoutstop', place)
    layout.run()
    // not on `allLevels`: the elements that belong to the new mode land a moment
    // after the switch, and only then is it adopted (see modeChanged)
  }, [elements, centerId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Mark the focused (centered) node so the stylesheet can render it larger. Runs after
  // the element-building effect above (source order), so the node is present.
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    cy.nodes().removeClass('center')
    if (centerId) cy.$id(centerId).addClass('center')
  }, [centerId, elements])

  // One classification for the canvas, the exported picture and the buttons: what
  // is drawn, and what is drawn dimmed — because the sources do not document it
  // for the chosen day, or because no source confirms it any more.
  const classified = useMemo(() => classifyElements(elements, stakeFilter, centerId ?? null, asOf, earlierReports),
                             [elements, stakeFilter, centerId, asOf, earlierReports])
  const drawn = useMemo(() => new Set(classified.visible.map(el => el.data.id)), [classified])

  // Hide ownership below the chosen band; hide nodes left with nothing — and
  // RE-PLACE the survivors. The arc positions were computed for the full node
  // set, so filtering used to leave four owners marooned at their original
  // slots on the far left and right with a gulf between them (Alphabet under
  // ≥1%). Recomputing the arc over the visible elements closes the ranks, and
  // a fit keeps the smaller graph filling the viewport.
  useEffect(() => {
    const cy = cyRef.current
    if (!cy || elements.length === 0) return
    const { visible, unknownEdges, unknownNodes, staleEdges, staleNodes } = classified
    cy.elements().forEach(ele => {
      ele.style('display', drawn.has(ele.id()) ? 'element' : 'none')
      ele.toggleClass('unknown', unknownEdges.has(ele.id()) || unknownNodes.has(ele.id()))
      ele.toggleClass('stale', staleEdges.has(ele.id()) || staleNodes.has(ele.id()))
    })

    cy.minZoom(layoutModeRef.current ? TREE_MIN_ZOOM : MIN_ZOOM)
    // The tree is laid out, routed and judged on the VISIBLE elements (the
    // stake filter's and the day's), once: judged on everything, a 0.1 %
    // holder the filter hides could still make the 99.9 % holder's line
    // "redundant", and the company was left with no line at all.
    const { positions, tree } = layoutGraph(visible, centerId ?? null, measureWith(cy), aspectOf(cy))
    if (positions.size > 0) {
      cy.nodes().forEach(node => {
        const p = positions.get(node.id())
        if (p && node.style('display') !== 'none') node.position(p)
      })
      applyTreeRoutes(cy, tree)
      placeEdgeLabels(cy.edges())
      // a line the tree makes redundant stays hidden whatever the filter says
      // (the display set above is a bypass, which outranks the class's rule)
      cy.edges('.implied').style('display', 'none')
      fitGraph(cy)
    }
  }, [classified, drawn, elements, centerId])

  const centerLabel = elements.find(el => 'id' in el.data && el.data.id === centerId)
    ?.data.label ?? 'graph'

  // Grow the node whose panel row is in focus; shrink the one before it.
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    applyNodeFocus(cy, prevFocusIdRef.current, focusedId, !prefersReducedMotion())
    prevFocusIdRef.current = focusedId
  }, [focusedId])

  useImperativeHandle(ref, () => ({
    exportPng: async () => {
      const cy = cyRef.current
      if (!cy) return
      const uri = cy.png({ output: 'base64uri', bg: token('page', theme), full: true, scale: EXPORT_SCALE })
      // The graph in a white frame with the logo and the name on it; the bare
      // graph when the page cannot compose it (no canvas, image blocked).
      const [graph, logo] = await Promise.all([loadImage(uri), loadImage(LOGO_SRC)])
      let href = uri
      if (graph) {
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const lang = i18n.language
          const today = new Intl.DateTimeFormat(lang, { dateStyle: 'long' }).format(new Date())
          const date = asOf ? `${t('asOf.chip', { year: asOfYear(asOf) })} · ${today}` : today
          // the legend for what is drawn: the stake filter's and the day's survivors
          const { visible, staleEdges, unknownEdges } = classified
          const faint = { unconfirmed: staleEdges.size > 0, undocumented: unknownEdges.size > 0, opacity: DIM_EDGE }
          const filters = `${t('graph.levelsLabel')}: ${t(allLevels ? 'graph.levelsAll' : 'graph.levelsDirect')}`
            + (earlierReports ? '' : ` · ${t('panel.earlierReports')}: ${t('graph.earlierHidden')}`)
            + ` · ${t('graph.filterTitle')}: ${filterLabel(stakeFilter, t('graph.filterAny'))}`
          const text: ExportText = {
            title: centerLabel, date, legend: legendItems(visible, t, theme, faint), filters, link: window.location.href,
            fontFamily: getComputedStyle(document.body).fontFamily || 'sans-serif', theme,
          }
          const layout = exportLayout({ w: graph.naturalWidth, h: graph.naturalHeight }, EXPORT_SCALE, wordsNeed(ctx, text).all)
          canvas.width = layout.width
          canvas.height = layout.height
          drawExport(ctx, layout, { graph, logo }, text)
          href = canvas.toDataURL('image/png')
        }
      }
      const a = document.createElement('a')
      a.href = href
      a.download = `${centerLabel}.png`
      a.click()
    },
  }), [theme, centerLabel, asOf, t, i18n.language, classified, stakeFilter, allLevels, earlierReports])

  const stakeCoverage = useMemo(() => statedStakes(elements), [elements])
  const earlierCount = useMemo(() => countEarlierReports(elements, stakeFilter, centerId ?? null, asOf),
                               [elements, stakeFilter, centerId, asOf])

  // a box a filter hides has nothing to expand on the canvas
  const showNodeActions = !!selectedNode
    && selectedNode.id !== centerId
    && drawn.has(selectedNode.id)

  return (
    <div className="graph-wrapper">
      <div ref={containerRef} className="graph-canvas" onMouseLeave={() => setTooltip(null)} />

      {elements.length === 0 && (
        <div className="graph-welcome">
          <div className="graph-welcome__logo">Owlgraph</div>
          <p key={taglineIdx} className="graph-welcome__tagline">
            {taglineIdx === 0 ? t('graph.tagline') : t('graph.tagline2')}
          </p>
          {stats && (
            <div className="graph-welcome__stats">
              <span>{stats.companies.toLocaleString(i18n.language)} {t('graph.statCompanies')}</span>
              <span>{stats.people.toLocaleString(i18n.language)} {t('graph.statPeople')}</span>
              {/* Two and two on a phone. See .graph-welcome__break — it collapses
                  on desktop, where the four still read as one line. */}
              <div className="graph-welcome__break" />
              <span>{stats.relationships.toLocaleString(i18n.language)} {t('graph.statRelationships')}</span>
              <span>{stats.sources.toLocaleString(i18n.language)} {t('graph.statSources')}</span>
            </div>
          )}
          <div className="graph-welcome__chips">
            {examples.map((example, i) => (
              <Fragment key={example.id}>
                {/* Two, then the third on its own row — same break as the stats. */}
                {i === 2 && <div className="graph-welcome__break" />}
                <button
                  className="graph-welcome__chip"
                  onClick={() => onExampleClick?.(example)}
                >
                  {example.label}
                </button>
              </Fragment>
            ))}
          </div>
        </div>
      )}

      {elements.length > 0 && (
        <div className="graph-actions">
          {/* Ownership or voting power: a way of READING the graph, not a
              filter of what it shows — at the top of this corner, where the
              map has its Registered / Headquarters switch; Expand beside it
              on a wide screen and below it on a phone, Clear always on the
              line below (the user, 2026-12-03). */}
          {onStakeViewChange && <StakeViewSwitch view={stakeView} onChange={onStakeViewChange} />}
          {/* One action: Expand graph. Centring on a box is the panel row's
              click (and a person's double-click); the button for it only
              repeated that and crowded the corner. */}
          {showNodeActions && (
            <button
              className="graph-action-btn"
              onClick={() => onExpand?.(selectedNode!.id)}
              disabled={expandingId === selectedNode!.id}
            >
              <FiPlusCircle /> {t('graph.expandGraph')}
            </button>
          )}
          {/* Clear is always on the line below (the user, 2026-12-03) */}
          <div className="graph-actions__break" aria-hidden="true" />
          {onClear && (
            <button className="graph-action-btn graph-action-btn--clear" onClick={onClear}
                    title={t('graph.clear')} aria-label={t('graph.clear')}>
              <FiX /> <span className="graph-action-btn__label">{t('graph.clear')}</span>
            </button>
          )}
        </div>
      )}


      {/* One button for everything that decides WHAT is shown. Also without a
          graph: the country scopes the search, which starts on the empty canvas. */}
      <GraphFilters hasGraph={elements.length > 0}
                    stake={stakeFilter} onStakeChange={onStakeFilterChange}
                    stated={stakeCoverage.stated} total={stakeCoverage.total}
                    allLevels={allLevels} onAllLevelsChange={onAllLevelsChange}
                    earlierReports={earlierReports} onEarlierReportsChange={onEarlierReportsChange} earlierCount={earlierCount}
                    asOf={asOf} onAsOfChange={onAsOfChange} centerId={centerId}
                    country={country} onCountryChange={onCountryChange} countries={countries} />

      {tooltip && (
        <div className="graph-tooltip" style={{ left: tooltip.x + 14, top: tooltip.y + 14 }}>
          {tooltip.lines.map((line, i) => (
            <div key={i} className={i === 0 ? 'graph-tooltip__title' : 'graph-tooltip__row'}>{line}</div>
          ))}
        </div>
      )}
    </div>
  )
})

export default Graph
