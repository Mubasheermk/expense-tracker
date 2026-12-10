# Spendly architecture

Spendly is a single-page web app written in plain HTML, CSS and JavaScript. It has no framework and no build step. Firebase provides sign-in, the database and a little server code. This page explains how the pieces fit together, for anyone reading or changing the code.

## Overview

```
Browser (index.html + css/ + js/)
  │  Google sign-in ───────────────► Firebase Authentication
  │  read / write own data ────────► Cloud Firestore   (security rules: firestore.rules)
  │  bot protection ───────────────► Firebase App Check (reCAPTCHA Enterprise)
  │  Pro checkout (optional) ──────► Paddle.js overlay
  │
  ├── Service worker (sw.js): offline app shell and library cache
  └── Firestore offline cache: data and queued writes while offline

Paddle ── signed webhook ──► Cloud Function paddleWebhook ──► users/{uid}/billing/status
Browser ── "Manage subscription" ──► Cloud Function billingPortal ──► Paddle customer portal
```

- **No server of our own for normal use.** The browser talks to Firestore directly. The security rules decide what each signed-in user may read and write.
- **The only server code is for payments** (`functions/`). It handles two jobs a browser can't be trusted with: confirming that a payment really happened, and creating a signed-in link to the billing portal.

## Front end

`index.html` holds the markup. `css/styles.css` holds all styles, as light-theme variables plus dark-theme overrides. The code lives in `js/` as **classic scripts that share one global scope**, loaded in a fixed order at the bottom of `index.html`:

| File | What it does |
|---|---|
| `core.js` | Firebase setup, App Check, configuration (categories, payment types), shared state, date helpers, `esc()` |
| `ui.js` | `$()`, category chips, Expense/Income switch, Google sign-in, `onAuthChange()`, live Firestore listeners |
| `recurring.js` | Repeat rules, and adding due occurrences (with deterministic IDs) |
| `import.js` | CSV/Excel statement import, auto-categorizing keywords, `guessCategory()` |
| `goals.js` | Savings goals |
| `tips.js` | Tip of the day |
| `bills.js` | Upcoming bills and device notifications |
| `rules.js` | Smart category rules, bulk select and edit |
| `backup.js` | Full JSON backup and restore |
| `categories.js` | Custom categories, budgets, rollover, Safe to spend today |
| `form.js` | Add, edit and delete transactions |
| `quick.js` | Type-it quick entry (`parseQuick`) and keyboard shortcuts |
| `views.js` | Saved views (named Transactions filters) |
| `render.js` | Money flow, calendar, cash flow, insights, stats, charts, transaction list and filters |
| `export.js` | Excel, CSV and PDF export (libraries load on first use) |
| `review.js` | Year in review and its shareable image |
| `billing.js` | Pro plan: `isPro()`, `requirePro()`, upgrade dialog, Paddle checkout |
| `admin.js` | Profile heartbeat and the totals-only Admin view |
| `main.js` | Period controls, help tips, dark mode, PWA install. **Starts the sign-in listener last** |

**Rule of thumb:** a function can call anything in any file once the page has loaded. Code that runs *immediately* at load time may only use things defined in the same or an earlier file. That's why the sign-in listener is registered at the end of `main.js`. Shared helpers belong in `core.js`.

### Rendering

All data arrives through Firestore `onSnapshot` listeners in `ui.js`. Each listener updates the shared state (`allRecords`, `expenses`, `incomes`, `budgets`, `recurring`, `goals` and so on) and then calls the matching `render…()` functions. `renderAll()` redraws everything that depends on transactions. Writes are not awaited: Firestore applies them locally straight away and syncs them later, which is what makes offline use work.

### Libraries

| Library | Used for | When it loads |
|---|---|---|
| Chart.js 4.4.1 | Charts | At startup |
| SheetJS 0.18.5 | Excel import and export | On first use |
| jsPDF 2.5.1 + jspdf-autotable 3.8.2 | PDF reports | On first use |
| Paddle.js v2 | Checkout | When the Upgrade dialog's checkout is opened |
| Firebase compat SDK 13.2.0 | App, App Check, Auth, Firestore; Functions only for "Manage subscription" | At startup (Functions on first use) |

The Money flow diagram is hand-drawn SVG; no Sankey library is used.

## Data model (Cloud Firestore)

Everything a user owns lives under `users/{uid}`.

| Path | Contents |
|---|---|
| `users/{uid}` | Profile: `since` (account start date), `lastSeen`. No name or email |
| `users/{uid}/expenses/{id}` | Transactions: `title, amount, date (YYYY-MM-DD), category, payment`, optional `type:"income"`, `note`, `tags[]`, `recurringId` |
| `users/{uid}/recurring/{id}` | Repeat rules: `frequency, anchorDay, startDate, nextDate, active`, plus the transaction fields |
| `users/{uid}/goals/{id}` | Savings goals: `name, icon, color, target, saved, deadline?, startDate` |
| `users/{uid}/settings/budgets` | `limits: { _total, <Category> }`, `rollover: { <key>: "YYYY-MM" }` |
| `users/{uid}/settings/categories` | `custom: [{ name, icon, color }]` (max 20) |
| `users/{uid}/settings/rules` | `rules: [{ match, category, type }]` (max 50) |
| `users/{uid}/settings/views` | `views: [{ name, q, cat, range, from, to }]` (max 20) |
| `users/{uid}/billing/status` | Pro plan. **Written only by the server**: `plan, status, subscriptionId, customerId, priceId, interval, renewsAt, cancelAt, env, eventAt` |
| `billingCustomers/{paddleCustomerId}` | `{ uid }`. Server-only lookup |

**Deterministic IDs prevent duplicates.** A recurring occurrence is `rec_{ruleId}_{YYYY-MM-DD}` and an imported row is `imp_{hash}`. If two devices, or two imports of the same statement, create the same item, they write the same document instead of adding a copy.

## Security

- **Firestore rules (`firestore.rules`):**
  - Each user can read and write only their own `users/{uid}` tree.
  - Every write is checked field by field (types, lengths, allowed keys, list sizes).
  - Anything not listed is denied.
  - `billing` documents are read-only for their owner.
  - The admin UID in `isAdmin()` can read profiles and, through collection-group queries, transactions and billing status, for totals only.
- **App Check:** reCAPTCHA Enterprise is enforced on Firestore, so requests must come from the real app.
- **API key:** the Firebase web API key in `core.js` is public by design. It is restricted to the app's domains, and access is controlled by the rules and App Check. Never commit service-account or Admin SDK credentials.
- **Payment secrets:** the Paddle API key and webhook secret live in Google Secret Manager (`firebase functions:secrets:set`) and never in the repository.
- **Webhooks:** each one is verified with HMAC-SHA256 (`Paddle-Signature`) and a timestamp check. The function ignores out-of-order events and old subscriptions, and only writes for real Firebase users.

## Payments (Spendly Pro)

- `js/billing.js` decides whether the user has Pro, using `users/{uid}/billing/status` plus an early-user grace period. `requirePro(feature)` guards each Pro feature and opens the upgrade dialog when needed.
- `BILLING.live = false` turns billing off entirely, so everyone gets every feature. `?billing=preview` turns it on in one browser only, for testing.
- **Checkout:** Paddle.js opens an overlay with `customData.uid`. Paddle then sends a `subscription.*` webhook to `paddleWebhook`, which writes the status document. The app's listener sees the change and unlocks Pro.
- **Manage subscription:** the callable function `billingPortal` returns a Paddle customer-portal link for the signed-in user.
- **Public pages:** Paddle requires `pricing.html`, `terms.html`, `privacy.html` and `refunds.html`.

## Offline and PWA

- `manifest.webmanifest` plus `icons/` make the app installable.
- `sw.js` caches:
  - The app shell, **network-first** so new versions appear right away.
  - Versioned CDN libraries, **cache-first**.

  It never touches Firebase traffic. **Bump `CACHE` whenever files are added or renamed.**
- Firestore persistence keeps a local copy of the data and queues writes while offline.

## Testing and CI

- **Browser tests:** `tests/app.spec.js` uses Playwright on desktop and phone sizes. It runs the real app against an in-memory mock Firebase (`tests/mock-firebase.js`) seeded with data relative to today, so it never touches real data.
- **Function tests:** `functions/billing.test.js` covers signature checks, status mapping and the subscription lifecycle (`node --test`).
- **CI:** GitHub Actions (`.github/workflows/tests.yml`) runs both on every pull request and on pushes to `main`. Branch protection on `main` requires the tests to pass.

## Workflow

1. Make one branch and pull request per change.
2. The tests run automatically. Squash-merge into `main` once they pass.
3. Tag stable versions under **Releases**.
4. Change Firestore rules in the Firebase console, then copy them to `firestore.rules` in the same PR.
