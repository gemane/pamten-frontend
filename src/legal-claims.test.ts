/**
 * The published notice has to keep matching the code.
 *
 * A privacy notice is the one artefact in the repo that can be falsified by a
 * change somewhere else entirely, silently, with every test still green. It
 * already happened once here: the pages were written when the app counted
 * nothing and said so — "No analytics, no tracking pixels" — and then usage
 * measurement shipped and went live, leaving a promise on the page that the
 * running code contradicted.
 *
 * These tests do not check prose. They tie a claim to the fact that decides it:
 * if `reportEvent` exists in the client, the notice must describe measurement,
 * and the store declarations must not answer "No" to app activity. If
 * measurement is ever removed, they fail the other way and the notice gets
 * simplified back — which is the correct outcome, not a nuisance.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const root = join(__dirname, '..')
const read = (p: string) => readFileSync(join(root, p), 'utf-8')

const api = read('src/services/api.ts')
const privacyEn = read('public/legal/privacy.html')
const privacyDe = read('public/legal/privacy.de.html')
const storeAnswers = read('docs/store-privacy-answers.md')

/** Does the app report usage to the server at all? Everything below follows. */
const measures = /reportEvent/.test(api) && /analytics\/event/.test(api)

describe('what the privacy notice claims about measurement', () => {
  it('is a question the code answers', () => {
    // The premise. If this ever flips, the rest of this file is telling you the
    // notice needs rewriting, not that a test is broken.
    expect(measures).toBe(true)
  })

  for (const [lang, page] of [['English', privacyEn], ['German', privacyDe]] as const) {
    it(`does not promise, in ${lang}, that nothing is counted`, () => {
      // Scoped to the "what we do not collect" paragraph, which is where the
      // promise lived. Searching the whole page for "no analytics" also hits
      // "no analytics company is involved" — a true sentence, and one worth
      // keeping, since what people actually fear is a third party receiving it.
      const claim = /(deliberately do not collect|bewusst nicht erheben)[^]*?<\/p>/.exec(page)
      expect(claim, 'the "what we do not collect" paragraph moved or vanished').not.toBeNull()
      expect(claim![0]).not.toMatch(/analytics|Analyse-Tools/i)
    })

    it(`says what is counted, in ${lang}`, () => {
      // Removing the false claim is not enough — silence about it is its own
      // kind of wrong when the counting is happening.
      expect(page).toMatch(lang === 'German' ? /Zählen, ohne zu beobachten/ : /Counting, without watching/)
    })

    it(`admits the one place a name can be stored, in ${lang}`, () => {
      // The residual risk the record of processing insists on stating: the
      // query column is free text and somebody will search for a person.
      expect(page).toMatch(lang === 'German' ? /Personennamen/ : /person's name/)
    })

    it(`gives the counters a retention period, in ${lang}`, () => {
      expect(page).toMatch(lang === 'German' ? /12 Monate/ : /12 months/)
    })
  }
})

describe('what the app stores declare', () => {
  it('declares the two app-activity types we do collect', () => {
    // Declaring these is a deliberate choice — Play's aggregation exclusion
    // arguably covers us — and the reasoning is written beside them.
    //
    // Asserted per type, not "no App activity row says No": the row for
    // installed apps and user-generated content says No and should, so a blanket
    // check would forbid a true answer.
    expect(storeAnswers).toMatch(/App activity → \*\*In-app search history\*\*[^|]*\|\s*\*\*Yes\*\*/)
    expect(storeAnswers).toMatch(/App activity → \*\*App interactions\*\*[^|]*\|\s*\*\*Yes\*\*/)
  })

  it('declares the same thing to Apple, as not linked to you', () => {
    // "Not linked" is accurate — there is no identifier on the row to link it
    // to — but it must appear, not be omitted as "not collected".
    expect(storeAnswers).toMatch(/\*\*Data not linked to you:\*\*\s*\n\s*\n\| Category/)
    expect(storeAnswers).toMatch(/Product Interaction/)
  })

  it('no longer lists usage data among what is not collected', () => {
    const notCollected = /Everything else — ([^]*?) — is \*\*not collected\*\*/.exec(storeAnswers)
    expect(notCollected, 'the "everything else" sentence moved or vanished').not.toBeNull()
    expect(notCollected![1]).not.toMatch(/Usage Data/)
    expect(notCollected![1]).not.toMatch(/Search History/)
  })

  it('still says no third-party analytics SDK, which remains true', () => {
    // First-party counting into our own database is not an SDK, and the
    // distinction is one an app reviewer will check.
    expect(storeAnswers).toMatch(/no analytics SDK|third-party analytics SDKs/i)
  })
})

describe('what the notice says about the address somebody comes from', () => {
  /** The page promises that no IP address is logged against an account. The server keeps a hash of
   *  one all the same, in two places: with a failed sign-in or a requested email, so that nobody
   *  guesses passwords or floods an inbox, and with a report, so that the same one is not filed
   *  twice, until the report is closed. Deleting an account takes both away. */
  const deletion = read('public/legal/delete-account.html')

  it('is a question the deletion page answers', () => {
    expect(deletion).toMatch(/rate-limit counters/)
    expect(deletion).toMatch(/Reports you filed[^]*?no longer be connected to you/)
  })

  const text = (page: string, selector: string) =>
    [...new DOMParser().parseFromString(page, 'text/html').querySelectorAll(selector)].map(e => e.textContent!.replace(/\s+/g, ' '))

  for (const [lang, page, says] of [
    ['English', privacyEn, {
      attempts: /^Failed sign-ins and requested emails/, hash: /hash \(made with a secret key\) in place of the email address and the IP address/,
      days: /about two days/, reports: /^Reports you submit/, withReport: /hash of your IP address/,
      kept: /^Reports[^]*hash of your IP address goes earlier: as soon as we have dealt with the report/,
      promise: /We do not log your IP address[^]*In two places a hash of the address is kept: with a failed sign-in[^.]*with a report you send, until we have dealt with it/ }],
    ['German', privacyDe, {
      attempts: /^Fehlgeschlagene Anmeldungen und angeforderte E-Mails/, hash: /Hash \(mit einem geheimen Schlüssel gebildet\) anstelle der E-Mail-Adresse und der IP-Adresse/,
      days: /etwa zwei Tage/, reports: /^Von Ihnen gemeldete Datenfehler/, withReport: /Hash Ihrer IP-Adresse/,
      kept: /^Meldungen[^]*Hash Ihrer IP-Adresse löschen wir früher: sobald wir die Meldung bearbeitet haben/,
      promise: /Wir protokollieren Ihre IP-Adresse[^]*An zwei Stellen bewahren wir einen Hash der Adresse auf: bei fehlgeschlagenen Anmeldungen[^.]*bei einer Meldung, die Sie uns schicken, bis wir sie bearbeitet haben/ }],
  ] as const) {
    it(`lists what is kept of a failed sign-in, and for how long, in ${lang}`, () => {
      expect(text(page, '#part1 ~ table td').find(cell => says.attempts.test(cell))).toMatch(says.hash)
      expect(text(page, 'li').find(item => says.attempts.test(item))).toMatch(says.days)
    })

    it(`lists what is kept with a report, and for how long, in ${lang}`, () => {
      expect(text(page, '#part1 ~ table td').find(cell => says.reports.test(cell))).toMatch(says.withReport)
      expect(text(page, 'li').filter(item => says.kept.test(item))).toHaveLength(1)
    })

    it(`names both places beside the promise, in ${lang}`, () => {
      expect(text(page, 'p.note').join('\n')).toMatch(says.promise)
    })
  }
})

describe('what the notice says about a birth date', () => {
  it('does not claim the date is never shown', () => {
    // It was true until the timeline started marking the year of birth.
    expect(privacyEn).not.toMatch(/We do not display it\./)
    expect(privacyDe).not.toMatch(/Angezeigt wird es nicht\./)
  })

  it('says the year is published and the day and month are not', () => {
    expect(privacyEn).toMatch(/day and month[^]*?stay unpublished/)
    expect(privacyDe).toMatch(/Tag und Monat[^]*?bleiben unveröffentlicht/)
  })
})

describe('what the notice says about who else gets to see the data', () => {
  /** The panel shows what a language model read off a filing (`counted_in_*`). Such a filing names
   *  people, so the company that runs the model gets their names, outside the EU: the page has to
   *  name it, and cannot promise that nobody gets person data. */
  const readByAModel = /counted_in_model\?/.test(read('src/types.ts'))

  /** The rows of "services we rely on", each as [provider, what for, where]. */
  const services = (page: string) => {
    const table = new DOMParser().parseFromString(page, 'text/html').querySelector('#services ~ table')
    expect(table, 'the table of services moved or vanished').not.toBeNull()
    return [...table!.querySelectorAll('tr')].slice(1).map(row => [...row.cells].map(c => c.textContent!.replace(/\s+/g, ' ')))
  }

  it('is a question the code answers', () => {
    // No reading by a model any more? Then the row and the sentence come off the page.
    expect(readByAModel).toBe(true)
  })

  for (const [lang, page, abroad] of [['English', privacyEn, /United States[^]*Standard Contractual Clauses/],
                                      ['German', privacyDe, /USA[^]*Standardvertragsklauseln/]] as const) {
    it(`names the model's provider, where the text goes and on what terms, in ${lang}`, () => {
      const row = services(page).find(([provider]) => provider.startsWith('Anthropic'))
      expect(row, 'no row for Anthropic').toBeDefined()
      expect(row![2]).toMatch(abroad)
    })

    it(`does not promise, in ${lang}, that nobody gets person data`, () => {
      expect(page.replace(/\s+/g, ' ')).not.toMatch(/do not share person data with anyone|geben wir Personendaten an niemanden weiter/)
    })

    it(`says it where the people in the data look for it, in ${lang}`, () => {
      // Part 2 is theirs; the list of services stands far below it, after the part on their rights.
      const part2 = page.slice(page.indexOf('id="part2"'), page.indexOf('id="services"'))
      expect(part2).toMatch(/Anthropic/)
      expect(part2).toMatch(/href="#services"/)
    })
  }

  it.each([
    ['English', privacyEn, [/table of a company's owners with its footnotes/, /state about their shares/, /who leaves which post/]],
    ['German', privacyDe, [/Tabelle mit den Eigentümern eines Unternehmens samt Fußnoten/, /zu ihren Aktien machen/, /wer welches Amt abgibt/]],
  ] as const)('names every kind of passage the model gets, in %s', (_, page, passages) => {
    const note = new DOMParser().parseFromString(page, 'text/html').querySelector('#recipients ~ p.note')!.textContent!.replace(/\s+/g, ' ')
    for (const passage of passages) expect(note).toMatch(passage)
  })

  it.each([
    ['English', privacyEn, [/officers, directors and insiders/, /Regulation D/, /report as large shareholders \(Schedule 13D\/G\)/, /investment managers in their own name \(Form 13F\)/]],
    ['German', privacyDe, [/Führungskräften und Insidern/, /Regulation-D-Meldung/, /als Großaktionäre melden \(Schedule 13D\/G\)/, /Vermögensverwalter im eigenen Namen melden \(Form 13F\)/]],
  ] as const)('names every kind of filing a person is taken from, in %s', (_, page, filings) => {
    const rows = [...new DOMParser().parseFromString(page, 'text/html').querySelectorAll('tr')]
    const taken = rows.find(row => row.querySelector('td')?.textContent === 'US SEC EDGAR')!.textContent!.replace(/\s+/g, ' ')
    for (const filing of filings) expect(taken).toMatch(filing)
  })

  it('lists the same services in both languages', () => {
    const names = (page: string) => services(page).map(([provider]) => provider.split(/[ (,]/)[0])
    expect(names(privacyDe)).toEqual(names(privacyEn))
  })
})
