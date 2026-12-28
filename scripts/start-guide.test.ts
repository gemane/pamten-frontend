/**
 * The README's "Getting started" and the pages beside it agree with what the repository has, or
 * a newcomer is the first to find out (backend findings item 447): until December 2026 it asked for a settings
 * file that git would have committed, and did not say how to run the tests.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const README = read('README.md')
const CI = read('.github/workflows/ci.yml')
const EXAMPLE = read('.env.example')

const part = (title: string) => README.split(`\n## ${title}\n`)[1].split('\n## ')[0]
/** The commands of each block, without the remarks. */
const blocks = [...part('Getting started').matchAll(/```bash\n([\s\S]*?)```/g)]
  .map(([, block]) => block.split('\n').map(line => line.split('  #')[0].trim()).filter(Boolean))

describe('the start guide', () => {
  it('goes from the packages to the running page, and on to an own backend', () => {
    expect(blocks.slice(0, 2)).toEqual([['npm ci', 'npm run dev'], ['cp .env.example .env', 'npm run dev']])
  })

  it('names what CI runs before a merge, all of it and in that order', () => {
    const job = CI.split('\n  audit:')[0]
    const runs = [...job.matchAll(/^ +run: (.+)$/gm)].map(([, command]) => command)
    expect(blocks[2]).toHaveLength(4)
    expect(runs).toEqual(['npm ci', ...blocks[2]])
  })

  it('asks for the Node that CI has', () => {
    const versions = new Set([...CI.matchAll(/node-version: (\d+)/g)].map(([, version]) => version))
    expect([...versions]).toEqual([part('Getting started').match(/You need Node (\d+)/)?.[1]])
  })

  it('has a settings file that points at this computer, with every variable explained', () => {
    const names = [...EXAMPLE.matchAll(/^([A-Z_]+)=(.*)$/gm)]
    expect(names.map(([, name]) => name)).toEqual(['VITE_API_URL', 'VITE_FEEDBACK_EMAIL'])
    expect(names[0][2]).toBe('http://localhost:8000')
    for (const [, name] of names) expect(part('Environment variables')).toContain(`\`${name}\``)
  })

  it('no settings file of one\'s own can be committed', () => {
    expect(read('.gitignore').split('\n')).toEqual(expect.arrayContaining(['.env', '.env.*', '!.env.example']))
  })

  it('names only files and folders there are', () => {
    const [, tree] = part('Project structure').split('```')
    let folder = ''
    const named = tree.split('\n').flatMap(line => {
      const [, inside, name] = line.match(/^([├└]── )?([\w./]+)/) ?? []
      if (!name) return []
      if (!inside) folder = name
      return [inside ? folder + name : name]
    })
    expect(named.length).toBeGreaterThan(10)
    expect(named.filter(path => !existsSync(join(root, path)))).toEqual([])
  })
})

describe('the pages beside the code', () => {
  const pages = [...readdirSync(root), ...readdirSync(join(root, 'docs')).map(name => `docs/${name}`)]
    .filter(name => name.endsWith('.md'))
  const headings = (file: string) => new Set([...read(file).replace(/```[\s\S]*?```/g, '').matchAll(/^#+ (.+)$/gm)]
    .map(([, heading]) => heading.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s/g, '-')))

  it.each(pages)('%s: every link leads somewhere', page => {
    const text = read(page).replace(/```[\s\S]*?```|`[^`\n]*`/g, '')
    for (const [link, target, heading] of text.matchAll(/\]\((?!https?:|mailto:)([^)#\s]*)(?:#([^)\s]+))?\)/g)) {
      const file = target ? join(dirname(page), target) : page
      expect(existsSync(join(root, file)), link).toBe(true)
      if (heading) expect([...headings(file)], link).toContain(heading)
    }
  })

  it('an assistant is given the commands of the guide, and a test file there is', () => {
    const notes = read('AGENTS.md')
    for (const command of blocks[2].filter(c => c !== 'npm test')) expect(notes).toContain(`\n${command}\n`)
    expect(existsSync(join(root, notes.match(/npx vitest run (\S+)/)![1]))).toBe(true)
    expect(read('CLAUDE.md')).toBe('@AGENTS.md\n')
  })
})
