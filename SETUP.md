# KD Fitness Gym setup

Run `npm ci` and `npm run dev`, then open `http://127.0.0.1:3000`. The storefront previews with labelled sample content before providers are connected. Member sign-in, bookings, and R2 uploads require a configured backend.

For the front-desk and membership extension, see the [Phase 0 operations plan](docs/gym-operations.md) and the [gym operations setup](#gym-operations-setup).

## Local verification

```sh
npm ci
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

The local OpenNext preview scored 100 in all four Lighthouse mobile categories across the eight public routes. The home page measured 788 ms LCP, zero CLS and 146,859 bytes of transferred JavaScript. Those results are from a simulated mobile audit without hosted gym data. The production Worker dry run passed. The Postgres suite and development seed passed against an isolated PostgreSQL 17 database. The production npm dependency audit was clear. The full audit lists moderate advisories in OpenNext’s build-time glob dependency chain.

The Playwright suite starts its own local fixture services. It exercises OTP and onboarding, lift submission and moderation, story expiry, direct Studio authorization, and a 375 px viewport. The recorded test clip contains a solid colour only. The separate SQL suite runs real Postgres authorization and expiry checks. OpenNext preview adds a production PWA check.

```sh
npm run preview -- --ip 127.0.0.1 --port 8787
# In another terminal
KD_WORKER_ORIGIN=http://127.0.0.1:8787 npm run test:e2e
```

| Phase | Local entry point | What to look for |
| --- | --- | --- |
| 0 | Open `supabase/templates/otp.html` | Branded code panel with the Supabase token expression |
| 1 | `npm run dev`, then `/` | Mobile storefront, comparison slider, carousel, podium and trial link |
| 2 | `/sign-in` and `/onboarding` on local Supabase | Code email, six code boxes, unique handle and membership request or join code |
| 3 | `/app/create?mode=lift` and `/app/leaderboard` | Proof upload, verification status, division and ranking filters |
| 4 | `/studio` with the seeded or assigned owner account | Moderation, member approvals, lead exports, site settings, join code and audit entries |
| 5 | `/app/create?mode=post` and `/app/settings` | Progress posts, reactions, profile grid and privacy controls |
| 6 | `/app/create?mode=story` and `/app/stories` | Quote presets and 24-hour viewer. SQL tests check the server-side expiry boundary |
| 7 | `/trial`, `/app/notifications` and OpenNext preview | Trial requests, in-app notices, mobile install manifest and offline fallback |


## Assumptions

- KD Fitness operates one gym in India. Opening hours, booking slots, lift dates, and leaderboard periods use `Asia/Kolkata`. Expiry and audit timestamps use UTC. Prices display in INR and the interface uses English.
- `config/site.ts` will hold the typed business details and defaults. The owner can override approved fields in Studio. Until the owner supplies the address, contact information, prices, hours, trainer details, reviews and media, the local preview will use labelled placeholders. No stock photos of identifiable people, invented testimonials, or fake contact links ship as real gym content.
- A trial submission is a request. The gym confirms the slot directly. The app takes no payment and uses WhatsApp deep links and `tel:` links.
- The gym owns a DNS domain it can verify for transactional email, or supplies one before public email sign-in goes live. The website can use a free `workers.dev` address.
- The first owner signs in and completes the profile fields before a database administrator assigns the role by user UUID. Membership approval promotes a user to Member. Owner assignment stays a database-admin operation.
- The public promotional site can be cached. Member, studio, authentication and private-media responses are private and use `no-store`. The PWA caches public assets and an offline screen only.
- Members can keep logging in an open training screen while offline. Previously viewed exercise and food catalogs are cached locally. Use **Profile → Sync journal** on each device when online to move finished workouts, meal entries and training preferences across devices.
- Avatar editing during onboarding is a scoped exception to member-only media uploads. A signed-in user can upload an avatar for their own profile. An approved membership is required for lifts, posts and stories.
- Public results show verified entries only. The member podium reserves ranks 1–3 for verified lifts. If the would-be result in one of these slots is unverified, show **Awaiting verification** in that slot with no medal or published rank for that lift. Lower member rows can include unverified lifts. The verified-only view closes gaps. Ranking chooses one best eligible lift per athlete after applying filters and breaks ties by earliest performance date, then submission time and stable ID.
- Open is its own division for members who prefer not to say. It supports absolute rankings. DOTS uses the published Men or Women coefficients and the lift-day bodyweight where applicable. Single-lift DOTS is a custom application of the powerlifting formula. Big 3 uses the best eligible single for each of squat, bench and deadlift in the selected period, with the latest eligible component’s recorded bodyweight and date as the total’s scoring reference. All three components must be verified for a verified total. Relative scores and weight classes can reveal approximate bodyweight, even when the exact field is private.
- Verified and active lift proof stays available while storage allows. Owner-removed material is held for up to 90 days for disputes. Account deletion revokes access and queues media erasure. Retain only necessary, minimised audit facts. The public privacy notice and lead retention schedule require the owner's review before publishing. [MeitY's DPDP rules and commencement timeline](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa?pageTitle=Digital-Personal-Data-Protection-Rules-2025%3B)

## Free-tier limits and trade-offs

| Service | Included allowance relevant to KD Fitness | What happens at the limit |
| --- | --- | --- |
| Cloudflare Workers Free | 100,000 dynamic requests/day, 10 ms CPU/invocation, 128 MB memory, 50 subrequests/invocation, 64 MiB uncompressed bundle and 1 second startup. Static asset requests are free. | Dynamic requests can fail at the request or runtime resource limits. Keep public assets static and move ranking and pagination into Postgres. Verify measured CPU in the actual Worker. [Pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Runtime limits](https://developers.cloudflare.com/workers/platform/limits/) |
| R2 Standard | 10 GB-month, 1 million Class A operations and 10 million Class B operations per month. Internet egress is free. | R2 requires a subscription checkout and bills overages. App-side reservations stop new uploads at 8.5 GB of stored and reserved media. Check billing alerts for request volume and other buckets in the same account. [Pricing](https://developers.cloudflare.com/r2/pricing/) · [Account setup](https://developers.cloudflare.com/r2/get-started/) |
| Supabase Free | Two active projects, 500 MB database quota per project, 50,000 monthly active users, 5 GB uncached and 5 GB cached egress, 500,000 Edge Function invocations/month. Realtime includes 200 peak connections and 2 million messages/month if enabled. | Free projects can pause after a week of inactivity. Exceeded quotas can trigger service restrictions. A disk approaching capacity can independently make the database read-only. Use direct R2 media, bounded queries and regular owner-controlled backups. [Pricing](https://supabase.com/pricing) · [Database and disk limits](https://supabase.com/docs/guides/platform/database-size) |
| Resend Free | 100 emails/day and 3,000/month across Auth and owner email if they share the account. Custom Supabase SMTP starts with an additional project-level sending limit of 30 emails/hour. | Code delivery can be throttled, especially if all 500 members join on the same day. Preserve headroom for sign-in, keep staff alerts visible in Studio, and stagger email enrolment. Google sign-in does not consume this email budget. [Resend pricing](https://resend.com/pricing) · [Supabase SMTP limits](https://supabase.com/docs/guides/auth/auth-smtp) |

Five hundred accounts are a reasonable target. Five hundred members uploading one 25 MB lift each would require **12.5 GB** before posters, profile photos, progress photos or stories. Even at an average of 8 MB, one retained proof per member per month adds **4 GB each month**. Ten 15 MB video stories per day add about **0.3 GB** at two days' retention. Media volume and retention determine the cost.

The upload budget includes committed objects and outstanding reservations. The app will check capacity atomically before signing an upload and tell members when it is full. Failed and abandoned uploads enter a cleanup queue. Stored bytes remain accounted for until R2 confirms deletion. Use a gym-owned account with headroom for other R2 buckets and enable usage alerts. The byte guard controls this app's media, while the provider meters account usage and operations. **₹0 is achievable with controlled usage and an existing sender domain.** A new domain, R2 overage, or a paid uptime guarantee costs extra.

Two timing targets need distinct checks. Story access ends at 24 hours even if cleanup is delayed. Normal cleanup should delete the objects shortly after expiry, with 48 hours as the deletion target. R2's two-day lifecycle starts expiry processing at about 48 hours and deletion typically follows within another 24 hours. Monitor the primary job because the lifecycle is an asynchronous backup. Once a viewer has received media bytes, the service cannot retract those copies. [R2 lifecycle timing](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)

A maximum-size 25 MB clip takes about 40 seconds to transfer at 5 Mbps before any setup time. The under-30-second lift flow is a target for typical smaller clips on a measured connection. The interface will show byte progress, allow cancellation, and retain entered lift details across a retry. The last phase measures the 2.5 s LCP, 0.05 CLS, 170 KB compressed JavaScript, Lighthouse and 60 fps targets on mobile. These are acceptance targets for built software.

## Repository map

Feature routes, migrations, and tests live in the following directories.

```text
kdFitness/
├── .env.example
├── .gitignore
├── SETUP.md
├── package.json
├── package-lock.json
├── next.config.ts
├── open-next.config.ts
├── wrangler.jsonc
├── postcss.config.mjs
├── tsconfig.json
├── proxy.ts
├── playwright.config.ts
├── vitest.config.mts
├── app/
│   ├── layout.tsx
│   ├── globals.css
│   ├── (public)/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   ├── plans/page.tsx
│   │   ├── leaderboard/page.tsx
│   │   ├── trial/page.tsx
│   │   ├── visit/page.tsx
│   │   ├── privacy/page.tsx
│   │   ├── terms/page.tsx
│   │   └── community-guidelines/page.tsx
│   ├── sign-in/page.tsx
│   ├── suspended/page.tsx
│   ├── auth/callback/route.ts
│   ├── onboarding/page.tsx
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   ├── leaderboard/page.tsx
│   │   ├── create/page.tsx
│   │   ├── stories/page.tsx
│   │   ├── u/[handle]/page.tsx
│   │   ├── settings/page.tsx
│   │   └── notifications/page.tsx
│   ├── studio/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   └── [section]/page.tsx
│   ├── api/
│   │   ├── auth/
│   │   ├── media/
│   │   ├── studio/
│   │   ├── community/
│   │   └── trial/
│   ├── manifest.ts
│   ├── robots.ts
│   └── sitemap.ts
├── components/
│   ├── ui/
│   ├── navigation/
│   ├── storefront/
│   ├── community/
│   └── studio/
├── config/site.ts
├── lib/
│   ├── supabase/
│   ├── auth/
│   ├── leaderboard/
│   ├── media/
│   ├── notifications/
│   ├── validation/
│   └── site-settings/
├── public/
│   ├── demo/
│   ├── fonts/
│   ├── icons/
│   ├── offline.html
│   ├── og.png
│   └── sw.js
├── supabase/
│   ├── config.jsonc
│   ├── migrations/
│   ├── seed.sql
│   ├── tests/
│   ├── templates/otp.html
│   └── functions/
│       ├── auth-send-email/
│       └── media-cleanup/
└── tests/
    ├── unit/
    └── e2e/
```

## Environment variables

Use [`.env.example`](.env.example) as the source for variable names. The app environment uses ignored `.env.local` for Next.js and `.dev.vars` for the Worker preview. Set production runtime values in Cloudflare. Set Edge Function secrets separately in Supabase. Never paste credential values into issues, chat, shell arguments or tracked files.

| Variables | Where they go |
| --- | --- |
| `SITE_URL` | App runtime, including local preview. Use the canonical HTTPS origin in production. |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | App runtime for user-scoped Supabase clients. Both are non-privileged values. |
| `SUPABASE_SECRET_KEY` | Server only. Use for narrow admin operations such as Auth user deletion after authorization. Normal app data access uses the actor's session so RLS applies. Functions use a scoped database interface where possible. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Optional CAPTCHA. The site key is public and the secret goes into Supabase Auth CAPTCHA settings and any app routes verifying it. Use separate local and production keys. |
| `RATE_LIMIT_PEPPER`, `JOIN_CODE_PEPPER` | Separate random secrets for rate-limit identifiers and join-code hashing. Share the rate-limit pepper between the app and Auth hook if they calculate the same key. |
| `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `MEDIA_BUDGET_BYTES` | App server configuration. The cleanup function needs the bucket coordinates and a scoped R2 credential as well. The access key and secret stay server-side. |
| `RESEND_API_KEY`, `AUTH_FROM_EMAIL`, `OWNER_NOTIFICATION_EMAIL` | Resend sending key and verified From address in the Auth hook and owner notification adapter. The recipient email is configured on the app server. |
| `AUTH_EMAIL_TRANSPORT` | Edge Function only. Set `smtp` for the SMTP transport, or `http` for Resend’s HTTPS API after validating the fallback. |
| `AUTH_SEND_EMAIL_HOOK_SECRET` | Auth dashboard and function only. Use the shared secret generated for this hook. |
| `MEDIA_CLEANUP_SECRET` | Supabase Vault and the cleanup function. Use a separate random value. |

Google OAuth credentials live in Supabase Auth's Google provider settings. SMTP credentials, if using the SMTP configuration below, live in Supabase Auth's SMTP settings. CLI login and database passwords are tool credentials, separate from app runtime values.

## 1. Create the Supabase project

1. Create a Supabase Free project owned by the gym. Select the specific South Asia (Mumbai) region for the primary database. Store the database password in the owner's password manager. [Supabase regions](https://supabase.com/docs/guides/platform/regions)
2. Open the Connect dialog or API Keys tab. Record the project URL, reference and publishable key. Create a secret key for server-only administrative work. Never permit client-supplied identity, role or status to authorize a mutation. [API keys](https://supabase.com/docs/guides/getting-started/api-keys)
3. In Auth, enable the Email provider, keep confirmation enabled and leave anonymous sign-ins disabled. Under URL Configuration, set the production Site URL and allow the exact hosted `/auth/callback` URL. Add local callback URLs to the development project. Use exact origins for any separate staging environment. [Auth redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
4. Enable CAPTCHA with a dedicated Turnstile widget when deploying publicly. Register the correct hostnames in Cloudflare and use the matching secret in Supabase. Keep Supabase's built-in 60-second resend protection in addition to the app limit. [Supabase CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha) · [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)

## 2. Enable Google sign-in

1. In Google Cloud, create an OAuth project owned by the gym. In Google Auth Platform, fill in Branding and Audience and choose External for gym members. Use the basic `openid`, `email` and `profile` scopes. Supply the gym's website and privacy-policy URLs for production. Follow Google's domain and brand verification requirements when they apply. [Google OAuth launch requirements](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)
2. In Clients, create a **Web application** OAuth client. In Authorized redirect URIs, paste the callback shown in the hosted Supabase Google provider settings, typically `https://PROJECT_REF.supabase.co/auth/v1/callback`. For a separate local OAuth client using local Supabase, use `http://127.0.0.1:54321/auth/v1/callback`. The application callback, such as `https://YOUR_WORKER.workers.dev/auth/callback`, is a separate URL registered with Supabase in step 1. [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
3. In Supabase Auth → Sign In / Providers → Google, enable Google and paste the client ID and secret. Use Google's External Testing audience for controlled testing, then move to production before a broader launch. Testing is capped at 100 invited users. Verify both a fresh Google account and a returning account. [Google OAuth app states](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)

The browser uses same-origin Next.js endpoints for auth and application data. Server-side PKCE and OTP verification establish Supabase SSR cookies. Session cookies are HttpOnly, Secure on HTTPS, and SameSite=Lax. Avoid a browser Supabase Auth client because its refresh flow expects access to these cookies. `proxy.ts` refreshes sessions and gates routes. Server layouts, mutation handlers and RLS enforce authorization independently. OpenNext labels Node Proxy support experimental, so verify cookie refresh and redirects in workerd and with OAuth on the hosted deployment. If the adapter fails that gate, use its supported middleware path with the same server checks. [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/advanced-guide) · [OpenNext compatibility](https://opennext.js.org/cloudflare)

## 3. Set the OTP template and email delivery

For a small pilot with no domain purchase, use a dedicated gym Gmail inbox and Supabase's custom SMTP settings. Enable 2-Step Verification on that Google account, create an app password, and enter it directly in the Supabase dashboard. Use `smtp.gmail.com` on port `587`, the Gmail address for both Username and Sender email, and **KD Fitness Gym** for Sender name. Leave the Send Email hook disabled when using this setup. Then apply the OTP template in step 2 and test delivery to another inbox. Gmail has sending limits and can temporarily throttle delivery. [Supabase Gmail SMTP setup](https://supabase.com/kb/troubleshooting/using-google-smtp-with-supabase-custom-smtp-ZZzU4Y) · [Google app passwords](https://support.google.com/accounts/answer/185833) · [Gmail sending limits](https://support.google.com/mail/answer/22839)

For Resend, use the steps below with an existing sender domain. Keep the sending provider on its free allowance if this deployment has a zero-spend budget. Supabase’s shared SMTP is restricted to project team addresses and new Free projects need custom SMTP to edit the OTP templates. [Supabase SMTP limits](https://supabase.com/docs/guides/auth/auth-smtp) · [Free-tier template requirements](https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier) · [Resend pricing](https://resend.com/pricing)

1. Add a sender such as `auth.YOUR_DOMAIN` to Resend and verify the DNS records it provides. Configure SPF, DKIM and DMARC for the sender domain. Create a sending-only API key and use a verified From address, for example `KD Fitness Gym <no-reply@auth.YOUR_DOMAIN>`. [Verified domains](https://resend.com/docs/dashboard/domains/introduction)
2. In Supabase Auth → Email → Templates, open **Magic Link**, set the subject to **Your KD Fitness sign-in code**, and paste [the full OTP template](supabase/templates/otp.html). Use the same code template for **Confirm signup** if that template is used on the first email sign-in. The email shows `{{ .Token }}`. Set OTP length to 6 and expiry to 600 seconds where available in Auth settings. In a dev browser and inbox, verify that both new and returning users receive a six-digit code. [Passwordless email sign-in](https://supabase.com/docs/guides/auth/auth-email-passwordless)
3. For the native SMTP setup, open Auth → Email → SMTP Settings and enable custom SMTP. Use host `smtp.resend.com`, port `587`, username `resend`, and the Resend sending key as the password. Use the verified address as Sender email and **KD Fitness Gym** as Sender name. Save and send a code to an address outside the Supabase project team. The built-in provider is only for restricted testing. [Supabase SMTP setup](https://supabase.com/docs/guides/auth/auth-smtp) · [Resend SMTP settings](https://resend.com/docs/send-with-smtp)
4. For the planned production flow, deploy the Phase 2 `auth-send-email` function and enable it in Auth → Hooks → Send Email. Use its HTTPS endpoint and the generated hook secret. Configure the function with the Resend key and verified address. The function authenticates the signed hook request with the shared secret and enforces the rolling five-per-email hourly cap in Postgres before delivery. Configure this endpoint for webhook signatures at the handler because Auth does not send a member JWT. Supabase gives the enabled hook precedence over native SMTP. This keeps the limit enforced at delivery even for requests that reach Supabase directly. [Auth hook availability](https://supabase.com/docs/guides/auth/auth-hooks) · [Send Email hook behaviour](https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook)
5. For SMTP delivery inside the hook, test `smtp.resend.com:465` with implicit TLS from the hosted Edge Function. Supabase Edge Functions block ports 25 and 587. The hosted hook must complete within Supabase's five-second timeout. If the hosted SMTP test fails that gate, use Resend's HTTPS Email API from the same signed hook and keep the native SMTP settings for controlled diagnostics. Choose the transport during deployment so one request cannot send twice after an ambiguous SMTP timeout. [Resend SMTP settings](https://resend.com/docs/send-with-smtp) · [Supabase Edge limits](https://supabase.com/docs/guides/functions/limits) · [Resend Email API](https://resend.com/docs/api-reference/emails/send-email)

The hook will use the same checked-in HTML template, substituting the provider-issued numeric code. Enforce recipient limits and idempotency across concurrent hook calls. Keep tokens, code values and full recipient addresses out of logs. The app will display a 60-second resend countdown and handle rate limits, invalid codes and expired codes. The owner notification adapter will use the same provider via HTTPS and link to the authenticated Studio item. The lead or report is saved even if the alert cannot be delivered.

## 4. Create the private R2 bucket, CORS, lifecycle and token

1. In Cloudflare, open **Storage & databases → R2 → Overview**, complete the R2 subscription checkout, then create a **Standard** bucket named `kd-fitness-media`. Leave `r2.dev` public access and public custom domains disabled. Record the account ID. The S3 endpoint is `https://ACCOUNT_ID.r2.cloudflarestorage.com`, with region `auto`. [R2 setup](https://developers.cloudflare.com/r2/get-started/)
2. Under the bucket's CORS policy, add the application origins for presigned uploads. Replace the example Worker hostname. Use localhost only on the development bucket once a separate production bucket is in use. Use a separate development token with access to that bucket only. [R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/)

```json
[
  {
    "AllowedOrigins": ["http://127.0.0.1:3000", "https://YOUR_WORKER.YOUR_SUBDOMAIN.workers.dev"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type", "If-None-Match"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

3. Under **Object Lifecycle Rules → Add rule**, name the first rule `expire-stories`, set the prefix to `stories/`, and delete objects after **2 days**. The database queue handles abandoned uploads on the next cleanup cycle. Keep permanent media outside the `stories/` prefix. [R2 lifecycle rules](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
4. Under **Manage R2 API Tokens**, create an Account API Token with **Object Read & Write** scoped to the media bucket. Add the generated access key ID and secret to server configuration when testing avatars in Phase 2. Use a separately revocable bucket-scoped credential for scheduled cleanup. [R2 credentials](https://developers.cloudflare.com/r2/api/tokens/)

Phase 2 uses the upload flow for avatars and Phase 3 adds lift proof. The server verifies identity and role, validates purpose, MIME and byte count, and reserves capacity before issuing a short-lived, single-object PUT. The browser sends its Blob straight to R2. Finalization checks actual object length and content before publishing. The PUT signs the content length, type and `If-None-Match: *` condition so a retry cannot replace a committed object. The database holds its byte reservation until cleanup confirms deletion. The release test must establish that the signed byte length is enforced at PUT time with real browsers and R2. A post-upload size check alone cannot bound storage consumption. [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)

Browser re-encodes images as WebP to strip metadata, with a 1600 px long edge and a required alt label. Video proof accepts MP4, MOV and WebM in codecs the browser can decode, checks duration, makes a poster and strips unnecessary container metadata from supported inputs before upload. Browser checks catch ordinary input errors and the server independently checks the recorded format, byte count and applicable limits. Device and codec combinations that cannot produce a playable poster receive a clear error. Prefer H.264 MP4 for broad playback.

Media reads go through a same-origin route that checks the affected record and viewer. The route supports byte ranges for video and uses private, uncached responses. A story cannot start a new media request after its server-side expiry. The public page can serve only owner-featured, consented transformation images.

## 5. Run migrations and assign the owner

Run these commands from the repository root. Local development uses the pinned Supabase CLI v3 and Docker. The first three commands operate on the local stack. The last commands explicitly target the production project. Verify the printed project reference and migration list before approving the push. [Supabase CLI v3 targets](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3) · [Migration deployment](https://supabase.com/docs/guides/deployment/database-migrations)

```sh
npm ci
npx supabase start
npx supabase db reset
npx supabase test db

npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --dry-run --remote
npx supabase db push --remote
npx supabase migration list --remote
```

The local seed creates 20 synthetic accounts, lifts, posts, quotes and one trial request. The development server shows the labelled sample media without contacting R2. Real uploads use R2. The local owner signs in as `owner@kd.example` and retrieves the six-digit code from Local SMTP at `http://127.0.0.1:54324`. The production migration push leaves the synthetic seed out. After the owner signs in with the account they will keep and saves their onboarding profile, copy that user's ID from Auth → Users. In the hosted project's SQL Editor, replace the placeholder UUID and run this one-time data update. Expect one returned row with role `owner`. If zero rows return, confirm the user is active and that the profile already exists.

```sql
update public.profiles
set role = 'owner'
where id = 'REPLACE_WITH_OWNER_AUTH_USER_UUID'::uuid
  and status = 'active'
  and role in ('user', 'member')
returning id, handle, role, status;
```

Reload the owner session and check that `/studio` opens. Verify that a member's direct request to a Studio mutation receives HTTP 403. The migration tests must prove RLS and column grants protect roles, statuses, private attributes, join-code hashes, lift media and the owner audit log. Approvals, verification and moderation use a database transaction for the state change, audit entry and relevant in-app notifications.

Scheduled deletion and outbound media cleanup are disabled on KD Fitness. The regular migrations install the app without these jobs or their deletion functions. Expired stories disappear from the feed through their existing expiry filter. If the owner approves retention jobs in the future, review and install [the cleanup functions](supabase/maintenance/cleanup_functions.sql) and [the cleanup schedule](supabase/maintenance/enable_scheduled_cleanup.sql) separately. [Supabase Cron](https://supabase.com/docs/guides/cron)

### Deploy the Edge Functions

When using the optional signed email hook with Resend, configure `AUTH_SEND_EMAIL_HOOK_SECRET`, `RATE_LIMIT_PEPPER`, `RESEND_API_KEY`, `AUTH_FROM_EMAIL` and `AUTH_EMAIL_TRANSPORT` in the Supabase dashboard. Supabase injects its project URL and service-role key.

```sh
npx supabase functions deploy auth-send-email
```

Test the first sign-up and a returning sign-in with the selected mail transport. If media cleanup is approved later, also deploy `media-cleanup`, configure its R2 credentials and `MEDIA_CLEANUP_SECRET`, and set the matching `kd_cleanup_url` and `kd_cleanup_secret` Vault entries before enabling its schedule.

## 6. Deploy to Cloudflare Workers with OpenNext

1. The lockfile pins Next.js 16.4.6 and OpenNext 1.20.17. The adapter pin keeps the Next.js Proxy cookie path working on Cloudflare. Use Node.js 24 LTS for development. Set `wrangler.jsonc` to `.open-next/worker.js` and `.open-next/assets`. Enable `nodejs_compat` and use a tested compatibility date. Use Workers for SSR and OpenNext. Application code uses portable Next.js APIs and S3-compatible storage so it can move to Vercel Pro if needed. [Next.js support](https://nextjs.org/support-policy) · [OpenNext configuration](https://opennext.js.org/cloudflare/get-started) · [OpenNext cookie issue](https://github.com/opennextjs/opennextjs-cloudflare/issues/1506)
2. Set the canonical `SITE_URL` for your environment. Put runtime secrets in Cloudflare Variables and Secrets, or in an ignored `.env.production.local` for the initial CLI deployment. Keep `NEXT_PUBLIC_` prefixes off secrets. Use the same canonical origin in Supabase redirect settings and R2 CORS. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
3. Run the Node development server and the Worker preview separately. Use the preview's printed URL and add that exact local origin to the development Auth and R2 allowlists if testing those features. Preview with ignored `.dev.vars` values and a local or development backend.

```sh
npm ci
npm run dev
# In a separate terminal from the same checkout:
npm run preview
```

4. For a first deployment with a local runtime secret input file, build with OpenNext, validate the Wrangler bundle in dry-run mode, and deploy only when ready for the chosen domain to serve the build. Later deployments can use `npm run deploy` with the Worker secrets already configured.

```sh
npx wrangler login
npx opennextjs-cloudflare build
npx wrangler deploy --dry-run
npx wrangler deploy --secrets-file .env.production.local
```

5. Check `workers.dev` or the configured domain. Complete first-time Google and OTP flows, confirm owner removal propagates to an already-open leaderboard, inspect Worker errors and CPU in Cloudflare, verify private assets after sign-out or suspension, and submit a test lead. Check the site at 375 px and 390 × 844 with reduced motion enabled and disabled. Run Lighthouse mobile on the deployed public pages and check a mid-range Android on 4G separately. Confirm the OTP provider and R2 usage before opening membership.

## OTP template and credential-file check

Run from the workspace root.

```sh
test -s SETUP.md && test -s .env.example && test -s supabase/templates/otp.html
rg -n '^## ' SETUP.md
rg -n -F '{{ .Token }}' supabase/templates/otp.html
git check-ignore .env.local .env.production.local .dev.vars supabase/functions/.env
```

Expect the runbook headings, one OTP token match, and the ignored paths. Open `supabase/templates/otp.html` locally to see the dark KD Fitness email and its volt code panel. Supabase substitutes the template expression when sending.

## Gym operations setup

These procedures accompany the [gym operations rollout](docs/gym-operations.md). The storefront and member-community setup is above.

### Start from the paper register

1. Sign in as owner and open **Studio → Settings**. Enter the gym name, receipt address and phone, and the UPI ID. Review the seven starter plans and prices. GST starts off because KD Fitness is currently unregistered.
2. Grant staff access by existing account handle. On the laptop, open **Studio → Register entry** and work through the Today checklist. Use Enter or Tab to move across the grid. Dates accept DD/MM, DD/MM/YY or YYYY-MM-DD. Blank end dates follow the selected plan. Check the last valid day against the paper register before saving.
3. Enter the amount already paid, its payment mode and the balance due. A saved row stays visible when you return. The opening receipt has an `OB-` prefix. Historical payments are separate from live revenue and cash closing. Later collections on the opening balance count on the day received.
4. Use **Import roster** as the secondary route for an existing CSV or workbook. Run the preview and correct duplicate phone numbers before importing. Rows with a plan get opening receipts. Rows with no plan may be imported as contact records with zero paid and due amounts.
5. Collect new payments through Payments. Dismiss the Migration checklist from an owner or manager session after the transition.

### Laptop reception setup

1. Grant the receptionist the Front desk role. On the gym laptop, open **Studio → Reception** at `/studio/reception`. Press F11 or use **Full screen**. Click **Enable sound** to allow audio in the browser. Keep the page open during the desk shift.
2. Ask members to scan the on-screen QR with their phone camera using the account linked to their gym record. The screen rotates the QR every 30 seconds. Each token is accepted for 45 seconds and can be used once per member. If sign-in runs past the expiry, scan the current code again.
3. Check that two linked members can use the same fresh QR, a second scan from the same member produces no extra attendance, and a member beyond the grace period gets a red result and a front-desk alert. A member within the configured expiry grace period gets amber.
4. For someone without the app, type their name or last four phone digits and click **Check in** once. Enable **Scan member card** if you want to use the laptop webcam with printed static cards. This camera mode starts off.
5. If the laptop slept, use **Record an earlier arrival** to save the member's actual IST arrival time. In Attendance, staff can record an override with a reason. While the reception page is open, a manual check-in for a previously found member can queue offline. Attendance is confirmed on reconnection. QR links require a live session and a fresh signed token.
6. The migration adds `public.reception_events` to the `supabase_realtime` publication where that publication exists. Check that front-desk sessions see live events on your hosted project. The screen polls as a fallback when the connection drops. [Supabase Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)

### Encrypted nightly database backup

Phase 3 adds `.github/workflows/backup.yml`. The workflow uses a standard Linux runner in the gym's private repository, runs nightly off the hour, and supports a manual rerun. Scheduled runs can be delayed or dropped, so use the last successful backup timestamp to catch a missed run. Nightly copies give a recovery point of up to 24 hours between successful runs. [GitHub Actions schedule behaviour](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

1. Create a private R2 Standard backup bucket. Set an object lifecycle to expire backup objects after 30 days. Lifecycle work is asynchronous, so storage can remain in the budget after an object is eligible for deletion. Create a dedicated backup-bucket credential and provision the GitHub variables and secrets listed in the operations plan. Configure budget alerts for R2, Supabase egress and Actions compute. [R2 lifecycle rules](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) · [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
2. On a trusted operator machine, generate an `age` encryption identity and save the private identity in the gym's password manager or offline recovery storage. Put the public recipient in GitHub Actions configuration. Give the backup job read access to the required database schemas via verified TLS, using a direct or session-mode connection from Supabase. Use a PostgreSQL client with a compatible server version. [age encryption](https://github.com/FiloSottile/age) · [Supabase database connections and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
3. Capture a consistent `pg_dump` snapshot of the app's business data and a separately controlled export of the portable Auth users and identities needed to rebuild links. Record the matching migration version with the backup. Exclude session and token state from recovery. Encrypt on the runner before uploading, keep plaintext out of artifacts and logs, and verify the stored encrypted object's size and checksum. The backup covers database media references. R2 photo files, OAuth provider setup and platform secrets have their own recovery procedures.
4. Restore into a disposable Supabase project first. Fetch the encrypted copy using a reader scoped to the backup bucket. Decrypt with the owner-held identity on a trusted machine. Apply the matching migrations and restore the compatible Auth identity data and application rows through the supported Supabase restore procedure. Keep outgoing email and scheduled tasks disabled for the drill. Review row counts, RLS, invoices, invoice counters, receipt references and payments. Verify an owner sign-in before considering a production recovery. [Supabase backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
5. Reconcile invoices and tenders issued after the snapshot against payment statements, till notes and saved documents before resuming billing. Confirm the highest previously issued number in each financial year and reconcile any missing records with the owner and CA before unlocking the next counter. This prevents a restored database from reusing an invoice number already given to a customer.

### GST billing setup

- Leave GST mode off until the CA confirms whether KD Fitness should charge GST and who the supplier of record is. For gym services classified in Group 99972, Notification 15/2025 shows 2.5% central tax subject to the input tax credit restriction. The GST Council's FAQ describes the combined rate as 5% without ITC. SAC 999723 is the published fitness-centre classification to review for this offering. Rates and codes can differ for supplements, equipment and other add-ons. [Rate notification](https://egazette.gov.in/WriteReadData/2025/266220.pdf) · [GST Council FAQ](https://gstcouncil.gov.in/sites/default/files/2025-09/faq.pdf) · [Service classification](https://www.gstcouncil.gov.in/sites/default/files/2024-02/explanatory_notes_01oct19.pdf)
- Once registered, open **Studio → Settings → We are GST registered**. Enter the legal supplier name, GSTIN, registered state, SAC and rate. Saving enables GST for eligible new invoices. Prior receipts keep their stored details. The GST summary is visible while registration is on. Set the approved SAC or HSN and rate per offering where needed. Determine place of supply per offering. For standard in-person gym fitness, use the site where the service is performed under IGST Act §12(4). Use the confirmed supplier and place-of-supply states to split CGST with SGST or UTGST as appropriate, or calculate IGST for an inter-state supply. [IGST Act](https://www.indiacode.nic.in/bitstream/123456789/2251/4/a2017-13.pdf)
- Preview an inclusive and exclusive sale with the same plan. Confirm discount allocation, rounding to the paisa, the correct tax split, and that line amounts add to the total. Check A4 and 80 mm output for the required particulars, invoice number, date and tax breakdown. Keep the consecutive financial-year number on every void. Ask the CA to confirm invoice particulars, any e-invoicing obligations and the credit-note treatment for issued invoices and refunds. [CBIC invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html)

### Run and verify Studio

Use the existing Supabase project for production. For local demonstration, start the Supabase stack and apply the migrations and synthetic seed to a fresh local project.

```bash
npm ci
npx supabase start
npx supabase db reset --local
cp .env.example .env.local
npx supabase status
npm run dev
```

Set the local Supabase URL, publishable key and server secret in `.env.local` using `npx supabase status`. The demo owner is `owner@kd.example`. The local OTP inbox is at `http://127.0.0.1:54324`. Trainer fixtures use `member2@kd.example` through `member4@kd.example`. Front-desk fixtures use `member5@kd.example` and `member6@kd.example`.

```bash
npm run typecheck
npm test
npx supabase test db
npm run build
```

To run all five operational browser tests, provide a fresh, disposable PostgreSQL database. The test fixture creates its own Auth shim and applies the real migrations. The database must have no `auth` or `ops` schema. The browser tests use a local HTTP fixture for OTP and pass production RPC calls to PostgreSQL.

```bash
OPERATIONS_TEST_DATABASE='postgresql://postgres@127.0.0.1:5432/kd_operations_e2e' npm run test:e2e
```

Run the concurrency test on a separate migrated database with an empty invoice ledger and `test`, `qa` or `e2e` in the database name.

```bash
OPERATIONS_TEST_DATABASE='postgresql://postgres@127.0.0.1:5432/kd_operations_qa' \
  node --test tests/sql/operations-concurrency.test.mjs
```

For a hosted rollout, apply the five `operations_*.sql` migrations in timestamp order. Link and preview the target before pushing.

```bash
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --dry-run
npx supabase db push
```

Configure `RECEIPT_LINK_SIGNING_KEY` as a unique long random Worker secret. To record trusted IPs, add `OPERATIONS_AUDIT_SIGNING_KEY` to the Worker and place that same value in the Supabase Vault under `operations_audit_signing_key`. Receipts, assets and QR keys use private access. Redeploy the existing media-cleanup Edge Function so it also recognises the `members/` object prefix.

From the owner's Studio, set the UPI ID, receipt contact details, cash float and discount limits. Grant staff access by existing account handle and enter the paper register. Verify owner, trainer, front desk and member sessions before enabling the paid-membership community gate.

### Receipt and backup checks

- Run an A4 and a thermal print against a supplier record with the gym's approved tax settings. Signed links expire after three days. A receipt fetched after a void shows the void state.
- The backup job runs at 02:07 IST and uses one exported PostgreSQL snapshot for the business and Auth dumps. Configure the session or direct connection with `sslmode=verify-full&sslrootcert=system`. The job uploads the encrypted manifests and dumps, then downloads each encrypted object to verify the checksum. Set the 30-day expiration on the private R2 backup bucket.
- For a restore drill, decrypt both dumps with the held `age` identity. Restore the portable Auth data before application data on a disposable project. Apply the matching migrations first so their RLS and grants are present. Remove only migration-seeded lookup rows on that empty restore target before loading the corresponding table data. Retain the target's migration history when loading from the business archive. Verify that protecting triggers, invoice sequences, media references and staff permissions are present before using the restored database.
- Keep Razorpay disabled for the free UPI flow. When testing checkout, set the app's Razorpay variables, subscribe to the `payment.captured` webhook at `/api/operations/razorpay` and test with sandbox keys. Owners can review captured payments that need manual matching in Payments.
- The existing fingerprint door stays on its own system. KD Fitness attendance uses staff-signed laptop reception and its QR or manual check-in.
