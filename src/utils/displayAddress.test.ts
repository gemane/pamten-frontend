import { describe, it, expect, afterEach } from 'vitest'
import { addressLanguage, displayAddress } from './displayAddress'
import { readerScripts, setViewerLanguages } from './displayName'

// Baidu's head office as GLEIF has it, in both versions (backend findings item 494)
const OWN = '北京市海淀区上地十街10号百度大厦A座, 北京, 100085, CN'
const LATIN = 'Baidu Campus, No. 10, Shangdi 10th Street, Haidian District, Beijing, 100085, CN'

afterEach(() => setViewerLanguages(null))

describe('displayAddress — the address in the viewer\'s order', () => {
  it('puts the Latin version first and the original beneath', () => {
    expect(displayAddress(OWN, LATIN, readerScripts(['de-AT', 'en']))).toEqual({ primary: LATIN, secondary: OWN })
  })

  it('puts the original first for a reader of its script', () => {
    expect(displayAddress(OWN, LATIN, readerScripts(['zh-CN', 'en']))).toEqual({ primary: OWN, secondary: LATIN })
    // reading Korean script alone does not make one a reader of Cyrillic
    expect(displayAddress('Ленинский проспект, Москва, RU', 'Leninskiy Avenue, Moscow, RU', readerScripts(['ko']))?.primary)
      .toBe('Leninskiy Avenue, Moscow, RU')
  })

  it('judges by the letters that are not Latin: a Korean address may hold more Latin ones', () => {
    const sejong = '세종특별자치시 부강면 금호선말길 115, 1층, Sejong Special Autonomous City, 30077, KR'
    expect(displayAddress(sejong, '115 Geumhoseonmal-gil, KR', readerScripts(['ko']))?.primary).toBe(sejong)
  })

  it('shows the original alone where the register has no Latin version', () => {
    for (const none of [undefined, null, '']) expect(displayAddress(OWN, none, readerScripts(['en']))).toEqual({ primary: OWN, secondary: null })
  })

  it('shows one line where the original is in Latin letters already', () => {
    // a city from EDGAR beside the register's own: one city twice, not two scripts
    expect(displayAddress('BEIJING', 'Beijing', readerScripts(['en']))).toEqual({ primary: 'BEIJING', secondary: null })
  })

  it('is null without an address, and trims', () => {
    for (const none of [undefined, null, '', '   ']) expect(displayAddress(none, LATIN)).toBeNull()
    expect(displayAddress('  1 High St ', null)?.primary).toBe('1 High St')
  })

  it('goes by the browser\'s languages', () => {
    setViewerLanguages(['zh-TW'])
    expect(displayAddress(OWN, LATIN)?.primary).toBe(OWN)
    setViewerLanguages(['es'])
    expect(displayAddress(OWN, LATIN)?.primary).toBe(LATIN)
  })
})

describe('addressLanguage — by the country the address ends in', () => {
  it('reads it from the address, not from the company', () => {
    expect(addressLanguage(OWN)).toBe('zh-Hans')
    expect(addressLanguage('港南一丁目７番１号, 東京都 港区, 108-0075, JP')).toBe('ja')
    expect(addressLanguage(LATIN)).toBeUndefined()
  })
})
