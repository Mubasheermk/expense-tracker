# Spendly web app (React + TypeScript + Vite)

The new version of Spendly, being rebuilt feature by feature from the original plain-JavaScript app in the repo root. Both use the **same Firebase project, Firestore paths, fields and ID formats**, so they share data and can run side by side during the move.

## Run it

```bash
cd web
npm ci
npm run dev        # http://localhost:5173 (Google sign-in needs an authorized domain; use the tests for local checks)
npm test           # builds, then runs the browser tests with an in-memory backend
npm run typecheck
```

## Layout

```
src/
  main.tsx, App.tsx       Entry point and page layout
  store.ts                App state (Zustand), fed by live Firestore listeners
  hooks.ts                useCategories(), useSplit()
  lib/
    backend.ts            Small data interface; picks Firebase or the test backend
    firebaseBackend.ts    Firebase modular SDK: Google sign-in, Firestore offline cache, App Check
    mockBackend.ts        In-memory backend for tests (window.__SPENDLY_TEST__)
    types.ts              Firestore document shapes
    dates.ts, format.ts, categories.ts, budgets.ts, recurring.ts
  components/             Header, Login, AddForm, Stats, Budgets, Charts, Transactions, Modal, Toast
tests/                    Playwright tests (fixtures.ts seeds data relative to today)
```

## Ported so far (phase 1)

Sign-in, live sync and offline cache, add/edit/delete expenses and income, notes and #tags, repeating items (rules + backfill with `rec_{rule}_{date}` IDs), summary cards, budgets with rollover and alerts, charts (day/week/month/year), transactions with search, category and date filters, dark mode, installable app (PWA).

Still on the old site only: recurring and upcoming cards, reminders, insights, cash flow, money flow, goals, calendar, import, export, backup, bulk edit and rules, custom categories manager, help tips, tips banner, year in review, type-it box, saved views, safe to spend, admin view, Pro plan.

## Hosting

`firebase.json` serves `web/dist` on Firebase Hosting (`npm run build` first). Deploy with `firebase deploy --only hosting`, or to a temporary preview link with `firebase hosting:channel:deploy preview`.
