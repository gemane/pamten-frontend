# Contributing

Thank you for your interest. The [README](README.md#getting-started) starts the page on your
computer, at first with the data of the public dev site in it.

What is welcome, the way from a change to the merge, and the rules on licences, secrets and
data about people are the same as for the backend and stand in
[its CONTRIBUTING.md](https://github.com/gemane/pamten-backend/blob/develop/CONTRIBUTING.md). In
short: an issue first for anything bigger, a branch from `develop`, one topic for each pull request,
tests and documentation in the same change, permissive licences only, green checks. The
[code of conduct](CODE_OF_CONDUCT.md) holds in both repositories.

This is what the page asks for beyond that:

- **Three languages.** Every text stands in `src/i18n/locales`, in English, German and Spanish
  ([more](docs/development.md#before-a-push)).
- **Keyboard and screen reader.** Everything on the page can be reached and used without a mouse,
  and says what it is ([more](docs/development.md#names-states-and-dialogs)). The tests check part of
  it (`src/a11y.test.tsx`); the Tab key through your change shows the rest.
- **Colours, sizes and corners** come from `src/styles/tokens.css`, so that both themes and all
  screens fit ([more](docs/development.md#styling)). Look at your change in the light and the dark
  theme, and in a window as narrow as a phone.
- **A new mark in the graph** needs its line in the graph's help
  ([more](docs/development.md#a-new-mark-needs-an-entry-in-the-help)).
- **The dev server stays on `localhost`.** Never start it with `--host`. It runs code on the
  computer it runs on, and a server that could be reached from outside was taken over within a
  minute ([more](docs/development.md#security-updates)).
- **A picture of before and after** belongs in the pull request when something visible changes.

A coding assistant is welcome here too; [`AGENTS.md`](AGENTS.md) tells it what it needs to know. What
you send is yours: read it, run it, and be able to explain it.

What you contribute comes under the licence of this repository, the [MIT licence](LICENSE). There is
nothing to sign.
