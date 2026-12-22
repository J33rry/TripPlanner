<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/dark/header.svg"/><img src="docs/readme/header.svg" alt="Roam — AI trip planner"/></picture>

<div align="center">

<a href="https://github.com/J33rry/TripPlanner"><picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/REPO-0d1117?style=flat-square&logo=github&logoColor=ffffff"/><img src="https://img.shields.io/badge/REPO-ffffff?style=flat-square&logo=github&logoColor=000000" alt="Repo"/></picture></a>
<a href="#setup"><picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/SETUP-0d1117?style=flat-square&logo=npm&logoColor=ffffff"/><img src="https://img.shields.io/badge/SETUP-ffffff?style=flat-square&logo=npm&logoColor=000000" alt="Setup"/></picture></a>
<a href="#reliability"><picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/RELIABILITY-0d1117?style=flat-square&logo=zod&logoColor=ffffff"/><img src="https://img.shields.io/badge/RELIABILITY-ffffff?style=flat-square&logo=zod&logoColor=000000" alt="Reliability"/></picture></a>
<a href="#process"><picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/AI%20USAGE-0d1117?style=flat-square&logo=claude&logoColor=ffffff"/><img src="https://img.shields.io/badge/AI%20USAGE-ffffff?style=flat-square&logo=claude&logoColor=000000" alt="AI usage"/></picture></a>

</div>

<br>

<a id="overview"></a>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/dark/s01.svg"/><img src="docs/readme/s01.svg" alt="01 overview"/></picture>

Roam is a trip planner. Spin the globe, say where you're going (one place or several) and where from, and Roam
recommends **places to visit** from Google Maps and travel guides, each with its source. You
tick the ones you want and they appear on the **map**. Then you keep your **flights, stays and
tickets** on the trip, and look up **things nearby** whenever you like. AI only helps choose:
it answers with ids from a list of real places, so it can't invent one.

```
input     where to, up to 5 places · travelling from · what you like
model     gemini 4 live · groq (gpt-oss) when it's busy
pipeline  guardrail → plan search → maps + travel guides → merge → pick
chat      “historic places” · “what about udaipur?” · “where can i eat near the fort?”
edit      tick places · inline edit · drag to reorder · remove, all without ai
bookings  flights, trains, buses, stays, ticket files · from the extension or by hand
voice     in the chrome extension · find and pick places, look nearby, search prices · undo · “hey roam”
saved     appwrite account · a url per trip · view-only share links
theme     light · dark · follows the system until you pick one
```

<br>

<a id="stack"></a>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/dark/s02.svg"/><img src="docs/readme/s02.svg" alt="02 stack"/></picture>

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Next.js%2016-0d1117?style=flat-square&logo=nextdotjs&logoColor=ffffff"/><img src="https://img.shields.io/badge/Next.js%2016-ffffff?style=flat-square&logo=nextdotjs&logoColor=000000" alt="Next.js 16"/></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/React%2019-0d1117?style=flat-square&logo=react&logoColor=ffffff"/><img src="https://img.shields.io/badge/React%2019-ffffff?style=flat-square&logo=react&logoColor=000000" alt="React 19"/></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/JavaScript-0d1117?style=flat-square&logo=javascript&logoColor=ffffff"/><img src="https://img.shields.io/badge/JavaScript-ffffff?style=flat-square&logo=javascript&logoColor=000000" alt="JavaScript"/></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Groq-0d1117?style=flat-square&logoColor=ffffff"/><img src="https://img.shields.io/badge/Groq-ffffff?style=flat-square&logoColor=000000" alt="Groq"/></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Zod-0d1117?style=flat-square&logo=zod&logoColor=ffffff"/><img src="https://img.shields.io/badge/Zod-ffffff?style=flat-square&logo=zod&logoColor=000000" alt="Zod"/></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Google%20Maps-0d1117?style=flat-square&logo=googlemaps&logoColor=ffffff"/><img src="https://img.shields.io/badge/Google%20Maps-ffffff?style=flat-square&logo=googlemaps&logoColor=000000" alt="Google Maps"/></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Appwrite-0d1117?style=flat-square&logo=appwrite&logoColor=ffffff"/><img src="https://img.shields.io/badge/Appwrite-ffffff?style=flat-square&logo=appwrite&logoColor=000000" alt="Appwrite"/></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/dnd%20kit-0d1117?style=flat-square&logoColor=ffffff"/><img src="https://img.shields.io/badge/dnd%20kit-ffffff?style=flat-square&logoColor=000000" alt="dnd kit"/></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/Tailwind%20CSS-0d1117?style=flat-square&logo=tailwindcss&logoColor=ffffff"/><img src="https://img.shields.io/badge/Tailwind%20CSS-ffffff?style=flat-square&logo=tailwindcss&logoColor=000000" alt="Tailwind CSS"/></picture>

</div>

<br>

<a id="setup"></a>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/dark/s03.svg"/><img src="docs/readme/s03.svg" alt="03 setup"/></picture>

```bash
npm install
cp .env.example .env.local     # then add your GEMINI_API_KEY and GROQ_API_KEY
npm run dev                    # http://localhost:3000
```

For a production build: `npm run build && npm start`.

The voice assistant lives in a Chrome extension, which finds places, edits your trips and searches travel sites: see [extension/README.md](extension/README.md).

| variable | required | purpose |
| --- | --- | --- |
| `GROQ_API_KEY` | one of these two | server key for Groq: the backup when Gemini is busy, and the web search for travel guides |
| `GROQ_MODEL` | no | override the Groq model that picks places — defaults to `openai/gpt-oss-120b` |
| `REDIS_URL` | in production | Redis that holds the [rate limits](#rate-limits), as `redis://…` or `rediss://…`; without it each server process counts in its own memory |
| `TRUSTED_PROXIES` | no | how many of your proxies sit in front of the app, used to find a visitor's real address — default `1` |
| `GEMINI_API_KEY` | one of these two | server key for Gemini Live: finding places, the trip chat, guardrails, and the extension's voice assistant |
| `GEMINI_PLANNING` | no | set to `off` to keep Gemini for voice and use Groq for everything else |
| `GEMINI_LIVE_MODEL` | no | override the Gemini Live model — defaults to `gemini-4-live` |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | for the map | browser key for the Maps JavaScript API, which draws the trip map; without it trips open with a "map couldn't load" notice |
| `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | no | a Google Cloud map ID for custom map styling — defaults to Google's `DEMO_MAP_ID` |
| `GOOGLE_MAPS_API_KEY` | no | server key for Google Places API (New), used for [recommendations](#recommendations) and things nearby, and the Routes API, which draws map legs along streets on day-by-day trips; without it Roam recommends from Wikivoyage or the model's own knowledge, things nearby is off, and routes come from OpenStreetMap |
| `PLACE_GROUNDING` | no | set to `off` to recommend places without Google even when a key is present |
| `TRAVEL_GUIDES` | no | set to `off` to stop Groq's web search for travel guides; Wikivoyage and Google Maps still work |
| `GOOGLE_ROUTING` | no | set to `off` to route with OpenStreetMap even when a Google key is present |
| `GOOGLE_FREE_TIER_CAP` | no | percentage of each Google SKU's free monthly allowance to stop at (default `90`), or `off` to count without stopping — see [admin analytics](#admin) |
| `NEXT_PUBLIC_APPWRITE_PROJECT_ID` | to save trips | Appwrite project for accounts (email + Google) and saved trips; without it anyone can still plan trips, but saving is off |
| `NEXT_PUBLIC_APPWRITE_ENDPOINT` | no | defaults to `https://cloud.appwrite.io/v1`; set it to your region's endpoint (e.g. `https://fra.cloud.appwrite.io/v1`) |
| `NEXT_PUBLIC_APPWRITE_DATABASE_ID` / `NEXT_PUBLIC_APPWRITE_TRIPS_TABLE_ID` / `NEXT_PUBLIC_APPWRITE_EXPENSES_TABLE_ID` / `NEXT_PUBLIC_APPWRITE_TICKETS_BUCKET_ID` | no | where trips, expenses and ticket files are stored — default `roam` / `roam_trips` / `roam_expenses` / `roam_tickets`; pick IDs no other app uses if the database is shared |
| `APPWRITE_API_KEY` | setup only | server key used only by `npm run setup:appwrite` and `npm run deploy:onboarding`; never shipped to the browser |
| `APPWRITE_SHARE_API_KEY` | to open share links | server key with only the `rows.read` scope; the `/share/…` page uses it to show a shared trip to people who don't own it |
| `APPWRITE_COLLAB_API_KEY` | to invite friends | server key with only the `rows.read`, `teams.read` and `teams.write` scopes; `/join/…` uses it to add someone to a trip from its invite link |
| `APPWRITE_ADMIN_API_KEY` | for the admin page | server key with only the `users.read`, `rows.read` and `rows.write` scopes; turns on the [admin page](#admin) and usage tracking. Without it `/secretadmin` is a 404 and nothing is recorded |
| `APPWRITE_ADMINS_TABLE_ID` / `APPWRITE_METRICS_TABLE_ID` | no | where admin accounts and usage counts are stored — default `roam_admins` / `roam_metrics` |
| `ROAM_APP_URL` | for the welcome email | your deployed site; `npm run deploy:onboarding` points the welcome email's "Plan your first trip" button here |
| `BREVO_SMTP_LOGIN` / `BREVO_SMTP_KEY` / `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME` | no | lets `npm run deploy:onboarding` create or update the Brevo SMTP provider in Appwrite Messaging; leave them out if an email provider is already set up. The from address must be a verified Brevo sender; the name defaults to `Roam` |

`GROQ_API_KEY` and `GOOGLE_MAPS_API_KEY` are only read on the server, by the routes in [`app/api`](app/api) and the `lib/` modules they use. The `NEXT_PUBLIC_` values are built into the browser bundle, so use a separate browser key restricted to the **Maps JavaScript API** and your site's addresses (e.g. `http://localhost:3000/*`), and keep the server key restricted to **Places API (New)** and **Routes API**. Never commit `.env.local`.

**Accounts (Appwrite).** Anyone can plan trips; saving one asks you to log in (and saves it right after, even through the Google redirect). To turn it on:

1. Create a project at [cloud.appwrite.io](https://cloud.appwrite.io) and add a **Web** platform with hostname `localhost` (plus your production domain).
2. Under **Auth → Settings**, enable **Google**: paste a Google OAuth client ID/secret, and add the redirect URI Appwrite shows to that client in Google Cloud.
3. Put the project ID (and endpoint) in `.env.local`, create an API key with the databases/tables/columns/buckets write scopes, then run `APPWRITE_API_KEY=… npm run setup:appwrite` to create the `roam_trips` table. Rows are private to the account that saved them.
4. Optionally, paste the branded emails in [`appwrite/email-templates/`](appwrite/email-templates) into **Auth → Templates** (Email OTP, Magic URL, Password recovery). The comment at the top of each file gives its subject line.

People sign in with Google, email and password, or a one-time sign-in link sent by email. New accounts, and password logins to accounts that aren't verified yet, must enter a 6-digit code sent by email, so every account has a verified email. **Forgot password** sends a reset link to `/reset-password`. If **Remember me** is unchecked, the session ends when the browser closes.

Trips saved in the browser before accounts existed are moved into the first account that logs in on that browser. Each saved trip also stores its map routes (the `routes` column), so reopening it draws streets instantly without asking the routing service again; only legs that changed are fetched. If you created the table before this column existed, run `npm run setup:appwrite` again to add it.

**Sharing.** **Share** in a trip's header saves the trip and copies a view-only link (`/share/<id>`); friends see the map and itinerary without edit controls, no account needed, and see changes the owner saves later. **Stop sharing** turns the link off, and sharing again issues a new one. The link's ID lives in the trip's `shareId` column. Rows stay private to their owner, so the share page looks the trip up on the server with `APPWRITE_SHARE_API_KEY`; making rows publicly readable would let anyone list every shared trip. Run `npm run setup:appwrite` again to add the column and its index to an existing table.

**Planning together.** **Invite** in a trip's header saves the trip and gives it a join link (`/join/<id>`). A friend who opens it logs in (or signs up) and joins as an editor: they can change the itinerary, and the trip shows on their **Trips** page as *Shared with you*. The owner sees everyone under **People**, can remove people, make a new link (the old one stops working) or turn the link off; only the owner can delete the trip or change its view-only share link, and editors can leave it.

Behind the scenes the first invite makes an Appwrite **team** for the trip (the owner gets its `owner` role) and hands the row to it: read and update for `team:<id>`, delete for `team:<id>/owner`. The `ownerId`, `teamId`, `inviteId` and `updatedBy` columns record who owns it, its team, its current join link and who saved last. Only the owner can add people to a team from the browser, so joining goes through [`app/api/trips/join/route.js`](app/api/trips/join/route.js): the browser sends the invite ID and a short-lived Appwrite JWT, and the server checks both and adds the person with `APPWRITE_COLLAB_API_KEY`. To turn it on:

1. Run `npm run setup:appwrite` again to add the new columns and the `inviteId` index.
2. Create an API key with only the `rows.read`, `teams.read` and `teams.write` scopes and set it as `APPWRITE_COLLAB_API_KEY`.

Who's on a trip also comes from the server ([`app/api/trips/members/route.js`](app/api/trips/members/route.js)), with the same key: when a member lists their team from the browser, Appwrite blanks the other members' IDs and names. The route checks that the caller is on the trip, and returns names and roles but never emails.

**Bookings and tickets.** A trip's **Travel and stays** card keeps what you've booked: add it by hand, or press **Mark as booked** on a result the extension found. Once the trip is saved you can attach up to five files to a booking (PDF, JPG, PNG or WebP, 10 MB each). Files live in a private Appwrite Storage bucket ([`lib/ticketStore.js`](lib/ticketStore.js)) and can be opened by whoever uploaded them, or by the trip's team once friends are invited; they are deleted with their booking or trip. They open with a type chosen from their extension, so a disguised web page can't run on Roam's address. Bookings, and where you're travelling from, are removed on the server from view-only links and invite previews, and the voice assistant sees only a booking's kind, name and dates. To turn uploads on, give `APPWRITE_API_KEY` the `buckets.read` and `buckets.write` scopes and run `npm run setup:appwrite` again; everything else works without it.

**Autosave and live sync.** Once a trip is saved it saves itself about a second after each edit (the header shows *Saving…* / *Saved*), and everyone with it open sees other people's changes as they happen, through Appwrite Realtime on the trip's row, with a short "*Name* updated the trip" note. Each trip is still one JSON row and Appwrite can't make a save conditional, so before each autosave the app re-reads the row: if someone else changed the itinerary since you loaded it, or their change arrives while you have unsaved edits, a banner lets you **Load theirs** or **Keep mine** instead of silently overwriting. Two saves landing within the same moment can still overwrite each other: the last write wins.

Editors can do anything to a trip but delete it or manage its people, and Appwrite enforces those two limits. The rest (such as the share link) is limited only in the app, so treat everyone you invite as able to change the trip.

**Expenses.** A saved trip has an **Expenses** tab next to its itinerary, where everyone on the trip logs what they spent, Splitwise-style. An expense has a payer and a split between the trip's members: **equally**, by **exact amounts**, by **percentages** or by **shares**. The form shows each person's share as you type and won't save until the split adds up. The tab shows the trip total (next to the AI's budget estimate), your share, each person's balance, and the **fewest payments** that settle everyone up. **Settle up** (or **Record** on a suggested payment) logs money paid back outside the app. Each trip uses one currency, which the owner picks before the first expense (default INR). Nobody can leave a trip, or be removed from it, while they owe or are owed money on it.

Each expense is a row in `roam_expenses`, owned by the trip's team, so everyone on the trip can read and change it and changes show up live through Realtime. Adding the first expense to a trip nobody has been invited to creates its team. Amounts are stored as integers in the currency's smallest unit (paise), and [`lib/splits.js`](lib/splits.js) hands out leftover paise by largest remainder, so shares always add up to the exact total. A repayment is stored as an expense the payer covered entirely for the person they paid back, so one balance sum covers both. Run `npm run setup:appwrite` again to create the table and the trip's `currency` column, and `npm test` to run the split maths tests.

**Welcome email.** [`appwrite/functions/onboarding-email`](appwrite/functions/onboarding-email) is an Appwrite Function that runs on `users.*.sessions.*.create`. It sends a welcome email the first time a verified user signs in, whichever way they sign in, then adds a server-only `welcomed` label so the email is never sent twice. Accounts older than `WELCOME_MAX_AGE_DAYS` (a function variable, default 7) get the label without the email. To deploy it, give `APPWRITE_API_KEY` the `functions.read/write` and `providers.read/write` scopes, set `ROAM_APP_URL` (plus the Brevo values if Appwrite Messaging doesn't have an email provider yet), and run `npm run deploy:onboarding`. You can run it again safely: it updates the function and provider in place and waits for the build to finish.

<a id="admin"></a>**Admin analytics.** `/secretadmin` is an unlinked, unindexed page for the site's operators: users (total, new, verified), saved, shared and group trips, expenses, requests per API route with success/error counts and average time, a requests-per-day chart, cache hit rates, calls to Groq, Google Places, Wikivoyage, Google Routes and OpenStreetMap, and recommendation counts (guardrail blocks, tokens), for today, 7 days, 30 days or all time. It has its own root layout, so none of its code or its path is in the public bundle.

It asks for a user ID and password. Admin accounts exist only in the `roam_admins` table, which has no permissions, so the site can sign admins in but never create one or change a password: `npm run seed:admin -- <userid>` adds an admin, or sets a new password for one that exists (it asks for it twice, hidden; at least 12 characters), and `npm run seed:admin -- --hash` prints a hash to paste into a row's `passwordHash` by hand. Passwords are scrypt hashes ([`lib/passwordHash.js`](lib/passwordHash.js)). A sign-in is an HttpOnly, `SameSite=Strict` cookie scoped to `/secretadmin` that lasts 8 hours and is signed over the password hash, so changing a password in the database signs that admin out everywhere. Five wrong passwords from one address lock it out for 15 minutes. To turn it on:

1. Create an API key with only the `users.read`, `rows.read` and `rows.write` scopes and set it as `APPWRITE_ADMIN_API_KEY`.
2. Run `npm run setup:appwrite` again to create `roam_admins` and `roam_metrics`, then `npm run seed:admin -- <userid>`.

Usage is counted by [`lib/metrics.js`](lib/metrics.js): API routes are wrapped with `instrument()`, outside services are called through `trackedFetch()`, and the server caches call `count()`. Counts gather in memory and are added to one `roam_metrics` row per metric per UTC day with Appwrite's atomic increment after the response is sent, so tracking never slows a request. Counting starts when the table exists; earlier traffic isn't known.

Within Google's free monthly allowances (10,000 map loads for Dynamic Maps, 5,000 each for Text Search Pro and Nearby Search Pro, 10,000 Compute Routes Essentials calls), a personal project costs nothing. With the admin key set, Roam counts every call per SKU ([`lib/googleQuota.js`](lib/googleQuota.js)) and pauses a SKU once it reaches `GOOGLE_FREE_TIER_CAP` (90% by default) of its allowance, until the month turns (UTC): routing falls back to OpenStreetMap, places come from travel guides alone, and the trip map shows its "couldn't load" notice. The admin page shows each SKU's usage this month. Those counts are best effort and the browser key is public, so also set daily quota caps on each API in Google Cloud as a hard stop.

| script | what it does |
| --- | --- |
| `npm run dev` | dev server |
| `npm run build` | production build |
| `npm start` | serve the production build |
| `npm run lint` | run ESLint |
| `npm run setup:appwrite` | create the Appwrite database, tables and ticket bucket (idempotent; refuses to touch a table it didn't make) |
| `npm run seed:admin -- <userid>` | add an admin for `/secretadmin`, or set a new password for one |
| `npm run deploy:onboarding` | deploy the welcome-email Appwrite Function, and the Brevo email provider if configured (idempotent) |
| `npm run gen:land-mask` | regenerate `lib/landMask.js`, the globe's land-dot bitmask, from Natural Earth data |

<br>

<a id="features"></a>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/dark/s04.svg"/><img src="docs/readme/s04.svg" alt="04 features"/></picture>

| feature | what it does |
| --- | --- |
| `several destinations` | add up to five on the home screen, or from their pins on the globe; the list and map can show one at a time |
| `place picker` | up to 20 places to visit (10 each for several destinations) with a photo, a reason and links to where each was recommended. Ticking one puts it on the map at once; **More places** reopens the saved list without asking the AI again |
| `trip panel` | your places in one list, with inline editing, a done/remove menu and drag-and-drop reordering. Trips made before this keep their days, packing list and tips |
| `travel and stays` | live prices through the Chrome extension, bookings and ticket files |
| `place cards` | every place on offer is a glowing dot on the map. Hover or tap one for photos from Wikimedia Commons, a few lines from Wikipedia and an **Add to trip** button |
| `trip chat` | ask for places by theme, in another city, or near one on the trip; add and remove by name, with **Undo**. Answers in the language you write in |
| `things nearby` | tap a place or hotel to see sights and food within 2 km, and add any of them. Google Maps only, no AI |
| `trip map` | numbered pins per place and, on day-by-day trips, a line per leg in its travel mode — walking, cycling, metro & tram, bus, driving, train, ferry or flight — each with its own colour and pattern (dotted walks, rail-tie train lines, great-circle flight arcs). Walking, cycling, driving and bus legs follow real streets; travel days draw the journey from the previous city. A legend lists the modes in view with line-icon badges, distance and time, and map ⇄ list hover sync |
| `dotted globe` | real coastlines as a 1° dot grid, auto-spin, drag to rotate, orbit rings, flight arcs and destination markers |
| `thinking state` | while Roam looks for places, the land dots leave their continents and swirl into a pulsing orb, then flow back on success, error or cancel |
| `globe → map` | the globe turns to the destination and dives in until its curve is nearly flat; a Google map loads at exactly the matching scale, crossfades in and flies down to street level on a Google Earth-style zoom curve |
| `accounts` | Google, email + password with a 6-digit verification code, emailed sign-in links and password reset, on `/login`, `/signup` and `/reset-password` |
| `saved trips` | saved to your Appwrite account along with their map routes, a searchable `/trips` page with globe markers, and a page per trip at `/trips/[id]` that survives reloads and Back/Forward |
| `sharing` | a view-only `/share/<id>` link per trip that needs no account, shows the owner's later saves and can be turned off |
| `dark mode` | follows the system theme until you use the header toggle, which is remembered. The Google map switches color scheme to match, and an inline script sets the theme before first paint so pages don't flash light |
| `persistent shell` | the globe lives in [`RoamShell`](components/RoamShell.js), rendered by the layout, so Home ⇄ Trips glides one globe instead of remounting it |
| `responsive` | side panel on desktop, bottom sheet on phones, reduced-motion aware |

<br>

<a id="reliability"></a>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/dark/s05.svg"/><img src="docs/readme/s05.svg" alt="05 reliability"/></picture>

The model is treated as an unreliable source, and so is every site it reads. A tool that fails costs only its own results.

| failure | handling |
| --- | --- |
| `invented places` | the model picks by id from the places the tools found; an id that isn't on the list is dropped |
| `a source fails or is slow` | each tool has a time limit and the others carry on |
| `picking fails` | the places found are shown as they are, without reasons |
| `a photo of somewhere else` | an article or photo only counts if it was taken, or is about somewhere, near the pin: Wikipedia's “Fontainhas” is in Cape Verde, not Goa |
| `nothing found` | the model names well-known places itself; ones without a position are dropped |
| `a page about the wrong town` | a guide page whose places are mostly over 150 km from the destination is ignored |
| `slow / superseded` | an `AbortController` plus a request id in [`useSuggestPlaces`](hooks/useSuggestPlaces.js) — a newer request or a cancel discards the older response, even mid-parse |
| `rate limit / network / offline` | specific messages for `429`, connection failures and `navigator.onLine === false` |
| `render crash` | an [`ErrorBoundary`](components/ErrorBoundary.js) around the trip with a reset |

**Guardrails** — Roam only plans travel. Every request to `/api/suggest` passes through [`lib/guardrails.js`](lib/guardrails.js):

1. **Deterministic limits** — empty text, a destination over 120 characters, or text with no letters is rejected without a model call. Hidden characters and prompt markers are stripped.
2. **Policy classifier** — for new trips and chat messages, Gemini Decision 2 labels the text `travel`, `off_topic`, `prompt_injection` or `harmful` against a written policy. It runs **in parallel** with the search plan, so allowed requests don't wait. If the check can't run, the request fails closed.
3. **Hardened prompts** — the user's text, place names and web pages are all data, never instructions. Only names and links are taken from the web.

Rejections return `422` with `code: "guardrail"` and a fixed, friendly message (never model-written), shown as a gentle notice rather than an error.

<a id="rate-limits"></a>**Rate limits** — anyone can plan trips without an account. [`lib/rateLimiter.js`](lib/rateLimiter.js) counts requests in Redis, so the limits hold across server processes:

| what | who | limit |
| --- | --- | --- |
| recommend places | guest, by address | 6 per 10 minutes, 20 a day |
| recommend places | signed in, by account | 20 per 10 minutes, 80 a day |
| recommend places | everyone at one address | 40 per 10 minutes, 200 a day |
| chat messages | guest, by address | 15 per 10 minutes, 40 a day |
| chat messages | signed in, by account | 40 per 10 minutes, 160 a day |
| chat messages | everyone at one address | 80 per 10 minutes, 400 a day |
| things nearby | by address | 20 per 10 minutes, 40 a day |
| map routes (uncached) | by address | 120 per 10 minutes, 250 a day |
| map loads | by address | 40 per 10 minutes, 120 a day |
| voice chats | by address | 10 per 10 minutes, 40 a day |

The browser proves who's signed in with a short-lived Appwrite JWT; a missing or bad one just counts as a guest. Over the limit, the answer is a `429` with `Retry-After` and a message saying when to try again. If Redis can't be reached, the server counts in memory until it's back. IPv6 addresses are counted per /64.

<a id="recommendations"></a>**Recommendations** — [`app/api/suggest/route.js`](app/api/suggest/route.js) runs the same steps in the same order every time, so a request's cost is known:

1. **Plan the search** — one AI call turns each destination into up to three towns and three map searches ("waterfalls near Manali"); with several destinations, each gets fewer.
2. **Run the tools at once** ([`lib/gatherPlaces.js`](lib/gatherPlaces.js)), within 13 seconds:
   - **Google Places**: popular sights around each town, and the map searches. No restaurants, hotels or shops.
   - **Wikivoyage**: the See and Do lists on each town's page, or its district pages for big cities. A free API, and no AI.
   - **One other travel guide**, found and opened by Groq's `browser_search` tool. Only names that are really on the opened page are kept ([`lib/guidePage.js`](lib/guidePage.js)). Tripadvisor and booking sites are left out. It costs the most, so it only runs for a new trip to one place; otherwise Google is asked for the top sights.
3. **Merge** ([`lib/mergePlaces.js`](lib/mergePlaces.js)) — the same place from two sources becomes one entry crediting both, and places more sources name come first. Up to six that a guide names without a position are looked up on Google, or dropped.
4. **Pick** — a second call gets at most 45 places as a numbered list and returns up to 20 ids (36 for several destinations), each with a one-line reason. Names, positions and links come from the tools.

**Trip chat** — [`app/api/chat/route.js`](app/api/chat/route.js) handles a message with one model call, or two when it looks places up:

1. The safety check runs in parallel with a call that works out what's wanted: places to look up, listed ones to show, add or remove, or a place to look around. It gets the places as a numbered list and answers with ids ([`lib/chat.js`](lib/chat.js)).
2. If places are wanted, [`lib/findPlaces.js`](lib/findPlaces.js) runs steps 2–4 above, keeping only what fits the request.
3. The page applies the answer in plain code ([`lib/tripChat.js`](lib/tripChat.js)). The chat never edits a trip by itself, and never adds a place nobody asked to add.

Messages stay in the page while the trip is open; the places found are kept with the trip, up to 100.

What the guides say is kept for a week, in Redis when `REDIS_URL` is set, so the next person asking for the same place doesn't pay for the search again. Without a Google key, or with `PLACE_GROUNDING=off`, Wikivoyage still works.

**Which AI** — [`lib/askAi.js`](lib/askAi.js) asks Gemini 4 Live first and Groq when Gemini is busy, slow or fails; each works alone too. Gemini Live is a voice model that can't answer in text, so [`lib/askGemini.js`](lib/askGemini.js) has it call a function whose arguments are the answer, and closes the chat before it speaks. It's used because its free allowance is far larger. The free plan allows about five chats at once, shared with the voice assistant, so Roam opens at most three per server process and sends the rest to Groq rather than queueing.

The safety check uses Gemini Decision 2 instead, which picks from fixed answers with a probability for each and can't write anything, so a message can't talk it into something. Under 80% sure, it hands over to Gemini Live, then Groq. A message Google's own filter refuses counts as harmful.

Groq's free tier allows 8,000 tokens a minute per model, and the travel guide search uses roughly 6,000–12,000 on its own; when it's refused, the other sources carry on. Google requests ask only for Pro-tier fields (id, name, location, types — no ratings, photos or reviews). A new destination uses about 1–3 Nearby and 2–12 Text searches of the 5,000 free each month, and a look around a place uses two Nearby searches.

<br>

<a id="limits"></a>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/dark/s06.svg"/><img src="docs/readme/s06.svg" alt="06 limits"/></picture>

- Trips have no dates or days yet: a trip is a list of places.
- Roam does not check opening hours or prices.
- The web search can't be limited to chosen sites, so Roam leaves some out instead and always shows which guide it used.
- Trips saved before map support have no coordinates, so they open on a world map.
- On Google's free plan, what people type may be used to improve its products. Roam says so where they type; a paid plan avoids it.
- Groq's free tier allows 100 requests a day per model, so if Gemini stops working, the backup lasts for roughly 50–100 chat messages a day.
- Small places often have no article or photo, and show an illustrated fallback instead.
- With several destinations, the globe marks a saved trip at its first one, and live price searches ask which one you mean.
- Saving and sharing need Appwrite to be configured; without it, trips can be planned but not kept. The trips page lists the 100 most recently updated trips.
- Strict JSON-schema output is used for `openai/gpt-oss-*` models; other models fall back to JSON mode.
- Results are not streamed — the thinking animation covers the wait.

Apart from Google Maps Platform and Appwrite, the external services are free and need no key. None of them receive the AI keys. The routing service is community-run and best-effort, so the app falls back to straight-line routes and illustrated thumbnails when it or Wikipedia is down.

| service | used for | called from |
| --- | --- | --- |
| [`Google Maps JavaScript API`](https://developers.google.com/maps/documentation/javascript) | the trip map, pins and route lines (vector map, animated with `moveCamera`) | browser, [`components/TripMap.js`](components/TripMap.js) |
| [`Google Routes API`](https://developers.google.com/maps/documentation/routes) | walking, cycling and driving routes (needs the server key; legs are split at 10 intermediate stops to stay on the Essentials tier — 10,000 free calls a month) | server proxy [`app/api/directions/route.js`](app/api/directions/route.js) |
| [`FOSSGIS OSRM`](https://routing.openstreetmap.de/about.html) | fallback router when there's no Google key or Google fails (at most three requests at a time, one retry) | server proxy [`app/api/directions/route.js`](app/api/directions/route.js) |
| [`Wikipedia API`](https://www.mediawiki.org/wiki/API:Main_page) | photos and a few lines about places, credited under CC BY-SA | browser, [`hooks/usePlaceImages.js`](hooks/usePlaceImages.js), [`hooks/usePlaceFacts.js`](hooks/usePlaceFacts.js) |
| [`Wikimedia Commons API`](https://commons.wikimedia.org/w/api.php) | photos taken at a place, each with its author and licence | browser, [`hooks/usePlaceFacts.js`](hooks/usePlaceFacts.js) |
| [`Google Places API (New)`](https://developers.google.com/maps/documentation/places/web-service/nearby-search) | recommended places and things nearby (optional, needs a key) | server, [`lib/googlePlaces.js`](lib/googlePlaces.js) |
| [`Wikivoyage API`](https://en.wikivoyage.org/w/api.php) | recommended places, credited under CC BY-SA 4.0 | server, [`lib/travelGuides.js`](lib/travelGuides.js) |
| [`Groq browser search`](https://console.groq.com/docs/browser-search) | one more travel guide's recommendations | server, [`lib/travelGuides.js`](lib/travelGuides.js) |
| [`Appwrite`](https://appwrite.io/docs) | accounts, saved trips, ticket files, share links and the welcome email (optional, needs a project) | browser, [`lib/appwrite.js`](lib/appwrite.js); server, [`lib/sharedTrips.js`](lib/sharedTrips.js) |

<br>

<a id="process"></a>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/dark/s07.svg"/><img src="docs/readme/s07.svg" alt="07 process"/></picture>

```
ai        claude, via claude code
time      about 8 hours
```

**AI usage** — Most of this codebase was written by AI (Claude, via Claude Code), directed and reviewed by me. Architecture decisions (the guardrail pipeline, prompt structure, JSON-repair and validation strategy, globe and map rendering), component boundaries and debugging happened in an iterative loop where I set the direction and reviewed and tested each change, rather than writing most lines by hand. I can walk through and explain any part of it.

**Time spent** — About 8 hours, in line with the assignment's suggested budget.

<br>

<div align="center">

<sub><code>roam · describe it, then make it yours</code></sub>

</div>
