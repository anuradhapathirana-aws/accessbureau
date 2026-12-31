# Access Bureau

Website and staff system for a UK currency exchange business with several branches. The client owns
accessbureau.co.uk, and this project replaces that site. It handles real money and customer data, so correctness
and security come before speed.

- **Public site:** rates, buy, sell, stores, contact, order form (`/request`), order tracking (`/confirm/[token]`)
- **Staff system:** `/branch/login` and `/head-office/login`, both leading to `/panel`

**Stack:** Next.js (App Router), React, TypeScript, PostgreSQL through `pg` with hand-written SQL, and a Node worker
for emails and rates. No PHP, no ORM, no separate API. Next.js is newer than most training data: read
`node_modules/next/dist/docs/` before using an API you are unsure of.

## Where the project stands (30 December 2026)

- **Public website: accepted by the user for now.** Do not restyle it unless asked. Its open items are in "Still to do".
- **Next: backend work**, in the order given in "Still to do", stage 3.
- **Setup on the user's computer is done:** PostgreSQL 18 (Windows service, port 5432), `.env`, and the databases
  `accessbureau` (demo and test data loaded) and `accessbureau_test`. The app's login is `accessbureau`; the `postgres`
  password is in `.env`. After adding a migration, run setup again.
- Check `git status`: if the work so far is still uncommitted, say so and offer to commit it before changing anything.

## How to work with the user (always follow)

1. **Follow the requirements below.** Check each task against them first. If a request conflicts with one, say so.
2. **Ask when something is unclear.** If the answer changes what gets built, ask before building. Never guess business
   rules, prices, legal text or company facts. Settle small technical choices yourself and mention them.
3. **Raise development risks before starting.** Examples: losing data, breaking a working feature, a large or hard to
   undo change, a new paid service, a new dependency. Say what could go wrong and what you recommend, then ask.
4. **Raise security holes and risks as soon as you find them**, including in existing code and even if unrelated to the
   task. Say how serious it is, who could be affected and how to fix it. Ask before any change that weakens security.
   Never leave a known hole out of the final summary.
5. **Ask for screenshots before building or restyling any public page.** Name the page and its address, and ask for
   full-page captures at 1440px and 390px wide, plus open menus, form steps and error messages. They go in `reference/`
   (not in Git). Do not start that page's design until they arrive; carry on with backend work meanwhile.
   For a page that does not exist on the live site, ask for a screenshot of the closest page to match.

Put questions together, in plain language, each with a recommended answer.

## What the client asked for

Modernise the backend and improve the customer journey **without redesigning the site**. Existing customers must still
recognise it. Status: done, part, or to do.

| # | Requirement | Status |
|---|---|---|
| 1 | Keep the existing layout, branding, colours, logo, navigation and typography | accepted for now; some pages not yet compared |
| 2 | Rebuild the backend and admin dashboard in the React-based system | part |
| 3 | ExchangeRates.dev for automatic mid-market rates | part: needs the real key |
| 4 | Two-way buy/sell calculator with clear labels, keeping its familiar look | done |
| 5 | Every page gets rates from one central backend source | done |
| 6 | Instant order summary: exact rate, amount to pay or receive, branch, transparent pricing | done |
| 7 | Collection date and time selection. Optional for the customer | done |
| 8 | Order tracking (confirmed, being prepared, ready) and automatic customer notifications | done |
| 9 | Optional customer registration, saved details and order history | to do |
| 10 | Rate validity: show when the rate expires and the guarantee conditions | done |
| 11 | Customer rate alerts | to do |
| 12 | Mobile-first calculator and ordering, without changing the desktop design unnecessarily | done; check on a real phone |
| 13 | Keep existing customer data, order functions and important integrations (Google reviews must stay) | part |
| 14 | Follow up unfinished orders, only where consent and privacy rules allow | to do |
| 15 | Fit new features in naturally: no unnecessary pages, complicated navigation or big visual changes | always |

**Two references, for different things**
- **Design:** the live website, https://accessbureau.co.uk/, through the user's screenshots. It refuses automated
  access; do not try to get around that.
- **Backend features only:** the old Laravel project in `C:\laragon\www\accessbro`, read-only. Its rules are in
  `app/Services/` and `app/Repositories/`. **Its UI differs from the live site, so never use its templates, styles or
  layout as a design reference.**
  - Rebuild only features that worked there and that the client still wants. Do not translate the PHP line by line.
  - Do not copy its flaws: it trusted the exchange rate and totals sent by the browser.
  - `.env` and `config/` hold secrets, and `u839175944_livedb.sql` holds real customer data. Do not open, print, copy or
    commit them. The user allows the `.sql` file as test data only through `scripts/import-old-testdata.ts`.

**Decisions made**
- **Order of priority:** (1) the client's requirements in the table above, all of them, including 9, 11 and 14;
  (2) everything they do not mention stays the same as the live site today. For any idea outside both, suggest it and
  wait for a yes.
- Rate guarantee, as on the live site, for the amount ordered. **Buy:** held while the order is prepared, then 1 day from
  "Ready", and never more than 3 days from ordering. **Sell:** 2 days from ordering.
- One order can hold up to 4 currencies, with one total and one tracking page. Each currency is its own
  `customer_requests` row, handled in turn by staff.
- Orders over £3,000 are allowed online; the page asks the customer to call, as on the live site.
- Minimum online order is £250 for the whole order, as in the old code. The minimum and the guarantee times are Head
  Office settings on the Rates page.
- Test data comes from the old database with personal details replaced by made-up ones.
- Date and time are optional. Google reviews must stay. Payment is at the branch, not online.

## Commands (Windows, PowerShell)

The setup and worker scripts do not read `.env` themselves, so pass it with `--env-file`. Next.js reads it automatically.

```powershell
npm install
npx tsx --env-file=.env scripts/setup.ts --demo   # tables, migrations + demo data; safe to repeat; leave out --demo for a real installation
npx tsx --env-file=.env scripts/import-old-testdata.ts C:\laragon\www\accessbro\u839175944_livedb.sql   # optional test data, after --demo; hides personal details
npm run dev                                       # http://localhost:3000
npx tsx --env-file=.env scripts/worker.ts         # second terminal: emails and rate sync
npm run build                                     # also generates the types that typecheck needs
npm run typecheck
$env:TEST_DATABASE_URL="postgres://USER:PASSWORD@localhost:5432/accessbureau_test"; npm test
```

**`npm test` wipes the database it is given.** Only ever point it at `accessbureau_test`.

## Where things are

| Path | Purpose |
|---|---|
| `src/lib/` | Business rules and database access |
| `src/lib/requests.ts` | Order workflow, statuses, branch isolation |
| `src/lib/transactions.ts` | Money: start, payments, completion, void, reversal |
| `src/lib/auth.ts` | Login, sessions, permissions, activity log |
| `src/lib/limits.ts` | Limits on sign-in attempts, orders and messages, and the visitor's IP address |
| `src/lib/rates.ts` | ExchangeRates.dev sync, old-rate check, guaranteed rate (`rateFor`) |
| `src/lib/pricing.ts`, `hours.ts` | Pure calculations shared by browser and server: prices, opening hours, time slots |
| `src/lib/public.ts` | `publicRates()`: the only source of rates for public pages |
| `src/lib/email.ts`, `admin.ts`, `settings.ts` | Email queue; branches, staff and rates admin; order settings |
| `src/lib/seed.ts` | Setup: tables, `migrate()`, roles and permissions, demo data |
| `src/lib/contact.ts`, `reviews.ts`, `dashboard.ts` | Contact form; Google reviews; staff dashboard figures |
| `src/lib/site.ts` | Company details and links shown on the public site |
| `src/app/actions.ts` | Server actions: read the form, check the user, call `src/lib` |
| `src/app/panel/` | Staff screens: `layout.tsx` and `menu.tsx` (side menu), `panel.css` (their styles), `requests/` (Orders) |
| `src/app/request/form.tsx`, `confirm/[token]/` | The 3-step order form; the customer's tracking page |
| `src/app/chrome.tsx`, `hero.tsx`, `site.css` | Public header and footer, hero and calculator, public styles |
| `src/app/search-select.tsx`, `branch-map.tsx`, `icons.tsx` | Searchable dropdown; Contact page map; icons |
| `db/schema.sql`, `db/migrations/` | Original tables and triggers; every change since |
| `tests/scenarios.test.ts` | Business workflow tests |

A change flows: form -> `actions.ts` -> `src/lib` -> PostgreSQL. Put rules in `src/lib`, never in a page or action.

## Rules that must not be broken

**Money**
- BUY and SELL are from the **customer's** point of view. Rates are foreign units per £1.
- Use `decimal.js` for money and rates in business logic, never floating-point arithmetic. The database uses `numeric`.
- The server always calculates the price. A rate or total from the browser is only compared, never used.
- Change rates by hand only with `saveRates()`, sending just the changed fields: a margin must never refresh the date of an old
  rate or undo an automatic update. The `sell` margin applies when a customer buys, and `buy` when a customer sells.
- Serve a request at the branch with `rateFor()`, so a guaranteed rate is honoured.
- Finished transactions, payments and logs are never edited or deleted. Correct them with `reverseTransaction`.
  Never remove or bypass the `forbid_change` and `guard_transaction` triggers.

**Access**
- Reach a customer request as staff only through `getRequest()`, or `act()` when changing its workflow. They stop
  one branch seeing another's data. Any other staff query must filter by `user.branch_id` (null means Head Office).
- Check permissions on the server with `require_()` or `requireUser()`. Hiding a button is not a check.
- Report a record in another branch as "Not found", so IDs cannot be probed.
- Limit every public form and sign-in with `hit()` from `limits.ts`, and get the address only from `clientIp()`: visitors can
  fake the `x-forwarded-for` header. Sign-in replies must not show whether an account exists.

**Data**
- Pass values as SQL parameters (`$1`), never by joining strings.
- Wrap related writes in `tx()` and use its client for every query inside.
- Change a request's status only with `setStatus()`, which records the history. A new status also needs adding to
  `STATUS_LABEL`, the relevant status groups, `trackSteps()`, and the check constraint (in a migration). "Being prepared" and "Ready" are
  the separate `prep` column, not statuses.
- Log staff changes with `logActivity()`.
- An order is all rows sharing a `lead_id`. Customer pages load it with `findOrder(token)`; any line's token opens it.
- Send email with `queueEmail()` inside the same transaction. Do not call SMTP from a request.
- Use `fail("message")` for errors the user may see. Other errors are logged and shown as a generic message.
- Never commit `.env`, keys, or real customer data.

## Database changes

Add a new numbered file to `db/migrations/`, such as `004_customer_accounts.sql`. Setup runs each file once, in order, in
a transaction. Do not edit `schema.sql` or a migration that has already run. Email templates live in the database, so
changing one in `email.ts` also needs a migration. Back up first, and ask before anything that drops or rewrites data.

## Staff screens

- Staff and customers (website and emails) see the word **Order**, never "request". The code, database, permissions and `/panel/requests` address keep "request".
- Restyled so far: login, menu, orders list, order page and rates. The other screens still have the plain style; match these.
- The user wants staff screens **full width** and attractive: white rounded cards, stage colours, flags, Montserrat. Use the
  classes in `panel.css` and the parts in `order-bits.tsx`.
- A new status also needs a place in `VIEWS` (`requests.ts`) and a badge colour in `panel.css`.

## Public site design

- Match the live site from the screenshots in `reference/` (on this
  computer only: order step 1 and Contact so far), and check at 1440px and 390px wide. No screenshot, no design work: ask for it (see "How to work with the user").
- **Every page must feel like one site.** Use the same page width, header, text and control sizes as Home (1070px, 52px
  controls, 18px buttons). Take layout from the screenshots, not pixel sizes, which come from a larger capture.
- The calculator (`Widget` in `hero.tsx`) differs from the live site on purpose, for the client's "without confusing
  labels" and "mobile-first" requests: a header with a "Sell instead" button in place of the Buy/Sell tabs, opening on
  Sell on the Sell page, and first on phones. Below the rate keep only the button: the user does not want a summary or
  guarantee text there.
- "Sample rate for demonstration" shows only for rates whose source starts with `DEMO`. It changes by itself to "Online rate
  only" after the first real sync.
- **Every dropdown must be searchable**, on public and staff pages. Use `SearchSelect` (`src/app/search-select.tsx`), never
  a plain `<select>`.
- Wrap public pages in `SiteFrame`, scope their styles under `.site`, and reuse the existing components.
- Images in `public/brand/` and the favicon are low-quality placeholders until the client sends the originals.
- Do not invent company facts, policies, reviews or rates. Ask the client.
- Redirects from the old site's addresses are in `next.config.mjs`. Keep them.

## Before saying a change is finished

1. Run the build, then the type-check.
2. Run the tests. Add one for any new business rule, especially for money, permissions or branch isolation.
3. For screen changes, check the page in a browser at both widths.
4. Check the change for security holes: permissions, branch isolation, input checks, private data in pages or logs.
5. Report what was done, what was not tested, and any open questions, development risks and security risks.
6. Update the requirement status and the list below. Commit only when asked.

## Still to do

Update this list as items are finished.

**Stage 1: rates and ordering**
- [x] Database migrations
- [x] ExchangeRates.dev sync, with old rates (24 hours) and jumps over 20% kept off sale
- [ ] Test the sync with the client's real `EXCHANGERATES_KEY` (so far only tested with simulated replies)
- [x] Two-way calculator with clear labels, instant order summary, minimum order
- [x] Rate guarantee as on the live site, shown on the order form, tracking page and in emails
- [x] Up to 4 currencies in one order; currencies can be hidden from the website on the Rates page
- [x] Optional date and half-hour time slots from branch opening hours (no limit on orders per slot, no bank holidays)
- [x] Order tracking: received, confirmed, being prepared, ready, completed, with a "ready" email

**Stage 2: match the live design (one page at a time, screenshots first)**
- [x] Footer
- [x] Header on desktop: logo and menu line up with the page content, as on the live site
- [ ] Mobile menu: needs a screenshot
- [x] Contact page (desktop). The map is in our brand colours at the user's request. The Branch box is ours: the live form
      has none, but messages go to one branch
- [ ] Compare buy, sell, exchange rates, stores and the branch page with live screenshots, when the user wants to
- [x] Buy and Sell order pages, step 1 on desktop
- [ ] Order steps 2 and 3, their error messages, every step on a phone, and the tracking page: built in the same style but
      without screenshots, so check them
- [ ] Policy pages and FAQs, with text supplied by the client

**Stage 3: backend (next, in this order)**
- [x] 1. Login and form protection (`limits.ts`). Wrong passwords per 15 minutes: 5 per account and address, 20 per address,
      30 per account in total. Per hour and address: 10 orders, 5 messages
- [ ] 2. Two-step login for staff. **Postponed by the user on 31 December 2026: remind them** when starting a new backend task,
      and always before launch. Agreed: authenticator app with backup codes, required for all staff
- [ ] 3. Customer accounts: optional registration, saved details, order history. Ordering without an account must keep working
- [ ] 4. Rate alerts by email, with an unsubscribe link
- [ ] 5. Follow-up of unfinished orders: only with an unticked consent box, one email, unsubscribe, and automatic deletion
- [ ] 6. Admin dashboard: date-filtered reports, charts, and Excel/CSV/PDF export (see "Not built yet" in `README.md`)

Ask before starting 3: must customers confirm their email before seeing orders (recommended: yes, or anyone could register
with someone else's address and read their orders)? Password or emailed sign-in link? How long is data kept?

**Old features: ask the client which to keep**
- [ ] Minimum quantity per currency; promo codes; currencies available per branch; SMS when ready (BulkSMS)
- [ ] Trustpilot invitation emails; rate comparison table; announcements; editable FAQs; daily report

**Known security risks: raise these again until fixed**
- **High:** staff have no two-step login (stage 3, step 2). Until then, someone with 6 or more internet addresses can still
  lock one staff account for 15 minutes at a time.
- **High:** the old site's database export, with real customer details, is inside the web folder
  (`C:\laragon\www\accessbro`). The user should move it outside `C:\laragon\www`.
- **Medium:** running the app with a database login that cannot switch off the append-only triggers is untested.

**Before launch**
- [ ] Two-step login for staff (postponed, see stage 3): do not go live without raising it again
- [ ] Start from a clean database with no demo or test data: a currency the rates API does not return would keep its 2023 rate
- [ ] Client to confirm the buy and sell margins for each currency
- [ ] Liverpool Street: correct phone number (demo data has 00000000000; live shows 02072833597) and map position (the old
      system's looks about 600 m too far north)
- [ ] Link repeat customers; each order currently creates a new `customers` row (needs compliance advice)
- [ ] Backups, error monitoring, HTTPS and SMTP
- [ ] Set `TRUSTED_PROXY_HOPS` to match the hosting and block direct access to the app port, or the limits can be avoided
- [ ] Privacy policy: the limits keep visitors' IP addresses for up to about an hour
- [ ] Anti-money-laundering advice: ID checks store only the document type and last 4 characters
- [ ] Contact map: OpenStreetMap's free server has no guarantee; the live site uses Mapbox. Ask the client for their key
- [ ] Independent security test

**Design and content**
- [ ] Client to confirm the wording "Today's Best Exchange Rate" (they must be able to prove "best") and whether to keep "Site by
      Robus Marketing" in the footer
- [ ] Original logo and images; confirm the social and WhatsApp links (taken from the old code)
- [ ] Client to confirm: import of old customers and orders (a live database export exists, and the client's message says
      to keep existing data), and whether staff may add a fee, since the site shows no commission
- [ ] Client to decide: is home delivery still offered (`/home-delivery` is not found today)? Should the five local
      `/currency-exchange-*` pages be rebuilt? They redirect to `/stores` for now.

**Later**
- [ ] Paging for requests, audit logs and emails (lists stop at 100-200 rows)
- [ ] Typed database results in place of `any`
- [ ] Browser tests and automatic test runs

**Suggestions, not approved: ask before building any of these**
- Bank holidays and special opening hours, so customers cannot choose a day the branch is closed (today they can)
- A limit on orders per time slot, if branches get busy
- A cancel button for the customer on the tracking page (today they must call)
- An alert to Head Office when the rate sync keeps failing (failed emails already alert them)
- One "accept all" button for staff when an order has several currencies
