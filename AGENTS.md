# For coding assistants

[`CONTRIBUTING.md`](CONTRIBUTING.md) holds for you as well. Read it first. What an assistant needs
beside it:

## Commands

```bash
npm run typecheck
npm run lint
npx vitest run src/utils/dates.test.ts   # one file; the whole suite: npm test
npm run build
```

## How the code is built

- Every request stands in `src/services/api.ts`, and an answer is shown only under the question it
  answers ([how](docs/development.md#requests-and-their-answers)).
- A text on the page is a key, read with `t('…')`. Change the three files in `src/i18n/locales` as
  text: a tool that writes them anew moves lines that have nothing to do with your change.
- A dialog is made with `components/Modal.tsx`.
- One rule stands in one place. Before you write a helper for a name, a date or a stake, look in
  `src/utils`.
- A test that is green says little until it has been red: take your change out, see the test
  fail, put it back. And the tests lay nothing out: whether something overlaps or runs over is seen
  in a browser alone.
- Lines are laid out by hand. Run no formatter over a file.

## What you leave alone

- Every API that is not on this computer. `npm run dev` reads the public one and refuses the
  rest; do not get around that.
- `--host`, `server.host` and `server.allowedHosts` of the dev server.
- `npm install --legacy-peer-deps`: it drops packages from the lock.
- Pushing, opening a pull request or an issue, until the person you work for has asked for it.
