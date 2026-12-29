/// <reference types="vitest" />
import { createHash } from 'node:crypto'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// @ts-expect-error — a plain .mjs script, shared with the Android build (no types)
import { resolveAppVersion } from './scripts/app-version.mjs'

/** The API behind dev.owlgraph.org: test data, open to everybody for reading. */
export const PUBLIC_DEV_API = 'https://api-dev.owlgraph.org'

/** The scripts that stand in a page itself, as a policy lets them through: by the hash of
 *  their text. Computed, because one was kept by hand here: a second script, which coloured
 *  a phone's top bar, was blocked from its first day (backend findings item 432). */
export const inlineScriptHashes = (html: string): string[] =>
  [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, text]) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`)

// Inject a strict Content-Security-Policy meta tag into the production build.
// Kept out of the dev server so Vite's HMR (eval + websocket) keeps working.
export function cspPlugin(apiUrl: string): Plugin {
  let apiOrigin = ''
  try { apiOrigin = new URL(apiUrl).origin } catch { /* leave empty on bad URL */ }

  const csp = (html: string) => [
    "default-src 'self'",
    ["script-src 'self'", ...inlineScriptHashes(html)].join(' '),
    "style-src 'self' 'unsafe-inline'",
    // logos and portraits come from our own API (GET /media/…/file), which in
    // production is another origin than the site; no Wikimedia host any more —
    // the server fetches, licence-checks and caches them
    `img-src 'self' data:${apiOrigin ? ' ' + apiOrigin : ''}`,
    // tiles.openfreemap.org = the detail map's style, vector tiles, sprites and
    // glyphs, all fetched by MapLibre (nothing loads as an <img>)
    `connect-src 'self'${apiOrigin ? ' ' + apiOrigin : ''} https://tiles.openfreemap.org`,
    // MapLibre decodes tiles in web workers it builds from a blob URL
    "worker-src 'self' blob:",
    "child-src blob:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')

  return {
    name: 'inject-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',              // the scripts as they end up in the page
      handler: html => html.replace(
        '</title>',
        `</title>\n    <meta http-equiv="Content-Security-Policy" content="${csp(html)}">`,
      ),
    },
  }
}

/**
 * Writes the build's version into index.html as `<meta name="app-version">`, so
 * what is deployed can be read without opening the app (`curl -s <site> | grep
 * app-version`), and the release workflow can check the number made it in.
 */
export function versionMetaPlugin(version: string): Plugin {
  return {
    name: 'owlgraph-version-meta',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'app-version', content: version },
                                injectTo: 'head' }],
  }
}

/**
 * On the dev site only (`VITE_DEPLOY_ENV=development`): "DEV · " in front of the
 * tab title, so a dev tab can be told from a production one, and a robots
 * noindex, so search engines leave dev.owlgraph.org out. Any other value, or
 * none, leaves index.html untouched — the production release is built without it.
 */
export function devSiteHtmlPlugin(deployEnv: string | undefined): Plugin {
  return {
    name: 'owlgraph-dev-site',
    transformIndexHtml(html) {
      if (deployEnv !== 'development') return html
      return html
        .replace('<title>', '<title>DEV · ')
        .replace('</title>', '</title>\n    <meta name="robots" content="noindex, nofollow">')
    },
  }
}

/** What the dev server answers to everything that is no reading request. */
export const READING_ONLY = 'This page shows the data of the public dev site, for reading only. ' +
  'To sign in or to change something, run a backend of your own (README.md, "Getting started").'

/**
 * `npm run dev` without VITE_API_URL: the page gets its data from the public dev API, through
 * this server. The browser itself may not ask that API from localhost (its CORS_ORIGINS name the
 * dev site alone), so all a newcomer saw was a page that stayed empty (backend findings item 447).
 *
 * For reading only, whatever the app tries: a request that could change something is answered
 * here and never leaves this computer. Opening a company alone sends one: it is counted, and for
 * somebody signed in it may start a scrape. No cookie and no token goes along with the others,
 * and none comes back.
 */
export function readOnlyApiPlugin(target: string): Plugin {
  return {
    name: 'owlgraph-read-only-api',
    apply: (_config, { command, isPreview }) => command === 'serve' && !isPreview,
    config: () => ({
      server: {
        proxy: {
          '/v1': {
            target,
            changeOrigin: true,
            configure: proxy => {
              proxy.on('proxyRes', answer => { delete answer.headers['set-cookie'] })
            },
          },
        },
      },
    }),
    configureServer(server) {
      const { printUrls } = server
      server.printUrls = () => {
        printUrls()
        server.config.logger.info(`  ➜  Data:    ${target}, for reading only (.env.example has the other way)`)
      }
      // what a plugin adds here runs before Vite's own steps, so before the proxy
      server.middlewares.use('/v1', (request, response, next) => {
        if (['GET', 'HEAD', 'OPTIONS'].includes(request.method ?? '')) {
          delete request.headers.cookie
          delete request.headers.authorization
          next()
          return
        }
        response.statusCode = 403
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify({ detail: READING_ONLY }))
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Fallback is the canonical host, not the Render default (pamten-backend-yrbh
  // .onrender.com): both serve the same service, but only the owlgraph.org names
  // are the ones the deployed frontend and the docs use, and this value goes
  // into the page's CSP connect-src and img-src.
  const apiUrl = env.VITE_API_URL || PUBLIC_DEV_API
  const appVersion: string = resolveAppVersion({ ...process.env, ...env })

  return {
    test: {
      // jsdom so component render tests (@testing-library/react) have a DOM; the pure-logic
      // *.test.ts suites run fine under it too. `globals` enables RTL's afterEach cleanup +
      // jest-dom matchers without importing them per file.
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      // The same for everybody, whatever a developer's own .env.local says: CI has
      // none. The real feedback address lives only in the Render build env — the
      // tests pin behaviour against this reserved-domain example.
      env: { VITE_FEEDBACK_EMAIL: 'feedback@example.com', VITE_API_URL: '', VITE_DEPLOY_ENV: '' },
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/**/*.test.ts'],
      // Stylesheets are empty in tests, with one exception: styles/tokens.ts reads
      // the text of tokens.css (`?raw`), and the graph's colours come from it.
      css: { include: [/styles\/tokens\.css/] },
    },
    plugins: [react(), cspPlugin(apiUrl), versionMetaPlugin(appVersion), devSiteHtmlPlugin(env.VITE_DEPLOY_ENV),
      env.VITE_API_URL ? null : readOnlyApiPlugin(PUBLIC_DEV_API)],
    // The product version, from the release tag (scripts/app-version.mjs).
    define: { __APP_VERSION__: JSON.stringify(appVersion) },
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          // Function form (rolldown, vite 8+, only supports this — not the
          // object map). Splits the heavy deps into stable, cacheable chunks.
          manualChunks(id) {
            if (!id.includes('/node_modules/')) return
            if (id.includes('/node_modules/cytoscape')) return 'cytoscape'
            if (id.includes('/node_modules/react-icons/')) return 'icons'
            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor'
          },
        },
      },
    },
  }
})
