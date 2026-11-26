# KD Fitness gym operations

## Phase 0 assumptions

- Extend the existing Next.js app, Supabase project, private R2 media, visual system, and `/studio`. Keep `auth.users` and `profiles` as the only login and profile system. A `members` row represents a gym customer and may exist without a login. A staff row grants operational access to an existing profile.
- Start with one Indian gym, one supplier registration, and one physical cash drawer. Amounts use INR integer paise. Business dates and the financial year use `Asia/Kolkata`. Event timestamps are stored in UTC. Display dates as DD MMM YYYY and amounts such as ₹1,00,000. Phase 0 calls for one English dictionary. Shared navigation, status and formatting text are centralised. Feature-specific form copy and database errors still live with their modules.
- Initial enrolment is for adults. Collect and restrict health declarations, signatures, emergency details, and private photos separately from the search directory. The owner confirms collection, access and retention with the gym's privacy policy before enrolling real people.
- Each member has a unique Indian mobile number. Family subscriptions cover two to four named members under one billing contact and one invoice. Each named member has a separate member record and access period. Household members can share an emergency contact.
- Google or email OTP is the current verified identity. Link an existing member by an unambiguous verified email, or issue a single-use, short-lived link code. A manually entered phone number is a contact detail. Phone matching can link an account only after a phone-verification flow is in service.
- Manual UPI is the default. The QR and deep link request payment and staff verify the received credit in the gym's UPI or bank app before recording its reference. Enter paid-through periods in Register entry. Paper rows and roster imports with memberships get a dated `OB-` opening receipt. The historical amount stays outside live invoices, collections and cash closing. Collect opening dues through the same payment workflow as other dues.
- KD Fitness is currently unregistered. GST starts off and simple receipts use stored gym contact details. If the gym registers, GST starts for eligible invoices from the saved registration setting and earlier receipts retain their original treatment. [Rate notification](https://egazette.gov.in/WriteReadData/2025/266220.pdf) · [IGST Act §12(4)](https://www.indiacode.nic.in/bitstream/123456789/2251/4/a2017-13.pdf)
- Active gym access is required to create community lifts, physique posts and stories after the Phase 3 cutover. Expiring means a currently valid membership with at most seven days left. Freeze periods remove posting eligibility. Expired accounts retain access to their own history and self-service. Owner moderation uses its existing permissions independently of personal posting.
- Clearing an active staff role takes effect on the next request. Owner staff removal means revocation and archival of the staff record, with prior receipts and audit history retained. Ordinary account deletion can unlink login data while preserving the gym ledger.

## Risks and the free-tier budget

| Service | Current free allowance and budget | What happens at the limit |
| --- | --- | --- |
| Supabase | 500 MB database quota, 5 GB uncached plus 5 GB cached monthly egress, 50,000 monthly active users, and 500,000 Edge Function invocations per month. The 1,000-member target fits the sign-in allowance. At three visits per member per week, attendance alone generates about 1,56,000 rows per year. A backup run transferring 80 MB through the session pooler each night would use about 2.4 GB of monthly uncached egress. Measure bytes transferred separately from the compressed R2 object size. | Check database size, disk and uncached egress monthly. Bound list queries, store photo files in R2, and measure row and index size using the 150-member seed and a 5,000-row list fixture. Keep accounting history intact. If required retention exceeds the quota, increase capacity before the limit. Free projects can pause after inactivity. [Supabase pricing](https://supabase.com/pricing) · [Egress accounting](https://supabase.com/docs/guides/platform/manage-your-usage/egress) |
| Cloudflare Workers | 100,000 dynamic requests/day and 10 ms CPU/request on Free. Those allowances are shared with the storefront and member app. | Keep check-in and dashboard queries bounded and let Postgres compute aggregates. Put CSV and workbook parsing in the browser with server-side revalidation of bounded batches. Measure PDF generation in workerd. Use an authenticated Supabase Edge Function for rendering if the Worker CPU ceiling is reached. Measure 1.5 s Today load and staff task timings separately on a phone or tablet. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) |
| R2 Standard | 10 GB-month, 1 million Class A and 10 million Class B requests/month. An 80 MB nightly encrypted dump retained for 30 days occupies about 2.4 GB at steady state. The existing 8.5 GB media budget plus these backups could reach 10.9 GB. | When backups start, use an initial 6.5 GB media ceiling and 2.4 GB backup budget, leaving roughly 1.1 GB for staging, receipts, and account usage. Recalculate with measured sizes and include every bucket. R2 charges overages even on Workers Free. Keep regular backup recovery available before relying on storage throttles. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) |
| GitHub Actions | Private GitHub Free accounts currently include $12/month of shared compute, about 2,000 standard Linux 2-core minutes at the published rate, and 500 MB of artifact storage. At five minutes nightly, backups use roughly 150 minutes/month. | Keep dumps encrypted in R2. Set an account budget and alert on missed backups. If hosted minutes run out, run an encrypted backup manually or on an existing trusted runner. [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) · [Schedule delivery](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) |
| Email and WhatsApp | Resend Free has 100 emails/day and 3,000/month. OTP, owner notices and any manual email share the allowance. WhatsApp uses click-to-chat and staff sends the message. | Reserve email for authentication and operational alerts. The reminder engine queues tasks in the app. Log that WhatsApp opened and let staff confirm that a message was sent. A link opening cannot prove delivery. [Resend pricing](https://resend.com/pricing) · [WhatsApp click-to-chat](https://faq.whatsapp.com/5913398998672934) |

₹0/month is a target for measured usage on existing accounts with a verified email domain. Nightly backups, health photos, and permanent community lift videos compete for capacity. [Existing storefront limits](../SETUP.md#free-tier-limits-and-trade-offs)

Reception uses the existing laptop and staff sign-in. The laptop-issued QR rotates every 30 seconds and stays valid for 45 seconds from issue. Each signed-in, linked member can use a given QR once. A same-member duplicate-visit window also protects manual and QR check-ins. The laptop receives authorised results through Supabase Realtime, with polling available during reconnects. Offline queueing covers manual entries only. [Laptop setup](../SETUP.md#laptop-reception-setup)

## Repository layout

```text
app/
  studio/                       Staff Studio and legacy owner routes
  app/my-plan/                  Linked-member self-service
  membership-link/              Verified-email and one-time-code linking
  studio/reception/             Staff laptop reception via Studio section routing
  check-in/                     Phone QR landing page
  api/operations/               Staff RPCs, images, signed receipts and checkout
components/operations/          Studio pages, register grid, reception and reports
lib/operations/                 Permissions, labels, formatting and providers
supabase/
  migrations/                   Five ordered operations migrations
  tests/operations.sql          Database permissions, ledger and business rules
  seed.sql                      Local-only operations fixtures
.github/workflows/backup.yml     Encrypted nightly backup
tests/
  e2e/operations.spec.ts        Mobile flows against disposable PostgreSQL
  sql/operations-concurrency.test.mjs
  unit/operations.test.ts
```

## Staff and member permissions

The owner creates or revokes staff grants. Studio checks the current authenticated user and active staff row every request. The permission matrix is mirrored in TypeScript for navigation and Postgres for authorization. Enable RLS on all operations tables, including private tables as defense in depth. Prefer narrow projections or invoker views with row policies for reads. Use explicit authenticated grants on only the RPC entry points needed by the application. Give money RPCs a fixed search path and explicit role, active-status, target and time-window checks. Revoke inherited execution and table-write privileges. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Data API grants](https://supabase.com/docs/guides/api/securing-your-api)

| Capability | Owner | Manager | Front desk | Trainer | Member |
| --- | --- | --- | --- | --- | --- |
| Gym register, plans and memberships | Full | Register and lifecycle, except owner-only actions and catalogue settings | Add/edit, sell, renew, freeze | Assigned members' training view | Own plan and permitted contacts |
| Confirm payments, dues, UTR and cash close | Full | Yes | Yes |  | Create own pending request |
| Void confirmed payment | Any date, reason required | IST today | Own payments confirmed IST today |  |  |
| Discount above front-desk cap | Approve | Can apply with reason | Request approval |  |  |
| Transfer, cancel or refund | Yes |  |  |  |  |
| Attendance and access overrides | Yes | Yes, with reason | Yes, with reason | Assigned members' view | Own attendance and QR check-in |
| Leads, follow-ups and conversion | Full | Yes | Yes |  |  |
| PT, plans, diet and measurements | Full | Manage operations | Sell approved PT packs and view booking logistics | Assigned or valid PT-pack members | Own plans and logs |
| Expenses, salaries and reports | All, including P&L | Revenue and operations reports | Cash closing totals | Own commission only |  |
| Settings, staff privileges, audit and exports | All | Approved member and operations exports |  |  | Download own receipts |

A trainer assignment never grants invoice, dues, UTR, salary or private staff-note access. Own-commission reads return only that trainer's payout figures. Keep the existing owner-only checks on legacy community actions when the Studio shell begins admitting staff.

## What must be true before taking money

- Store paise as integers with checked bounds and a validated integer representation at the API boundary. Use one server pricing calculation for the quote and the commit, with a line-level snapshot of price, discount, classification, effective rate and place of supply. Fiscal-year numbers use the invoice issue date in IST, for example `KD/26-27/0001`. Backdating a membership changes access dates only. Round each taxable line in paise. For inclusive prices derive the taxable base from the discounted gross amount and use the difference as tax. For exclusive prices apply the rate to the discounted taxable base. Allocate any odd paisa in a tax split consistently and confirm the rounding convention with the CA.
- Reserve an idempotency key per attempted action. Same intent and key return the original result, and changed input with the same key produces a conflict. Reprice stale quotes and require reconfirmation when the total or service dates change. Apply the lower of the percentage limit and rupee limit to the eligible pre-tax invoice. The defaults are 10% and ₹500. Owner approval is single-use and bound to the member, plan, proposed discount and requesting staff account.
- Allocate the next number by locking the applicable `invoice_counters` row inside the same transaction that writes the invoice, lines, membership, tender and audit event. Lock financial resources in a fixed order, including the cash business date when applicable. Keep rendering, network calls and notifications outside that transaction. A rollback consumes no number. A committed void keeps its number. Unique constraints cover both the rendered number and the year/sequence pair.
- Treat invoices as amounts billed and payments as confirmed money movements. A partial payment records the remaining receivable and promised-by date. Derive dues from the issued balance after applicable credits and confirmed allocations. The invoice number identifies the printable document. Individual payments have their own transaction IDs and provider or UPI references where applicable. Pending UPI or cheque payments do not count toward collections. Lock the invoice when applying a dues payment or refund so concurrent writes cannot overpay or over-refund. A reversal never doubles a previous refund. Distinguish voiding an incorrect entry from refunding money the gym actually received. Use a linked negative payment and the applicable credit-note workflow for the latter. Preserve the original amounts, actor, timestamp and reason.
- Block application-level hard deletes and direct financial edits. Revoke delete and truncate access, avoid cascading foreign keys out of customer and staff identities, and add database guards for immutable financial records. Existing audit rows keep the original staff identifier or an actor snapshot after account unlinking. Record the actor from the verified session, redact credentials and health details in audit diffs, and record the ingress IP with provenance. Where a trusted gateway forwards the original IP, use a signed, short-lived command context bound to the actor and request so a caller cannot supply a forged audit IP. A direct call without verified ingress context cannot produce a trusted IP.
- Keep plan validity in local dates and use half-open database ranges. A term ending on 11 Mar has an exclusive end of 12 Mar. For calendar-month plans, use the matching day in the target month as the exclusive end. When that day is absent, include the last day of the target month, so a one-month plan starting 31 Jan covers through 28 Feb in a non-leap year. Renew after the latest booked term or start today when expired. The gap-charging setting starts late renewals on the first uncovered day. Count admission once for the billing member, including an explicit waiver. Record original term, parent renewal, freeze intervals and amendment reason. Enforce the configured minimum, which defaults to seven days, and plan freeze allowances. Owner overrides are audited. Reserve one exclusion-checked base access period per person, including every family seat and transfers. Lock affected people in a stable order and reject a freeze that would extend into another booked base term. Review the booked terms before applying the freeze. Keep the original invoice price snapshot. Pro-rata uses the amount collected, capped at the discounted base-plan price, and the remaining days. Review unsettled invoices before changing a plan.
- Calculate cash closing as opening float plus posted cash receipts less cash expenses and refunds. Sum entered denominations on the server. Nonzero differences require a note. Lock one closing per business date. Late cash entries, voids and adjustments for a locked date go through the owner reopening flow with an audit reason. Reconcile UPI references separately.
- A4 and 80 mm receipts use the same recorded amounts and a printed ₹ symbol. Staff and linked members use authenticated downloads with private caching disabled. External receipt links are scoped to a single document for three days. They show the current void status. Rotate the signing key to revoke all outstanding links. Keep signed links out of logs.

## Navigation, daily work and validation

- Staff have a phone bottom bar for **Today**, **Members**, **Quick action**, **Payments** and **More**. The desktop uses the same pages with a sidebar. Keep global name, member ID and last-four-digits search within one tap. Use bounded roster pages with name, phone, code and last-four search. The plus sheet offers New member, Take payment, Renew, Check-in, New enquiry and Add expense according to permissions.
- First payments and renewals open from the member record with plan pricing, dates, outstanding dues and the required tender fields prefilled when known. Show a bottom confirmation sheet with the exact term, amount, discount and balance. Reserve undo for reversible non-money actions. Separate the public storefront rates from operational plan snapshots while sharing the approved published catalogue.
- Today uses bounded aggregates and a short recent-check-in list. Use clear notifications and measured refreshes. Show collection by tender, dues, expiring or lapsed members, enquiries and scheduled tasks. Role-aware task actions include WhatsApp, Call with captured outcome, Done and Snooze.
- Translate plan status and dues from their source records. Display tabular, right-aligned ₹ values and accessible status labels. Keep loading and failure states usable at 390 × 844. Time first registration plus payment under 60 seconds and a routine renewal under 20 seconds, against the brief's 30-second target for routine actions.
- On check-in, lock the member long enough to check the latest access period, freeze, plan hours and duplicate visit together. Use server time for admission. Save the attendance and desk result in the same transaction. Expired access beyond the three-day default grace period creates a desk alert. The grace setting accepts zero to seven days.
- Schedule the daily rule generation for 6:00 AM IST, which is 00:30 UTC for a UTC Cron scheduler. Use stable logical rule/subject/due-date keys for expiry, overdue dues, missed visits, birthdays, low PT packs and lead follow-ups. One partial unique index per subject type avoids nullable uniqueness gaps. Late runs reuse the same keys. A snooze changes visibility without changing task identity. Keep audit and alert work outside the critical check-in path. [Supabase Cron](https://supabase.com/docs/guides/cron)
- Build separate report queries for cash received, billed sales, refunds and outstanding dues using an explicit date range and the correct event date. Lead conversion retains a stable source and staff attribution. Trainers see their own commission plan version and calculated month, with cancellations and refunds handled as adjustments. Exports follow the same authorized projection as the screen and neutralize spreadsheet formula prefixes.

## Migration and release plan

| Phase | Additions and integration checks |
| --- | --- |
| 0 | This plan and the setup notes. The current workflow remains runnable and there are no new migrations to apply. |
| 1 | Staff grants and permission checks, gym register, protected document references, plans and locks for base access periods, ledger and approvals, invoices and receipts, Today, dues and audit. Seed the active existing owner in the staff mapping and verify access before switching the Studio shell. Preserve owner moderation and existing trial intake. |
| 2 | Attendance, rotating staff-issued QR, optional revocable static card, cash close and UPI reconciliation, lead timeline and reminder templates. Extend the existing `leads` table. Map `new` → New, `contacted` → Contacted, `joined` → Joined, and `not_interested` → Lost. Keep the trial write compatible and derive a real trial timestamp only from parseable existing slots. Update the existing 180-day lead cleanup so it cannot erase open follow-ups or conversion history. Retain de-identified reporting data where appropriate. |
| 3 | Owner staff UI, PT packs and commission snapshots, member linking and self-service, paper register entry, secondary CSV/XLSX import and encrypted backups. Dry-run the import, reconcile payment dates and balances, and link only verified accounts. Turn on paid-membership posting enforcement after access periods are populated. Unlink gym records safely when removing a login. |
| 4 | Workouts, diet, measurement records and private media, expenses and recurring drafts, full reporting and exports. Import health and legal documents only after their access and retention rules are checked. Cash spending records join the same locked cash ledger. |
| 5 | Optional stock and equipment, payment provider, WhatsApp Cloud API adapter and device ingest. Keep these disabled until explicitly provisioned. Device integrations use a scoped credential independent of studio users. |

Apply each migration set to a fresh local database and an upgraded copy with storefront/community fixtures. Exercise both old and new sign-in, trial intake, account deletion, storage access and owner paths. Test invoicing with independent concurrent database sessions and a forced transaction rollback. Check the 31 March to 1 April boundary in IST. Review the schema and permissions before a hosted push. Add indexes on member identifiers, active/expiry filters, time-ranged ledger queries, due task dates and foreign keys used in joins. Compare report totals against fixtures before opening the register. [Supabase migration deployment](https://supabase.com/docs/guides/deployment/database-migrations)

Each phase has a manual acceptance path:

| Phase | Expected manual check |
| --- | --- |
| 1 | Sign in as front desk on a 390 px viewport, register a member, quote quarterly, record 10% off and a verified partial UPI payment. Check the remainder and receipt, retry the request once, then issue two invoices concurrently and verify sequence continuity. Try over-cap approval, a previous-day void and a trainer payment read. |
| 2 | Open Reception on the laptop. With two phones, use one fresh QR, then replay it from one account. Verify expired access shows red and creates an alert. Queue a manual entry offline and review the result after sync. Freeze an eligible term, verify the end date, then close a mismatched drawer and verify that a note is required. Run reminder generation twice for the same IST date and check one task per key. |
| 3 | Enter and resume paper rows on a laptop, including a duplicate phone. Check opening receipts and report separation. Stage a 50-member workbook as the secondary path. Inspect the error report, apply valid rows and retry. Link a member, inspect their own data, disable the staff account with its session open, and restore a nightly backup to a disposable project. |
| 4 | Compare date-range reports and CSV totals with the seeded ledger, check expiry and renewal boundaries, and verify that trainers and members see only permitted assignments and measurements. |
| 5 | Add stock, sell one unit and compare the invoice, payment and movement. Report equipment trouble and record service. Use Razorpay test mode for a signed capture before enabling live checkout. |

## New environment and secret settings

These belong to the phase that introduces their feature. Existing Supabase, R2, site URL, and Resend configuration stays in use.

| Setting | Phase and location |
| --- | --- |
| `RECEIPT_LINK_SIGNING_KEY` | Phase 1 Worker secret. Signs short-lived document-scoped share links. Rotate with the documented share expiry and revocation policy. |
| `OPERATIONS_AUDIT_SIGNING_KEY` | Phase 1 Worker secret with a matching Supabase Vault entry. Attests original request context for audited mutations. |
| Reception, QR and link secrets | Generated inside PostgreSQL. Reception and one-time codes are stored as hashes. Rolling QR uses a per-member secret. |
| `BACKUP_DATABASE_URL` | Phase 3 GitHub Actions secret. Use a read-only backup principal and verified TLS. Use the shared session pooler if the runner needs IPv4. |
| `BACKUP_R2_ACCOUNT_ID`, `BACKUP_R2_BUCKET` | Phase 3 GitHub Actions variables for the private backup destination. |
| `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY` | Phase 3 GitHub Actions secrets. Scope the credential to the backup bucket and required object operations. |
| `BACKUP_AGE_RECIPIENT` | Phase 3 GitHub Actions variable with the public encryption recipient. Retain the private decryption key separately under owner control. |

GSTIN, classification, UPI ID, opening float, discount caps, rules and message templates are audited database settings. Optional Razorpay uses `RAZORPAY_ENABLED`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. The member app exposes online checkout only when all four are configured.

## Phase 0 checks

From the repository root:

```sh
npm run typecheck
npm test
npm run dev
```

Open the existing storefront and sign-in on the URL printed by the dev server. A configured owner can also open the existing Studio. Read the [operational setup additions](../SETUP.md#gym-operations-setup), then compare the payment, reception and trainer release checks with the permission matrix above. Phase 0 requires no data conversion, migration, hosted deployment or credential changes.

## Operational boundaries

- Member renewal starts with a request. Reception approves it and issues the renewal invoice. The member then pays through UPI or optional online checkout. Staff confirm manual UPI from the bank record.
- Register entry is the primary paper migration path. CSV and XLSX imports retain their validation preview. Imported dues are available in Dues, with the balance carried on the opening receipt.
- Product stock adjustments are audited. When a product comes back after a refund, record a stock-in adjustment with the reason.
- Cheque collections are entered once the funds clear. Manual refunds record the money movement and preserve the original invoice number.
- Reception can queue a manual entry while the screen is open and connectivity drops. Admission is confirmed by the server after reconnecting.
- GST defaults off. Confirm invoice particulars and credit-note treatment with the CA before switching GST on. The cash-basis P&L shows confirmed collections less recorded expenses and is an operational report.
- The ₹0 target and the phone workflow timings depend on measured live usage. Test on the reception device, with the gym's network, printers and storage, before switching off the paper register.

## Default operating rules

| Plan | Price | Rules |
| --- | ---: | --- |
| Monthly | ₹1,500 | One calendar month |
| Quarterly | ₹4,000 | Three calendar months |
| Half-yearly | ₹7,000 | One freeze, up to 15 days total |
| Yearly | ₹12,000 | Two freezes, up to 30 days total |
| Morning-only Monthly | ₹1,200 | Access from 05:00 to 11:00 IST |
| Couple Quarterly | ₹7,500 | Two named members |
| Personal training add-on | ₹3,000 | One calendar month |

The ₹500 admission fee applies on the first base membership. An owner or manager can waive it. Each freeze defaults to a seven-day minimum. The owner can change the minimum in Settings or override the allowance for a specific exception. Membership transfers start disabled. The defaults are placeholders and can be edited in Studio settings.
