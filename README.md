# Spendly · Expense Tracker

A colorful personal expense tracker: budgets, recurring bills, income, savings goals, insights, money flow, calendar, statement import, reports, backups and daily saving tips. Plain HTML/CSS/JavaScript, Firebase (Auth + Firestore, compat SDK) and App Check. It's hosted on GitHub Pages and installable as an app (PWA).

**Live:** https://mubasheermk.github.io/expense-tracker/

## Project layout

```
index.html            Page markup; loads the CSS and scripts below
css/styles.css        All styles (light theme variables, dark theme overrides, components)
js/                   App code as classic scripts that share one global scope.
                      Load order matters and is set at the bottom of index.html:
  core.js             Firebase setup, configuration, shared state, date and text helpers
  ui.js               Basic UI wiring, Google sign-in, live Firestore sync
  recurring.js        Recurring expenses and income
  import.js           CSV / Excel statement import
  goals.js            Savings goals
  tips.js             Tip of the day banner
  bills.js            Upcoming bills and device reminders
  rules.js            Smart category rules and bulk select
  backup.js           Full backup and restore
  categories.js       Custom categories, budgets, rollover and Safe to spend today
  form.js             Add / edit / delete transactions
  render.js           Money flow, calendar, cash flow, insights, stats, charts, list
  export.js           Excel / CSV / PDF export
  review.js           Year in review and its shareable image
  quick.js            Type-it quick entry ("12.50 coffee yesterday") and keyboard shortcuts
  views.js            Saved views (named Transactions filters)
  admin.js            Profile heartbeat and the totals-only Admin view
  billing.js          Spendly Pro: plan checks, upgrade dialog, Paddle checkout (off unless BILLING.live or ?billing=preview)
  main.js             Period controls, help tips, dark mode, PWA setup (loaded last)
sw.js                 Service worker (offline cache, reminder clicks). Bump CACHE when changing files
manifest.webmanifest  Install metadata; icons/ holds the app icons
firestore.rules       Copy of the security rules published in Firebase (the console is the source of truth)
tests/                Automated browser tests (Playwright) with a mock Firebase
functions/            Cloud Functions (Blaze plan): Paddle webhook → users/{uid}/billing/status, and the "Manage subscription" link
pricing.html, terms.html, privacy.html, refunds.html   Public pages Paddle requires (fill in the {{...}} placeholders)
firebase.json, .firebaserc   Firebase CLI settings for deploying functions
```

**Adding code:** put it in the file for that feature. Functions can call anything defined in any file once the page has loaded. Only code that runs immediately at load time must use things from the same or an earlier file. Shared helpers belong in `core.js`.

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for how everything fits together.

## Data model (Firestore, per user)

| Path | Contents |
|---|---|
| `users/{uid}/expenses/{id}` | Transactions: `title, amount, date (YYYY-MM-DD), category, payment`, optional `type: "income"`, `note`, `tags[]`, `recurringId`. IDs `rec_{rule}_{date}` (recurring) and `imp_{hash}` (import) are deterministic to prevent duplicates |
| `users/{uid}/recurring/{id}` | Repeat rules: `frequency, anchorDay, startDate, nextDate, active` + expense fields |
| `users/{uid}/goals/{id}` | Savings goals: `name, icon, color, target, saved, deadline?, startDate` |
| `users/{uid}` | Profile: `since`, `lastSeen` (no name or email) |
| `users/{uid}/settings/budgets` | `{ limits: { "_total": n, "<Category>": n }, rollover: { "<key>": "YYYY-MM" } }` |
| `users/{uid}/settings/views` | `{ views: [{ name, q, cat, range, from, to }] }` |
| `users/{uid}/settings/categories` | `{ custom: [{ name, icon, color }] }` |
| `users/{uid}/settings/rules` | `{ rules: [{ match, category, type }] }` |
| `users/{uid}/billing/status` | Pro plan, written **only** by the webhook function: `plan, status, subscriptionId, customerId, priceId, interval, renewsAt, cancelAt, env, eventAt` |
| `billingCustomers/{paddleCustomerId}` | `{ uid }`, server-only lookup (no client access) |

## Spendly Pro (payments)

Paddle is the merchant of record (handles checkout, tax, receipts, refunds). Flow: the app opens Paddle checkout with `customData.uid` → Paddle sends a signed webhook to `paddleWebhook` → the function verifies the signature and writes `users/{uid}/billing/status` → the app sees the change and unlocks Pro.

- **Off by default.** While `BILLING.live` is `false` in `js/billing.js`, everyone has every feature and no billing UI shows.
- **Preview:** open the app with `?billing=preview` to see the paid-plan experience in your own browser only (`?billing=off` to stop).
- **Launch:** set `BILLING.live = true`, `env: "production"` and the live client token and price IDs.
- Function tests: `cd functions && npm ci && npm test`.

## Tests

Every pull request runs the browser tests in GitHub Actions (**Actions → Tests**). To run them locally:

```bash
npm ci
npx playwright install chromium
npm test
```

The tests use a mock Firebase (`tests/mock-firebase.js`), so they never touch real data.

## Workflow

One branch and pull request per change, squash-merged into `main` (GitHub Pages deploys `main`). Tag stable versions under **Releases**.
