# Karigar

A story-led Indian craft gallery and assisted marketplace prototype. Built from the supplied Karigar prompt pack using Next.js, NestJS, PostgreSQL, pg-boss, Zod, and pnpm workspaces.

## Run the prototype

Use Docker with Compose v2. Node 24 and pnpm 11 are required for running commands directly on the host.

```sh
docker compose up --build -d
docker compose exec api pnpm cli seed-demo
```

Open [Karigar](http://localhost:3000). The optional fixture command adds fictional records, a prototype store, and approved demo listings. It installs only test-value configuration. It refuses to run in production.

For quick role switching, set `APP_ENV=local` and `ENABLE_DEMO_ACCOUNTS=true` in the API's `.env`, then restart the API. Open [Account](http://localhost:3000/account), choose a sample buyer, maker, local coordinator, or admin, and select **Use this demo account**. The accounts use the database and the existing sign-in flows. The shortcut is disabled outside local mode. Switching a role signs out the current account in that browser; use a separate profile or an incognito window to test two roles together.

| Account | Email | Password |
| --- | --- | --- |
| Demo buyer | buyer@karigar.local | Karigar-demo-2026 |
| Demo maker | demo-meera / demo-lakshmi (Studio usernames) | Karigar-demo-2026 |
| Local coordinator | coordinator@karigar.local | Karigar-demo-2026 |
| Administrator | admin@karigar.local | Karigar-demo-2026 |

Use two browser profiles or an incognito window to keep their sessions independent. The demo delivery pincode is **370001**. The administrator can drive calls and payments at [/admin/simulation](http://localhost:3000/admin/simulation). Shop orders go through simulated channels. For calls scheduled outside quiet hours, the simulation controller shows the scheduled time. The default demo quiet hours are 21:00–08:00 Asia/Kolkata.

Without Docker, run PostgreSQL 16 locally, export `DATABASE_URL`, and run the workspace directly:

```sh
pnpm install --frozen-lockfile
pnpm cli migrate
pnpm cli seed-demo
pnpm dev
```

A clean deployment can use `pnpm cli seed` and `pnpm cli seed-admin` with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD`. The supplied `.env.example` lists prototype settings. Set `API_ORIGIN` for the web process if the API runs on a nondefault origin.

## Working with the local app

Buyer sign-up saves the account to PostgreSQL and signs the user in immediately. Email verification is not required.

- **Admin:** open `/admin`. Use `/admin/users` to create staff and local coordinator accounts, assigning a pilot area. Use `/admin/makers` to add makers and issue a Studio invitation. In local mode the invitation link is also shown on the page.
- **Maker:** open the Studio invitation in a separate browser profile, choose a username/password, then use `/studio/profile` to save a biography and record separate story and selling consents. Staff can then confirm the profile and official partner status.
- **Catalogue:** `/studio/catalogue` supports products, photos, option groups, combination rules, new terms versions, and explicit maker approval. An admin reviews and publishes the approved version under Maker operations. Store-held work still requires custody evidence.
- **Buyer and maker conversations:** buyers start from a maker's commission button. Makers open the brief and conversation in `/studio/commissions` to respond and exchange text. Proposals retain explicit readback and approval of the same version by both parties. Production updates, balance payment and staff fulfilment complete the local commission journey.
- **Coordinator:** sign in at `/account`, then open `/coordinator`. Maker operations, field tasks, local cases and custody are scoped to the assigned pilot area.
- **Accounts and operations:** `/account` contains profile editing, story submissions, saved stories and notifications. `/admin/cases`, `/admin/orders`, `/admin/finance` and `/admin/audit` expose case work, custody, payment records and the audit trail.

Payments, calls, delivery notifications and translations use the existing simulated adapters. Complete simulated payments in `/admin/simulation`. Native text messages are stored in the shared commission conversation; real SMS, email and telephone delivery require provider integrations. The six demo stories and pincode `370001` delivery coverage are retained.

The additional API journey suite is `pnpm test:journeys`. Run it with Node 24 and `KARIGAR_TEST_DATABASE_URL` pointing to a **separate disposable database**, independently of the original integration suite. It creates its own maker, buyer and coordinator records and checks photos, communication, approvals, payments, custody and area permissions.

## Verify

```sh
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

The PostgreSQL integration suite creates fixture records, tests enabled demo policies, and writes simulated orders, calls, payments, cases and audit entries. Run it only against a disposable PostgreSQL 16 database. Set `KARIGAR_TEST_DATABASE_URL` for database tests.

See [progress.txt](progress.txt) for delivery status and where to resume.

### Browser tests

With the demo API and web app running, install Chromium and run:

```sh
pnpm exec playwright install chromium
pnpm e2e
```

Set `KARIGAR_E2E_URL` when the site is served on a different origin. Run the simulator journey within the maker call window. In a dedicated demo database, administrators can use **Configure policies** to set the `comms.quiet_hours` test value to `{"start":"00:00","end":"00:00","tz":"Asia/Kolkata"}` for an all-hours test run.

Use **Maker operations** to send a Simple View link or Studio invitation. Open it from the simulator’s message outbox in a separate browser profile. Studio can draft a proposal, then send it once the simulated readback succeeds. Maker Simple View can request an OTP or keypad confirmation to lock the proposal version. Private reference links appear in the same outbox after the buyer confirms a brief containing images.

For a disposable Compose-based database test, expose a local PostgreSQL port on a development Compose override or run the test command in the API container with its `DATABASE_URL` assigned to `KARIGAR_TEST_DATABASE_URL`.
