# SpendWatch web app

The SpendWatch interface: a private spending tracker for UAE bank accounts.
It runs in two places from the same code:

- **Inside the Android app**, where it reads and writes the phone's SQLite
  database through `window.SpendWatchNative` and bank SMS are captured natively.
- **In any browser**, where data is kept in on-device IndexedDB and bank
  messages are pasted in.

Nothing is sent anywhere. The built page ships a Content-Security-Policy with
`connect-src 'none'`, so it cannot open a data connection even to its own host.

## Commands

```bash
npm ci
npm test          # unit tests: parser, budgets, balance, backup, Excel
npm run build     # type-check and build to dist/
npm run preview   # serve dist/ on http://127.0.0.1:4173
node scripts/e2e.mjs   # full browser test (needs the preview running and Chrome)
```

## Layout

- `src/core` – data model, calculations and every change to data (a port of `SpendDatabase.java` and `BankTransactionParser.java`)
- `src/storage` – browser storage, the Android bridge, backup and Excel export
- `src/ui` – screens, sheets and shared components
- `src/styles/tokens.css` – the design tokens and all skins

## Publishing

Pushing to `main` runs the tests and publishes `dist/` to the `gh-pages`
branch. Installed copies pick up the new version the next time they open online.

## Design rules

- Components use tokens only, never raw colours. A skin is one block of token values.
- One spacing scale (4px steps), card radius 16px, control radius 12px.
- Surfaces are bordered glass; blur is used only where content scrolls underneath (header, tab bar, sheets).
- Amounts use tabular numerals. Status colour always comes with text.
- Text contrast is checked at 4.5:1 for every skin by the browser test.
