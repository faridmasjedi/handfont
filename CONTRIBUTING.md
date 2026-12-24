# Contributing

Thanks for helping. Only the repository owner can approve and merge pull requests.

1. Fork the repository and make a branch (`feat/my-idea`, `fix/what-was-broken`).
2. In `apps/web`: `npm ci`, then `npm run dev` to try the app.
3. Run `npm run check` (lint, types, unit tests, build) and `npm run test:e2e` before you open the pull request.
4. Open the pull request. Start the title with `feat:`, `fix:`, `docs:` or `chore:`; the release notes are made from it.
   The first workflow run from a new contributor has to be approved by the owner.

Tests: unit tests are in `apps/web/tests/unit` (Vitest), browser tests in `apps/web/tests/e2e` (Playwright).

## Project layout and releases


```bash
cd apps/web
npm ci
npm run dev         # http://localhost:5173
npm run check       # lint + types + unit tests + build
npm run test:e2e    # browser tests (Playwright)
```

- React + TypeScript + Vite; fonts are written with [opentype.js](https://opentype.js.org/) and a small OpenType substitution writer.
- Unit tests: `apps/web/tests/unit` (Vitest). Browser tests: `apps/web/tests/e2e` (Playwright).

### How changes and releases work
- `main` is protected. Changes come in through pull requests that must pass CI; **only the owner approves and merges**.
- **CI** (`ci.yml`) runs lint, type check, build, unit tests and browser tests on every pull request.
- **Release drafter** keeps a draft release and draft tag up to date after each merge to `main`.
- **Publishing the draft** runs `release.yml`: all checks again, then the built site is attached to the release and deployed to GitHub Pages.
