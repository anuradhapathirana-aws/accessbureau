# Access Bureau: multi-branch system (first version)

Next.js, TypeScript, PostgreSQL. Covers the core workflow of spec sections 14-25.

## Run it on your computer
Needs Node 20.9+ and PostgreSQL 14+.

    npm install
    createdb accessbureau
    cp .env.example .env          # edit DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD
    set -a; . ./.env; set +a      # load the settings (do this in each new terminal)
    npm run db:setup -- --demo    # leave out --demo for a real installation
    npm run dev                   # website on http://localhost:3000
    npm run worker                # second terminal: sends emails, syncs rates

- Customer form: /request
- Head Office: /head-office/login (ADMIN_EMAIL / ADMIN_PASSWORD)
- Branch: /branch/login. Demo accounts: manager.liverpool@example.com and staff.liverpool@example.com
  (also victoria), password Demo-password-1

Demo exchange rates are made up. Before real use, set rates under Rates or add an ExchangeRates.dev key (EXCHANGERATES_KEY).

## Google reviews
The "Write a review" buttons work without any setup. To show reviews on the site, create a Google Cloud API key with
"Places API (New)" enabled and set GOOGLE_PLACES_API_KEY. Google returns at most 5 reviews per branch and does not
allow them to be stored, so each page view makes one paid request per branch. Set a budget limit in Google Cloud.

## Tests
    createdb accessbureau_test
    TEST_DATABASE_URL=postgres://.../accessbureau_test npm test     # WIPES that database

## Going live
- Set NODE_ENV=production, APP_URL (https), SMTP_*, and keep TZ=Europe/London.
- `npm run db:setup`, `npm run build`, `npm start`, and run `npm run worker` under a process manager.
- Recommended: run `db:setup` as the database owner, then run the app and worker with a second login that has only
  SELECT/INSERT/UPDATE/DELETE on the tables (plus sequence use), so it cannot switch off the append-only protections.
  This two-login arrangement has not been tested.
- Arrange backups and a reverse proxy with HTTPS that adds the visitor to X-Forwarded-For. Set TRUSTED_PROXY_HOPS to the
  number of proxies, and block direct access to the app port, or the limits on sign-in, orders and messages can be avoided.
- Check the company details in src/lib/site.ts and add social, policy and WhatsApp links there.
- Replace public/brand/*.png (cut from screenshots) with the original logo and icon files.

## Built
Public request form; separate Head Office and branch sign-in; five roles; branch isolation enforced on the server;
branch and staff management; assign, transfer and prioritise requests; accept, reject, more info, reschedule,
contact, cancel, no-show; customer confirmation link; arrival, ID check, rate-change consent, two-sided cash
confirmation, completion, reversal; email queue with retry, templates and log; notification centre; live dashboards;
rates and margins; audit logs.

## Not built yet
- Charts, date-filtered reports, Excel/CSV/PDF export (spec 23, 15.4)
- Response-time, service-time and staff-performance metrics
- Some dashboard figures, e.g. branch and staff totals, activity lists by category
- Failed-email alerts exist, but there are no other system alerts
- Comparing branches is a single all-time table

## Behaviour worth checking with your business
- A reversed transaction leaves its request Completed; re-keying a corrected one needs a new request.
- ID checks store only the document type and last 4 characters. Your anti-money-laundering obligations may require
  more (identity records, thresholds, screening, reporting). Confirm with a compliance adviser before going live.
- Permissions can be edited in the panel for Head Office Administrators only.
