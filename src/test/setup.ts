// Vitest global setup for component (render) tests.
// - jest-dom adds DOM matchers (toBeInTheDocument, toHaveTextContent, …)
// - React Testing Library's cleanup() unmounts between tests so trees don't leak.
import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'
import '../i18n'   // initialise real translations so render tests assert on actual UI text

afterEach(() => {
  cleanup()
})

// getByText and its siblings mean what is SEEN. A title for a screen reader only
// (components/ViewTitle) is not: the company panel has one while it loads, so
// `await findByText('Acme Corp')` came back before the profile did, and "there is no
// such button" was then asked of an empty panel. getByRole('heading') finds it.
configure({ defaultIgnore: 'script, style, .visually-hidden' })

// jsdom has no matchMedia; several hooks (useMobile, useTheme) rely on it.
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList
}
