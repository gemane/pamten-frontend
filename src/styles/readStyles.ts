/**
 * The whole stylesheet as one string, for the tests that assert on its text.
 *
 * `src/index.css` only lists the files of `src/styles/` as `@import` lines; this
 * follows them in that order, which is the cascade order the browser sees.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const SRC = join(__dirname, '..')

export function styleFiles(): string[] {
  const manifest = readFileSync(join(SRC, 'index.css'), 'utf-8')
  return [...manifest.matchAll(/@import\s+'\.\/(styles\/[\w-]+\.css)';/g)].map(m => m[1])
}

export function readStyles(): string {
  return styleFiles().map(f => readFileSync(join(SRC, f), 'utf-8')).join('\n')
}
