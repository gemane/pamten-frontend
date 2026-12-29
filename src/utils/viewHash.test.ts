import { describe, it, expect } from 'vitest'
import { buildHash, parseHash, type ViewState } from './viewHash'

describe('buildHash', () => {
  it('encodes plain tabs', () => {
    expect(buildHash({ tab: 'graph' })).toBe('#graph')
    expect(buildHash({ tab: 'map' })).toBe('#map')
    expect(buildHash({ tab: 'scraper' })).toBe('#scraper')
    expect(buildHash({ tab: 'settings' })).toBe('#settings')
  })

  it('encodes a centered entity and person', () => {
    expect(buildHash({ tab: 'graph', entityId: 'abc-123', entityType: 'entity' }))
      .toBe('#graph/e/abc-123')
    expect(buildHash({ tab: 'graph', entityId: 'p-9', entityType: 'person' }))
      .toBe('#graph/p/p-9')
  })

  it('encodes a selected map country, uri-escaping it', () => {
    expect(buildHash({ tab: 'map', country: 'AT' })).toBe('#map/c/AT')
    expect(buildHash({ tab: 'map', country: 'United States' }))
      .toBe('#map/c/United%20States')
  })

  it('encodes the company whose subsidiaries the map is listing', () => {
    expect(buildHash({ tab: 'map', nodeId: 'e-msft' })).toBe('#map/n/e-msft')
    expect(buildHash({ tab: 'map', nodeId: 'lei:213800/X' })).toBe('#map/n/lei%3A213800%2FX')
  })

  it('puts the company ahead of a selected country', () => {
    // The panel shows it that way round: a company's subsidiary list replaces the
    // country list, so the URL has to describe the view that is actually on screen.
    expect(buildHash({ tab: 'map', nodeId: 'e-msft', country: 'US' })).toBe('#map/n/e-msft')
  })

  it('ignores a node on non-map tabs', () => {
    expect(buildHash({ tab: 'graph', nodeId: 'e-msft' })).toBe('#graph')
  })

  it('ignores entity on non-graph tabs and country on non-map tabs', () => {
    expect(buildHash({ tab: 'map', entityId: 'x' })).toBe('#map')
    expect(buildHash({ tab: 'graph', country: 'AT' })).toBe('#graph')
  })

  it('falls back to graph for unknown tabs', () => {
    expect(buildHash({ tab: 'bogus' })).toBe('#graph')
  })
})

describe('parseHash', () => {
  it('round-trips every buildHash form', () => {
    const views: ViewState[] = [
      { tab: 'graph' },
      { tab: 'graph', entityId: 'abc-123', entityType: 'entity' },
      { tab: 'graph', entityId: 'p-9', entityType: 'person' },
      { tab: 'map' },
      { tab: 'map', country: 'United States' },
      { tab: 'scraper' },
      { tab: 'settings' },
    ]
    for (const v of views) {
      expect(parseHash(buildHash(v))).toEqual(v)
    }
  })

  it('defaults to graph home for empty or garbage hashes', () => {
    expect(parseHash('')).toEqual({ tab: 'graph' })
    expect(parseHash('#')).toEqual({ tab: 'graph' })
    expect(parseHash('#nonsense')).toEqual({ tab: 'graph' })
    expect(parseHash('#graph/x/1')).toEqual({ tab: 'graph' })
    expect(parseHash('#map/c/')).toEqual({ tab: 'map' })
  })
})


describe('the coverage tab round-trips', () => {
  it('#coverage parses and rebuilds', () => {
    expect(parseHash('#coverage')).toEqual({ tab: 'coverage' })
    expect(buildHash({ tab: 'coverage' })).toBe('#coverage')
  })
})

describe('"all levels" in the hash', () => {
  it('round-trips on an entity', () => {
    const h = buildHash({ tab: 'graph', entityId: 'x', entityType: 'entity', allLevels: true })
    expect(h).toBe('#graph/e/x/all')
    expect(parseHash(h)).toEqual({ tab: 'graph', entityId: 'x', entityType: 'entity', allLevels: true })
  })
  it('is absent by default', () => {
    expect(buildHash({ tab: 'graph', entityId: 'x', entityType: 'entity' })).toBe('#graph/e/x')
    expect(parseHash('#graph/e/x')).toEqual({ tab: 'graph', entityId: 'x', entityType: 'entity' })
  })
})

describe('time travel in the hash', () => {
  it('round-trips an as-of day on the graph', () => {
    const h = buildHash({ tab: 'graph', entityId: 'lei:1', entityType: 'entity', asOf: '2019-12-31' })
    expect(h).toBe('#graph/e/lei%3A1/asof/2019-12-31')
    expect(parseHash(h)).toEqual({ tab: 'graph', entityId: 'lei:1', entityType: 'entity', asOf: '2019-12-31' })
  })

  it('ignores a malformed day and never writes one', () => {
    expect(parseHash('#graph/e/x/asof/2019')).toEqual({ tab: 'graph', entityId: 'x', entityType: 'entity' })
    expect(buildHash({ tab: 'graph', entityId: 'x', entityType: 'entity', asOf: '2019' })).toBe('#graph/e/x')
  })

  it('has no meaning off the graph tab', () => {
    expect(buildHash({ tab: 'map', country: 'DE', asOf: '2019-12-31' })).toBe('#map/c/DE')
  })
})

describe('"all levels" and the day together', () => {
  it('round-trips both', () => {
    const v = { tab: 'graph', entityId: 'x', entityType: 'entity' as const, allLevels: true, asOf: '2019-12-31' }
    expect(buildHash(v)).toBe('#graph/e/x/all/asof/2019-12-31')
    expect(parseHash('#graph/e/x/all/asof/2019-12-31')).toEqual(v)
  })
})

describe('a link that is cut short or mistyped', () => {
  it('keeps a part it cannot decode, and does not throw', () => {
    expect(parseHash('#graph/e/lei%3')).toEqual({ tab: 'graph', entityId: 'lei%3', entityType: 'entity' })
    expect(parseHash('#graph/p/100%/all')).toEqual({ tab: 'graph', entityId: '100%', entityType: 'person', allLevels: true })
    expect(parseHash('#map/c/United%2')).toEqual({ tab: 'map', country: 'United%2' })
    expect(parseHash('#map/n/%E0%A4%A')).toEqual({ tab: 'map', nodeId: '%E0%A4%A' })
  })
})
