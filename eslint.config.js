/** What `npm run lint` checks (docs/development.md, "Linting"): the recommended
 *  sets of ESLint and typescript-eslint, and React's rules of hooks. Everything
 *  it reports is an error, so the CI job fails on it. */
import js from '@eslint/js'
import ts from 'typescript-eslint'
import hooks from 'eslint-plugin-react-hooks'

export default ts.config(
  { ignores: ['dist/', 'android/'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: {
      ...hooks.configs.recommended.rules,
      // A dependency left out is how a toast kept the language it was first drawn in.
      'react-hooks/exhaustive-deps': 'error',
      // These two ask for what the React Compiler needs, and the app does not use
      // it: no state set at the start of an effect (`setLoading(true)` before a
      // request), no ref written while rendering (`asOfRef.current = asOf`, which
      // a callback reads later). All 37 places were read on 2026-12-27 for what
      // the first one hints at, state left from the props before (backend
      // findings item 414). Turn them on together with the compiler.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'no-undef': 'off',                    // tsc knows the names
    },
  },
  // Node runs these
  { files: ['scripts/**/*.mjs'], languageOptions: { globals: { process: 'readonly', console: 'readonly' } } },
)
