/**
 * The dev server stays private and patched.
 *
 * A dev server executes code on the machine it runs on. Started with
 * `--host 0.0.0.0` on vite 8.3.5, ours was taken over through
 * GHSA-p4f5-76q4-ffq7 (remote code execution, vite 8.3.0–8.3.6) within a
 * minute (2026-12-08). Neither `npm audit` nor Dependabot knew the advisory,
 * so the two things that would have stopped it are pinned here.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const root = join(__dirname, '..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const parts = (version: string) => version.split('.').map(n => parseInt(n, 10))
const atLeast = (version: string, floor: string) => {
  const [a, b] = [parts(version), parts(floor)]
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return true
}

describe('the dev server', () => {
  it('runs a vite with the remote-code-execution fix', () => {
    const lock = JSON.parse(read('package-lock.json'))
    expect(atLeast(lock.packages['node_modules/vite'].version, '8.3.7')).toBe(true)
  })

  it('cannot be installed in the affected range', () => {
    const floor = JSON.parse(read('package.json')).devDependencies.vite.replace(/^[\^~]/, '')
    expect(atLeast(floor, '8.3.7')).toBe(true)
  })

  it('compares versions by number, not by text', () => {
    expect(atLeast('8.3.5', '8.3.7')).toBe(false)
    expect(atLeast('8.3.10', '8.3.7')).toBe(true)
    expect(atLeast('8.10.0', '8.3.7')).toBe(true)
    expect(atLeast('9.0.0', '8.3.7')).toBe(true)
  })

  it('is not opened to other machines by the config or a script', () => {
    const config = read('vite.config.ts')
    expect(config).not.toMatch(/allowedHosts\s*:\s*true/)
    expect(config).not.toMatch(/\bhost\s*:\s*(true|['"]0\.0\.0\.0['"]|['"]::['"])/)
    const scripts = Object.values(JSON.parse(read('package.json')).scripts as Record<string, string>)
    for (const script of scripts) expect(script).not.toMatch(/--host\b/)
  })
})
