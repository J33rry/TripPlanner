# Roam: file-by-file guide (interview prep)

> Personal study notes. **Don't commit this file.**

---

## 0. The big picture (learn this first)

```
Browser (React, client)                              Server (Next.js route handlers)
───────────────────────                              ───────────────────────────────
app/(roam)/layout.js
 └─ RoamShell  (ONE persistent shell for every page: globe, map, itinerary panel, header)
     ├─ useAuth ───────────── Appwrite (accounts) ─────────────────────────────┐
     ├─ useTripState (reducer: the open trip)                                  │
     ├─ useSuggestPlaces ── POST /api/suggest ──► app/api/suggest/route.js     │
     │                                              ├─ guardrails.js (precheck + classifier)
     │                                              ├─ recommend.js (search plan, picks: prompts, schemas, checks)
     │                                              ├─ gatherPlaces.js → googlePlaces.js, travelGuides.js
     │                                              └─ mergePlaces.js + towns.js (one clean list)
     ├─ useTripChat ────── POST /api/chat ─────► app/api/chat/route.js (chat.js, then findPlaces.js)
     ├─ NearbyCard ─────── POST /api/nearby ──────► app/api/nearby/route.js (Google only, no AI)
     ├─ useBookings ────── ticketStore.js ── Appwrite Storage (ticket files) ◄──┤
     ├─ useDayRoutes ──── POST /api/directions ──► app/api/directions/route.js (Google Routes → OSRM fallback)
     ├─ usePlaceImages, usePlaceFacts ── Wikipedia + Commons APIs (called straight from the browser)
     ├─ tripStore.js ──── Appwrite TablesDB (save/list/share/delete trips) ◄───┘
     ├─ DestinationGlobe (canvas globe)   TripMap (Google Maps)   ItineraryView (dnd-kit)
     └─ {children} = the page's overlay (HomeScreen / TripsScreen / AuthScreen / ...)

app/(roam)/share/[shareId]/page.js (SERVER component) ─► lib/sharedTrips.js (server API key, read-only)
Appwrite Function: onboarding-email (runs on Appwrite, not in Next.js)
```

**Key architectural ideas to say out loud:**
1. **The LLM is an unreliable source.** It never writes the trip. It plans a search, then picks **ids** from places that Google Maps and travel guides returned, so it can't invent one.
2. **One persistent shell.** `RoamShell` is rendered by the root layout, so the globe never remounts when you navigate. Route pages are tiny and just choose which overlay to show.
3. **Secrets stay on the server.** `GEMINI_API_KEY`, `GROQ_API_KEY`, `GOOGLE_MAPS_API_KEY` and `APPWRITE_SHARE_API_KEY` are only read in route handlers or `server-only` modules. Only `NEXT_PUBLIC_*` values reach the browser.
4. **Everything degrades gracefully.** No Google key means Wikivoyage alone and OSRM routing. One source failing costs only its own places. No Appwrite means you can plan but not save. Wikipedia down means illustrated fallbacks.

### Request lifecycle: "user types Goa and presses Find places"
1. `HomeScreen` form submits → `findPlaces({destinations, from, interests})` (from `RoamShell` via context). `from` is remembered in localStorage and never sent to the AI.
2. `useSuggestPlaces.suggest()` aborts any older request, bumps the request ID, and POSTs to `/api/suggest`.
3. `route.js`: `precheck()` → rate limit → the guardrail classifier **in parallel** with the search plan.
4. Guardrail says not travel → `422 {code:"guardrail"}`.
5. `gatherPlaces()` runs every tool at once: Google Nearby + Text Search, Wikivoyage, one web guide. Then it merges duplicates and looks up places that have no position.
6. The main model picks up to 20 ids with a reason each → `readPicks()` drops ids that aren't in the pool.
7. Client: `newPlacesTrip()` → `openTrip()` → view goes to `"arriving"`. The globe dives in while `TripMap` loads underneath. When **both** are ready (or after a 3.5 s timeout), view becomes `"trip"` with `PlacePicker` open.
8. Ticking a place calls `addPlace()`, which only edits the trip in the browser. No AI is involved after step 6.

---

## 1. Config / root files

| File | What it is |
|---|---|
| `package.json` | Scripts: `dev`, `build`, `start`, `lint`, `setup:appwrite`, `deploy:onboarding`, `gen:land-mask`. Dependencies: Next 16, React 19, @google/genai, groq-sdk, zod 4, @dnd-kit, @googlemaps/js-api-loader, appwrite (browser SDK) and node-appwrite (server SDK). Dev dependencies d3-geo, topojson-client and world-atlas are only used by the land-mask generator script. |
| `next.config.mjs` | Empty config, so all defaults apply. |
| `jsconfig.json` | Path alias `@/*` → project root, so imports look like `@/lib/places`. |
| `eslint.config.mjs`, `postcss.config.mjs` | Lint config, and Tailwind v4 via PostCSS. |
| `.env.example` | Template for every environment variable (see README table). |
| `app/globals.css` | All styling (≈660 lines): CSS custom properties for light and dark (`[data-theme]`), layout for desktop side panel versus mobile bottom sheet, animations, and the `prefers-reduced-motion` rules. |
| `AGENTS.md` / `CLAUDE.md` | Instructions for AI coding agents. Next 16 differs from older versions, so read its docs before coding. |

---

## 2. Server: API routes

### `app/api/suggest/route.js`: the core AI endpoint
**`POST(request)`.** Body: `{ destinations, interests? }` (1–5). Returns `{ success, data: { destinations, suggestions, missed } }`.

1. `planSearch()`: one AI call gives each destination up to 3 towns and 3 map searches (fewer when there are several). It has a 12 s limit; if it fails, the destinations are searched as typed.
2. `classifyRequest()` runs alongside. If it fails → 503. This **fails closed**.
3. `findPlaces()` (`lib/findPlaces.js`, shared with the chat): `gatherPlaces()` for each destination at once, `fitPools()` gives each a fair share of one 45-place list, and **one** pick call covers them all, so five destinations don't cost five times the tokens.
4. If picking fails, the best places are returned without reasons. If a destination's tools found nothing, the model names well-known places there itself.

`askJson()` (`lib/askAi.js`) asks Gemini 4 Live, then Groq's models in turn, since each has its own allowance. Gemini Live only speaks, so `lib/askGemini.js` makes it call a function with the answer as its arguments. *Why a voice model for JSON?* Its free allowance is far larger, and it answers in 1–3 seconds.

**Why a fixed order of tools instead of an agent loop?** The cost and time of a request are known in advance, which matters on free allowances, and there is less for a prompt injection to steer.

**Why ids?** The model can't misspell, move or invent a place it only refers to by number.

### `app/api/chat/route.js`: the trip chat
**`POST(request)`.** Body: `{ message, history, destinations, places }`. One AI call fills in a flat form: destinations to look up, ids to show, add or remove, a place to look around, and a reply. If it wants places, `findPlaces()` runs.
- **Is it an agent?** It picks its own tools from what you say, but gets one round of them, not an open loop. That keeps each message at one or two calls.
- **It can't edit the trip.** It returns ids, `readAnswer()` drops any that aren't real, and `applyAnswer()` in the page (`lib/tripChat.js`, pure and unit-tested) does the change and works out how to undo it.
- **Lesson worth telling:** the form was nested at first, and the small model often left parts out, which failed Groq's schema check. Flattening it fixed that.

### `app/api/nearby/route.js`
**`POST(request)`.** Body: `{ latitude, longitude }`, or `{ name, town, near }` for a hotel. Two Google Nearby searches within 2 km, sights and food. A hotel found by name must share its name with the answer (`isSameStay`), because a map search always returns *something*.

### `app/api/directions/route.js`: street routing proxy
**`POST(request)`.** Body: `{ coordinates: [[lng,lat],...], profile: "foot"|"bike"|"car" }`.
- Validates 2–25 points, all finite and in range. Returns 400 otherwise.
- **Cache:** an in-memory `Map` keyed by `profile:path`, capped at 200 entries. When full, the oldest entry is evicted (FIFO, using insertion order).
- Tries `googleRoute` first, then falls back (`??=`) to `osmRoute`.

Functions:
- `googleKey()`: the server key, unless `GOOGLE_ROUTING=off`.
- `googleChunk(points, travelMode, key)`: one Google Routes `computeRoutes` call. A field mask limits the response to distance, duration and GeoJSON polyline. On 401/403 it sets `googleBlockedUntil = now + 10 min`, a **circuit breaker** so a bad key isn't retried on every request.
- `googleRoute(coordinates, profile)`: splits into **chunks of 12 points** (at most 10 intermediates keeps it on the cheaper "Essentials" tier), fetches them in parallel, then stitches them together. Each chunk starts where the previous one ended, so the duplicate point is dropped.
- `osmRequest(url)`: one retry after 800 ms on a dropped connection or a 429. Timeouts are not retried.
- `osmRoute(path, profile)`: the community FOSSGIS OSRM server.
- `isValidPoint`: input validation.

**Used by:** `hooks/useDayRoutes.js`.

---

## 3. Server: AI pipeline libraries (`lib/`)

### `lib/guardrails.js`
- Constants: `GUARDRAIL_MODEL = "openai/gpt-oss-safeguard-20b"`, `MAX_REQUEST_CHARS = 1000`.
- `MESSAGES`: fixed friendly rejection text per category. **Never written by the model**, so a rejection can't be used to leak anything.
- `class GuardrailError extends Error`: carries `category` and `status` (default 422).
- `rejection(category)`: builds a `GuardrailError` with the right message.
- `precheck(text)`: deterministic checks with no model call. Rejects empty input (400), more than 1,000 chars (400), and input with no Unicode letters (`/\p{L}/u`) as off_topic. Returns the trimmed text.
- `POLICY`: the written policy, with definitions, criteria and examples for travel, off_topic, prompt_injection and harmful. Rule: if a message mixes travel with injection or harm, pick the bad category. If unsure between travel and off-topic, pick travel.
- `VERDICT_SCHEMA`: strict JSON schema `{category (enum), rationale}`.
- `classifyRequest(ask, {text}, {signal})`: `temperature 0`. `ask` is `askChoice`, passed in so tests can stand in for it: **Gemini Decision 2**, a classifier that returns a probability per category in about 0.35 s and can't generate text, then Gemini Live and Groq if it fails or is under 80% sure. If nobody can check, it throws and the request stops. User text is wrapped in `<<< >>>` markers as data. Throws if the category isn't recognised. Returns `{allowed, category, rationale}`.
- **Used by:** `app/api/suggest/route.js`.

### `lib/recommend.js` (pure, unit-tested)
- Prompts and strict JSON schemas for the three model calls: `PLAN_*`, `PICK_*`, and `RECALL_*` (used only when no tool answered).
- `readPlan`, `readPicks`, `readRecalled`: tidy and check what comes back. `line()` strips newlines, `|` and `<>` from names: **prompt-injection hygiene**, since names from the web go into the next prompt.
- `isSight` / `isFood`: Google types that count, so step 1 never suggests a restaurant, hotel or car park.

### `lib/gatherPlaces.js` (server-only)
- `gatherPlaces(groq, plan, {signal})`: `Promise.all` over the tools with a 13 s limit. `attempt()` turns a failure into an empty list and a log note; only the user cancelling stops everything.

### `lib/mergePlaces.js` and `lib/towns.js` (pure, unit-tested)
- `samePlace(a, b, towns)`: same plain name, or one name's own words inside the other's, and within 3 km. Words for *what* a place is ("fort", "temple") are compared separately, so Naggar Castle and Naggar Waterfall stay apart.
- `mergePlaces(lists)`: joins sources; places more sources name come first.
- `isElsewhere(places, areas)`: drops a guide page about a town of the same name in another country.
- `townOf(place, areas)`: names the town only when the towns are far enough apart to be sure.

### `lib/travelGuides.js`, `lib/wikivoyage.js`, `lib/guidePage.js`, `lib/guideCache.js`
- Wikivoyage: its API returns wikitext, and `readListings` parses the `{{see | name=… | lat=…}}` templates. No AI. Big cities keep their lists on district pages, so those are read too.
- Web guide: Groq's `browser_search` tool opens one guide page. `readGuide` keeps only names that are **written on the opened page**, because the model could otherwise answer from memory.
- `remembered(key, find)`: a 7-day cache in Redis, or in memory without it.

### `lib/places.js` and `lib/bookings.js` (shared, unit-tested)
- A new trip has `kind: "places"` and **one group** in `stops`, so the map, autosave, sharing and voice edits work unchanged. Old trips have no `kind` and keep their days: `hasDays(trip)`.
- `addPlace`, `removePlace`, `findOnTrip`, `nearbyAnchors`.
- `bookings.js`: the Zod shape of a booking, `fileType` (a file only ever opens as a PDF or picture), and `withoutPrivate(trip)`, which strips bookings and home town for share links and invites.

### `lib/googlePlaces.js`
- In-memory FIFO cache (100 entries).
- `post(url, fieldMask, body, signal)`: fetch wrapper with `X-Goog-Api-Key` and `X-Goog-FieldMask`. **The field mask sets the billing tier.** Only Pro-tier fields are requested (id, name, location, types), with no ratings or photos, which keeps it free.
- `findPlace(query)`: Text Search, page size 1. Computes `radiusKm` as half the viewport diagonal (degrees × 111.32 km, longitude scaled by cos(latitude)).
- `nearbyPlaces(center, radiusKm, includedTypes)`: Nearby Search, `rankPreference: POPULARITY`, up to 20 results, radius at most 50 km.
- `hasPlacesKey()`.
- `searchPlaces(query, {center, radiusKm, limit})`: Text Search near a point.
- **Used by:** `gatherPlaces.js`, `app/api/nearby/route.js`.

### `lib/geo.js` (shared by server and client)
- `distanceKm(a, b)`: the **haversine** great-circle distance (Earth radius 6371 km).
- `getTripStops(trip)`: flattens days and activities into numbered map stops (only ones with coordinates): `{id, dayId, day, number, title, location, time, type, lngLat}`.
- `getTripCenter(trip)`: destination coordinates, otherwise the average of the stops.
- `pathLengthKm(points)`: sum of haversine distances along a polyline.
- **Used by:** `mergePlaces.js`, `towns.js`, `places.js`, `NearbyCard`, `RoamShell`, `useDayRoutes`.

### `lib/travelModes.js` (shared)
- `TRAVEL_MODES`: walk, bike, transit, bus, drive, train, ferry, flight.
- `MODE_STYLES`: label, colour, line pattern and **routing profile** per mode (walk→foot, bike→bike, bus and drive→car; transit, train, ferry and flight → `null`, drawn as straight lines or arcs).
- `modeFromWords(activity)`: for old trips with no mode, regex keywords ("Train to Jaipur" → train).
- `byDistance(km)`: up to 2 km walk, up to 700 km drive, otherwise flight.
- `plausible(mode, km)`: corrects silly picks (a 30 km walk becomes drive, a 200 m flight becomes walk or drive).
- **`legModes(stops, kms)`**: a transport activity ("Flight to Naha") describes a journey, but the model can place it at either end. Its mode is assigned to whichever **neighbouring leg is longer**. The other leg is just getting to the station. Otherwise a leg uses the target activity's `travelMode`, then `byDistance`, then `plausible`.
- **Used by:** `useDayRoutes.js`, `TripMap.js`.

### `lib/constants.js`
- `DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b"`.
- `ACTIVITY_CONFIG`: icon, label and colour per activity type (used by `ActivityCard`).

---

## 4. Client: data and persistence (`lib/`)

### `lib/appwrite.js`
- `APPWRITE`: endpoint, projectId, databaseId and tableId from `NEXT_PUBLIC_*`, with defaults.
- `appwriteConfigured`: true when a project ID is set.
- `appwrite()`: **lazy singleton** `{client, account, tables}`. It's built lazily so the SDK never touches `window` during server rendering.
- **Used by:** `useAuth`, `tripStore`, `sharedTrips` (config only).

### `lib/tripStore.js`: saved trips CRUD (browser SDK, as the logged-in user)
A row holds `{title, data: JSON string of the trip, routes: JSON string, shareId, ownerId, teamId, inviteId, updatedBy}`.
- `fromRow(row)`: parses a row into `{id, title, savedAt, data, routes, shareId}`. Returns null if it's corrupt.
- `parseRoutes(json)`: safe JSON parse.
- `compactRoutes(routes)`: rounds coordinates to 5 decimals (about 1 m), which roughly **halves storage**.
- `listTrips()`: newest first, limit 100.
- `saveTrip(userId, trip, rowId, routes)`: **update** if `rowId` exists, otherwise **create** with row-level permissions read, update and delete for `Role.user(userId)` only.
- `saveTripRoutes(rowId, routes)`: stores routes that finished loading after the save.
- `newShareId()`: **24 cryptographically random bytes** (`crypto.getRandomValues`) as base64url, so it can't be guessed.
- `shareUrl(id)`, `shareTrip(rowId)` (sets shareId), `unshareTrip(rowId)` (sets null, which revokes the link).
- `deleteTrip(rowId, teamId)`: owner only; deletes the trip's ticket files and team too.
- `ownsTrip(saved, userId)`: true when `ownerId` is the user, or missing (old rows only their owner could read).
- `enableCollaboration(saved, userId)`: creates an Appwrite **team** for the trip (the creator gets `owner`), hands it the ticket files **first** (so a failure can't leave friends locked out of them), and switches the row's permissions to read and update for `Role.team(teamId)` and delete for `Role.team(teamId, "owner")`. `listTrips()` doesn't change: row permissions alone decide which trips each person sees.
- `createInviteLink(rowId)` / `revokeInviteLink(rowId)` / `inviteUrl(id)`: the `/join/<inviteId>` link, made the same way as share IDs. A new link replaces the old one.
- `fetchTrip(rowId)`: re-reads one row (the autosave conflict check).
- `watchTrip(rowId, { onUpdate, onDelete })`: subscribes to `Channel.tablesdb(db).table(trips).row(id)` with the `Realtime` service and returns an unsubscribe function.
- `listMembers(teamId)`: asks `/api/trips/members` (see `lib/collab.js`). `removeMember(teamId, membershipId)` and `leaveTrip(teamId, userId)` wrap `teams.deleteMembership`.
- `importLegacyTrips(userId)`: migrates old localStorage trips into the account with `Promise.allSettled`. Failed ones stay in localStorage.
- **Used by:** `RoamShell`, `ShareMenu` (`shareUrl`), `sharedTrips` (`fromRow`).

### `lib/ticketStore.js` + `hooks/useBookings.js`
- Files go to a private Appwrite Storage bucket with permissions per file: the uploader, or the trip's team.
- `ticketUrl(file)`: fetches with the user's session and wraps the bytes in a `Blob` whose type comes from the extension, never from the server's answer.
- `useBookings`: uploads before the booking mentions a file, and deletes a file only after the booking has let go of it. A failed save deletes what it uploaded.

### `lib/sharedTrips.js` (**server-only**)
- `import "server-only"` makes the build fail if this is ever imported into client code.
- `SHARE_ID` regex `^[A-Za-z0-9_-]{20,64}$`: validates input before querying.
- `serverTables()`: node-appwrite client using `APPWRITE_SHARE_API_KEY` (scope: `rows.read` only).
- `getSharedTrip(shareId)`: wrapped in React `cache()` (deduped within one request, because `generateMetadata` and the page both call it). Queries `Query.equal("shareId", ...)` and returns **only the display fields**, never the owner's row ID, permissions or bookings.
- **Why not make rows public?** Anyone could then list every shared trip. The private-row-plus-server-key design keeps links unguessable and revocable.
- **Used by:** `app/(roam)/share/[shareId]/page.js`.

### `lib/collab.js` (**server-only**) + `app/api/trips/join/route.js`
- Only a team owner can add members from the browser, so joining runs on the server with `APPWRITE_COLLAB_API_KEY` (scopes: `rows.read`, `teams.read`, `teams.write`).
- `getInvite(inviteId)`: used by `app/(roam)/join/[inviteId]/page.js`. Returns only the title, the trip data for the summary line, the owner's name and how many people are on it.
- `joinTrip(inviteId, jwt)`: the browser sends an `account.createJWT()` token. The server checks it with `new Client().setJWT(jwt)` and `account.get()`, and requires a verified email. It finds the row by `inviteId` and calls `teams.createMembership({ userId, roles: ["editor"] })`. With a server key that membership is accepted at once, and a 409 response means the person is already on the trip.
- `listTripMembers(teamId, jwt)` (behind `app/api/trips/members/route.js`): a member listing their own team from the browser gets blank IDs and names for everyone else, so the client's `listMembers` asks the server instead. It checks the caller is a confirmed member and returns `{ membershipId, userId, name, owner }`, never emails. `sessionJwt()` in `lib/appwrite.js` reuses one JWT for 10 minutes, because creating them is rate limited.
- **Known limit:** editors have `update` permission on the row, so a malicious editor could change its permissions. Only "delete" and "manage people" are enforced by Appwrite; the rest is limited in the UI.

### `lib/splits.js`: Splitwise maths (pure, unit-tested in `lib/splits.test.js`)
- Money is **integers in minor units** (paise). `minorDigits(currency)` uses `Intl.NumberFormat`, so JPY has 0 digits. `toMinor` / `fromMinor` / `formatMoney` convert.
- `computeShares(amount, splitType, splits)`: `equal`, `exact` (minor amounts that must add up), `percent` (must total 100) or `shares` (weights). Uses **largest-remainder rounding**: everyone gets the floor of their exact share and the leftover paise go to the biggest fractions, so ₹100 three ways is 33.34 / 33.33 / 33.33 and the total is always exact.
- `netBalances(expenses)`: paid minus owed for each person. A **settlement** is stored as "A paid an expense owed entirely by B", so the same sum handles repayments.
- `simplifyDebts(net)`: greedy, biggest debtor pays biggest creditor, giving at most n−1 payments. This isn't always the true minimum (that problem is NP-hard), but it's what Splitwise-style apps do.
- `expenseSchema` (Zod) runs `computeShares` in a `superRefine`, so a split that doesn't add up never reaches the database.

### `lib/expenseStore.js` + `hooks/useTripExpenses.js` + `hooks/useTripMembers.js`
- One row per expense in `roam_expenses`, with permissions for `Role.team(teamId)`. `listExpenses` pages with `Query.cursorAfter`, and `watchExpenses` subscribes to the table's rows filtered by `tripId`.
- `useTripExpenses(tripId)` keeps the list live, with `applySaved` / `applyDeleted` so your own changes show before their realtime echo arrives. `useTripMembers(teamId)` is shared by the People menu and the expense form.
- UI: `ExpensesPanel` (summary, balances, settle-up suggestions, list grouped by day), `ExpenseForm`, `SettleUpDialog`, all inside `Sheet`, which uses a portal because the trip panel's `transform` would trap a fixed overlay.

### `lib/tripDisplay.js`
`placeTitle` (landmark or name, used as the Wikipedia photo title), `destinationLabel` ("Lisbon, Portugal"), `tripSize` ("8 places" or "3 days"), `savedMeta` ("Oct 2026 · 8 places").
**Used by:** `RoamShell`, `HomeScreen`, `TripsScreen`, the share page.

### `lib/theme.js`
`THEME_KEY`, `DARK_QUERY`, and `THEME_SCRIPT`: an inline script that runs in `<head>` **before first paint** and sets `data-theme`. This prevents a white flash in dark mode.
**Used by:** `app/(roam)/layout.js`, `useTheme`.

### Globe and map maths
- **`lib/landMask.js`**: generated by a script, not edited by hand. A base64 bitmask with 1 bit per point on a 1° grid (41,252 points, 11,866 of them land).
- **`lib/globeGeometry.js`**:
  - `worldVector(lat, lon)` → 3D unit vector.
  - `viewFor` and `toView`: rotate a world vector into camera space.
  - `buildLandDots()`: decodes the bitmask into Float32Arrays, with a pseudo-random "family" and phase per dot for the swirl animation.
  - `buildSphereDots(n)`: a **Fibonacci or golden-angle sphere**, evenly spread ocean dots for the thinking orb.
  - `buildArc(from, to)`: **slerp** (spherical interpolation) with altitude lift, for flight arcs.
  - `arrivalRadius(w, h)`: how big the globe gets at the end of the dive (so it looks nearly flat).
  - `normalize`, `cross`, `shortestDelta` (angle wrap-around).
- **`lib/mapCamera.js`**: Web Mercator maths for Google Maps.
  - `project` and `unproject` convert lat/lng to and from 0..1 world coordinates.
  - `worldSize(zoom) = 256·2^zoom`.
  - `zoomForGlobeRadius(r, lat)`: the zoom level whose scale **matches the globe's pixel radius**. This makes the globe-to-map handoff seamless.
  - `centerWithPadding`: offsets the centre so a point sits in the middle of the area left uncovered by the panel.
  - `cameraForPoints`: a fit-bounds calculation (Google has no animated fitBounds).
  - `flightPath(from, to, size)`: **van Wijk & Nuij smooth zoom-and-pan** (the Google Earth curve, which zooms out mid-flight for long hops).
  - `easeOutCubic`.
- **`lib/destinations.js`**: `DESTINATIONS` (suggested globe pins, each with a landmark and note) and `FLIGHT_ROUTES` (decorative arcs between them).

---

## 5. Client: hooks (`hooks/`)

### `useSuggestPlaces(onSuccess, getToken)` ⭐ (likely to be asked about)
State: `loading`, `error`. Refs: `controllerRef`, `requestIdRef`.
- `suggest({destinations, interests})`:
  1. Aborts the previous controller and creates a new one.
  2. `id = ++requestIdRef.current`, and `stale()` checks it **after each await**. If a newer request started, the response is dropped.
  3. Not ok → `setError({message, code, retryable})`. Ok → `onSuccess(data, request)`.
  4. `catch`: ignores `AbortError`. Otherwise checks `navigator.onLine` to tell "offline" apart from "server unreachable".
- `cancel()`: bumps the request ID (invalidating anything in flight) and aborts.
- *Why both an AbortController and a request ID?* Abort cancels the network request. The ID protects against a response that already arrived and is mid-parse when the user cancels or starts another request.
- **Used by:** `RoamShell`.

### `useTripState()`: `useReducer` for the open trip
Actions: `SET_TRIP` (adds a `tripId` via `crypto.randomUUID` with a fallback, and turns packing strings into `{text, checked}`), `TOGGLE_ACTIVITY`, `DELETE_ACTIVITY`, `DELETE_DAY`, `EDIT_ACTIVITY` (merges updates), `REORDER_ACTIVITIES`, `REORDER_DAYS` (**renumbers `day`**), `TOGGLE_PACKING_ITEM`, `CLEAR_TRIP`.
All updates are **immutable** (map and spread). The action creators are wrapped in `useCallback` so their references stay stable.
*Why a reducer?* There are many related updates to one nested object, which keeps the logic in one place and makes it testable.
**Used by:** `RoamShell`.

### `useAuth()`: everything about Appwrite accounts
Module-level helpers:
- `authErrorMessage(error)`: maps Appwrite error `type`s to friendly text (also used by `AuthScreen`).
- `services()`: throws if Appwrite isn't configured.
- `dropSession()`: deletes the current session and ignores errors.
- "Remember me" off: `rememberSession(false)` stores `roam_session_scope=browser` in localStorage and sets a **session cookie** (no expiry, so it dies when the browser closes). `sessionExpired()` = scope is "browser" and the cookie is gone, so the next visit signs out.
- `openSession(create)`: if Appwrite says `user_session_already_exists`, drop the stale session and retry.

Hook state: `user`, `status` ("loading" | "user" | "guest").
- `refresh()`: `account.get()`. **Unverified email counts as signed out**: the session is dropped.
- Mount effect: handles expiry, then refreshes. Uses a `cancelled` flag for cleanup.
- `sendCode(userId, email)`: emails a 6-digit OTP (`createEmailToken`).
- `verifyCode(userId, code)`: `createSession` with the OTP, which also verifies the email.
- `login(email, pw, remember)`: password session. If the email isn't verified, drop the session, send a code, and return `{verify}`. Otherwise return `{account}`.
- `signup(name, email, pw)`: creates the account and sends a code. **No session until the code is entered**, so every account is verified. If the email is taken, it tries logging in with the same password (to resume an unfinished signup), otherwise throws `signup_email_taken`.
- `loginWithGoogle(next)`: `createOAuth2Token` redirects to Google, then back to `/auth/callback?next=…`.
- `sendSignInLink(email, next)`: magic link to `/auth/callback?method=link`.
- `finishTokenLogin(userId, secret)`: completes Google or a magic link.
- `logout`, `sendRecovery` (reset email → `/reset-password`), `resetPassword`.
- **Used by:** `RoamShell` (exposed as `auth` in context), then `AuthScreen` and others.

### `useDayRoutes(trip, savedRoutes)` + `planSegments` + `routesFor`
- `limited(task)`: a **concurrency limiter, a hand-rolled semaphore**. At most 3 in flight, the rest wait in a queue (the community server rate-limits).
- `makeSegment`: works out the routing profile, `routable` (has a profile and no leg over 400 km), straight-line km, and a **cache key** (`profile:coordinates rounded to 5dp`).
- **`planSegments(trip)`**: per day, takes the mapped stops. If a day starts more than 30 km from where the last day ended, it inserts an "origin" stop (a travel day). Computes leg distances, then `legModes`, then **merges consecutive legs with the same mode** into one segment.
- `readyRoute(segment, savedRoutes)`: session cache first, then saved routes.
- `routesFor(trip, savedRoutes)`: the routes ready so far, keyed for saving with the trip.
- Hook: `useMemo(planSegments)`. The effect finds segments not cached and not saved, **debounces 350 ms** (edits like drag-and-drop don't fire a burst), fetches through `limited`, and stores `{status: loading | ready | failed}` in a module-level `routeCache`. It forces a re-render with `setVersion`. Cleanup aborts and removes entries still loading.
- Returns segments with `route` and `loading`.
- **Used by:** `RoamShell` (`useDayRoutes`, `routesFor`) and `useTripSync` (`routesFor`). Segments go to `TripMap`.

### `useTripSync({...})`: live sync for the open saved trip
Takes `userId`, `trip`/`setTrip`, `openSaved`, `viewOnly`, `rememberSaved`, plus `onRemoved(id)` and `onClose()` for when the trip disappears.
- `syncing` = saved, signed in, not view-only, trip open. `dirty` = the trip's JSON differs from the saved version's.
- **Autosave**: an effect waits 1.2 s after the last edit (15 s while saving keeps failing), then `autosaveTrip` re-reads the row with `fetchTrip`. If someone else saved since, it sets `conflict` instead of writing over them.
- **Realtime**: `watchTrip(id)` → `handleRemoteUpdate`. Its own save echoing back (`inFlightRef`) or a routes-only change is just recorded. A real change applies at once with an "X updated the trip" notice, or becomes a `conflict` if there are unsaved edits. `editorName` caches each team's member list.
- `loadTheirs` / `keepMine` resolve the banner; `retry` clears an error; `flush()` (called by `closeTrip`) quietly saves last-moment edits and resets everything; `dropTrip(id)` handles a deleted trip or a removed user.
- A `beforeunload` guard while edits are unsaved. Callbacks read a `syncRef` so timers and subscriptions see fresh values without re-subscribing.
- **Used by:** `RoamShell`.

### `useTripCollab({...})`: members and expenses for the open trip
Built on `useTripMembers` and `useTripExpenses`. Returns `members`, `expenses`, `people` (members with the user's own name filled in), `owing(memberId)` (from `netBalances`), `currency`, and the handlers: invite (saves first via `persistTrip`, then `enableCollaboration` + `createInviteLink`), new link, stop inviting, remove member, leave trip, and save/delete expense and change currency.
- **Used by:** `RoamShell` (People menu and Expenses tab).

### `usePlaceImages(titles)`
- Batches up to 50 Wikipedia titles per request (`prop=pageimages`, `redirects=1`) and follows `normalized` and `redirects` so the original title maps to its thumbnail.
- Module-level `imageCache` (null = no image, which is cached too so it isn't refetched).
- Builds a stable `key` string of unique titles so the effect only runs when the set changes.
- **Used by:** `RoamShell` (trip, activities, saved trips) and `DestinationGlobe` (pin cards).

### `useTheme()`
- Uses `useSyncExternalStore(subscribe, currentTheme, () => "light")`, the **correct React 18+ way to read external state** (localStorage plus a media query) without tearing. The server snapshot is "light".
- `subscribe` listens to: system theme changes, `storage` events (**another tab** toggled), and a custom `roam-theme-change` event.
- `toggleTheme()`: if you pick the same theme as the system, the stored value is **removed** (back to following the system). Adds the `theme-switching` class for 2 animation frames so every colour switches at once instead of each transitioning.
- `useLayoutEffect(applyTheme)`: re-applies after React's dev double-mount.
- **Used by:** `ThemeToggle`, `TripMap` (rebuilds the map in dark or light mode).

---

## 6. App routes (`app/`): App Router

| Route file | What it does |
|---|---|
| `app/(roam)/layout.js` | Root layout. Loads the Outfit font (`next/font`), injects `THEME_SCRIPT` in `<head>`, sets `suppressHydrationWarning` on `<html>` (the script changes `data-theme` before hydration), and wraps every page in `<RoamShell>`. Exports `metadata` (title, OpenGraph). |
| `app/(roam)/page.js` | `/`. Renders `<HomeScreen/>`. |
| `app/(roam)/trips/page.js` | `/trips`. Renders `<TripsScreen/>` with its own metadata. |
| `app/(roam)/trips/[id]/page.js` | `/trips/:id`. Renders `<TripRouteScreen/>`. The shell reads the ID from the pathname and opens the trip. |
| `app/(roam)/share/[shareId]/page.js` | **Async server component.** `await connection()` makes it dynamic (read fresh on every visit, so revoking takes effect immediately). `load(params)` → `getSharedTrip`. `generateMetadata` builds per-trip title and OpenGraph with `robots: noindex`. Passes `shared` to `<SharedTripScreen/>`. Note: in Next 15+ `params` is a **Promise**, so it's awaited. |
| `app/(roam)/(auth)/layout.js` | **Route group** `(auth)`: the brackets don't appear in the URL. One shared layout renders `<AuthScreen/>` inside `<Suspense>` (needed because it uses `useSearchParams`). The card **persists** across /login ⇄ /signup so it can animate. |
| `app/(roam)/(auth)/login`, `signup`, `reset-password`, `auth/callback` `page.js` | Each only exports `metadata` and returns `null`. `AuthScreen` reads the pathname to decide the mode. |
| `app/icon.svg`, `favicon.ico` | Icons (file-based metadata convention). |

---

## 7. Components (`components/`)

### `RoamShell.js` ⭐ the app's brain (≈840 lines)
Rendered once by the root layout. Owns all shared state and exposes it through **React Context** (`RoamContext`, `useRoam()`).

Module-level helpers:
- `readPendingTrip` and `writePendingTrip`: a guest who clicks Save has the trip parked in **sessionStorage** with a 30-minute expiry, so it **survives the Google OAuth redirect**.
- `safeNext(next)`: only allows same-site relative paths that aren't auth screens. Prevents an **open redirect** (`?next=//evil.com`) and redirect loops.
- `screenFor(pathname)`, `isAuthScreen`, `tripHref`, the `TRIP_ROUTE` and `SHARE_ROUTE` regexes.
- `tripMarkers(savedTrips)`: one globe marker per saved destination, with labels flipped left or right if they would clash within 1,200 km.
- `tripRoutes(markers)`: decorative flight arcs between saved trips in the order they were saved.

State (main pieces):
- `view`: `"globe"` → `"arriving"` → `"trip"`. This is the state machine for the dive animation.
- `intro`: splash, then morph, then done.
- `trip` (from `useTripState`), `savedTrips`, `tripsOwner` (makes sure the list belongs to the current user), `openSavedId`, `sharedTrip`, `openShareId` (when set, `viewOnly` is true), and hover, select and active-day state shared between the map and the list.
- Refs `viewRef` and `tripRef` mirror state so callbacks read **fresh values without re-subscribing**.

Functions:
- `openTrip(data, savedId, shareId)`: resets the view, `setTrip`, and enters `"arriving"`. Goes straight to `"trip"` if there's no centre or reduced motion is on.
- `handleGlobeArrived` and `handleMapReady` → `revealIfReady()`: shows the trip only when **both** the globe dive finished and the map tiles loaded. A 3.5 s fallback timer covers a map that never loads.
- `useTripChat({onAnswer})`: keeps the chat's messages for the open trip; `onAnswer` applies an answer and shows what it found.
- `useSuggestPlaces(onSuccess)`: makes a new trip from the suggestions and opens it.
- Effect: loads saved trips when auth settles (`importLegacyTrips`, then `listTrips`), with a `cancelled` guard.
- Effect: `ResizeObserver` on the panel → `insets` (the map needs to know how much space the panel covers).
- `findPlaces({destination, from, interests})`, `togglePlace(place)`, `retryLastRequest()` (replays `lastRequestRef`).
- `persistTrip()`: guest → park the trip and go to `/login`. User → save (upsert by matching `tripId`), then `router.replace('/trips/<id>')`.
- `handleSave`, `handleShare` (save, then make sure a shareId exists), `handleStopSharing`.
- `completeAuth(account, next)`: after any sign-in, saves the pending trip and opens it, otherwise goes to `safeNext(next)`.
- `resumePendingTrip`, `deleteSaved` (**optimistic delete**: removed from the UI first, list reloaded if the server call fails), `logout`, `closeTrip`, `startNewTrip`.
- Effects that sync the **URL to the open trip**: `/trips/:id` opens that saved trip once the list has loaded, and `/share/:id` opens the shared trip view-only. This is what makes Back and Forward work.
- Effect: once routes have settled for a saved trip, saves any new routes (debounced 1.2 s).
- Renders: `IntroSplash`, header (wordmark, nav, Save, `ShareMenu`, New trip, `ThemeToggle`, `AccountMenu`), `TripMap`, `DestinationGlobe`, `{children}` (the page overlay), and the itinerary `<aside>` (hero image, summary, `ErrorBanner`, then `PlacePicker` or `ItineraryView`).

### Page overlays
- **`HomeScreen.js`**: "Recent trips" card (5 most recent, delete buttons), the form (Where to? / Travelling from / What do you like?, with a Cancel button while loading), and a caption while places are looked up.
- **`TripsScreen.js`**: searchable list (`matches()`: every search word must appear in the title, destination, country or summary). Hover or focus spins the globe to that trip (`focusSavedTrip`). Separate empty states for guests and for users with no trips.
- **`TripRouteScreen.js`**: overlay for `/trips/[id]`. Shows the previous list while the trip opens. Shows "Log in to open this trip" or "couldn't find" when `missingTrip`.
- **`SharedTripScreen.js`**: receives `shared` from the server page and passes it to the shell (`showSharedTrip`) in an effect. Shows "This link isn't working" if it's null.
- **`AuthScreen.js`**: one component for login, signup, reset and callback.
  - `MODES` maps pathname to mode. `SIDE` puts the card left or right, with the globe on the opposite side.
  - Slide animation: `shown` lags behind `mode` by 320 ms when switching sides.
  - **Code step:** after signup, or a login to an unverified account, it asks for the 6-digit code (input limited to digits, `autoComplete="one-time-code"`).
  - Callback mode: reads `userId` and `secret` from the URL, calls `finishTokenLogin` then `completeAuth`. A `handledCallback` ref makes it run **once** (guards against StrictMode double-running effects).
  - Already logged in → redirect away from login and signup.
  - `run(kind, action, messageFor)`: shared busy and error handling.
  - Small `Field` sub-component for labelled inputs.

### Itinerary
- **`ItineraryView.js`**: wraps everything in `ErrorBoundary`. One `DndContext` (pointer sensor with a 6 px activation distance so clicks still work, plus a keyboard sensor for accessibility). `handleDragEnd`: if a **day** was dragged, `arrayMove` the days, otherwise find the activity's day and `arrayMove` within it. Then `PackingList` and `TripTips`.
- **`DayCard.js`**: `useSortable` for the day, a nested `SortableContext` for its activities. Clicking the title focuses that day on the map (`onSelectDay`). Shows a progress count, a delete button (if more than 1 day) and a collapse toggle.
- **`ActivityCard.js`**: `useSortable` (disabled while editing or read-only). Thumbnail is the Wikipedia image or the type emoji, plus the stop number. **Inline edit form** (title, time, place, notes, then marks it `edited: true`). A "More" menu (mark done or remove) that closes on outside click or Escape. Hover syncs with the map, and the selected card scrolls into view.
- **`PackingList.js`**: `<details>` with a packed count and toggles. Read-only shows static checkboxes.
- **`TripTips.js`**: `<details>` list.
- **`PlacePicker.js`**: suggested places as checkboxes, with source links. Reads `trip.suggestions`, so reopening it costs nothing.
- **`BookingsCard.js`** and **`BookingForm.js`**: booked, found but not booked, and live price buttons.
- **`TripChat.js`**: the chat box and its messages, with Undo on ones that changed the trip.
- **`MapPlaceCard.js`**: the card on a map pin. `usePlaceFacts` finds its photos and text **by position**, not just by name, and always shows the credit the licence asks for.
- **`NearbyCard.js`**: looks around a place only when it's tapped, and remembers what it found while the trip is open.
- **`ErrorBanner.js`**: message, Try again (if retryable) and Dismiss. Guardrail errors render as a softer `status` notice instead of an `alert`.
- **`ErrorBoundary.js`**: class component (error boundaries still need classes): `getDerivedStateFromError`, `componentDidCatch` logging, and a reset button.

### Map and globe
- **`TripMap.js`**: Google Maps. Places on offer are dots, and picked ones numbered pins. The hover card is a React **portal** inside a map marker, so it moves with the map; on small maps it docks along the bottom.
  - `loadGoogleMaps()`: `setOptions` once (global flag survives hot reload), then `importLibrary("maps")` and `importLibrary("marker")`.
  - `window.gm_authFailure` hook: shows "map couldn't load" if Google rejects the key.
  - The map is created at **the exact centre and zoom where the globe dive ended** (`zoomForGlobeRadius(arrivalRadius(...))`). Vector rendering, fractional zoom, colour scheme from the theme. **Changing theme rebuilds the map**, keeping the camera in `keptCamera`, because Google fixes the colour scheme at creation.
  - `lineLayers(mode, emphasis)`: polyline styling per pattern (dots, dashes, rail ties, geodesic flight arc with a plane icon) with a white casing underneath.
  - Effects: draw polylines per segment (other days dimmed when one day is active). Draw `AdvancedMarkerElement` pins (custom DOM: number plus label, click → select). Toggle hover and dim classes. **Fit the camera** to the stops (or to one day), skipped when the fit key hasn't changed. The first flight uses easeOutCubic to continue the dive. Fly to the selected stop.
  - `animateTo(target, duration)`: a `requestAnimationFrame` loop calling `map.moveCamera(flightPath(t))`. Cancelled on drag or wheel. Instant when reduced motion is on.
  - `getPadding()`: keeps pins clear of the panel and legend.
  - Legend: per-mode distance and time (bus shows distance only, because it's routed as a car and times would be too optimistic). Zoom, zoom-out and refit buttons. OSM attribution when needed.
  - `formatDistance` and `formatDuration` helpers. `LegendSwatch` is an SVG sample of each line style.
- **`DestinationGlobe.js`** (≈700 lines): **Canvas 2D** dotted globe, no WebGL and no 3D library.
  - Builds land dots (bitmask) and ocean dots (Fibonacci sphere), and projects them orthographically each frame (`toView`), skipping dots on the back (`z <= 0`).
  - **Performance trick:** dots are grouped into buckets by colour family × 6 alpha levels and drawn with **one `fill()` per bucket** instead of one per dot. Float32Arrays avoid garbage collection.
  - `requestAnimationFrame` loop. `dt` is capped at 50 ms. Pauses when hidden or the tab is in the background.
  - Modes: **idle** (auto-spin plus drag with inertia, tilt clamped to ±60°). **thinking** (`state.orb` eases toward 1: dots rotate around 3 axes in "families" and ripple into a pulsing orb, then flow back). **arriving** (rotates to the destination, then zooms the radius up to `arrivalRadius`, then calls `onArrive`).
  - `homeLayout(w, h, screen)`: where the globe sits on each screen (home, trips, login on one side, signup on the other, stacked on mobile). Animated spin and glide between screens.
  - Orbit rings (`ringBasis`), flight arcs with a moving plane and trail, a halo glow.
  - HTML marker buttons overlaid on the canvas, with a hover or focus card (Wikipedia photo, "Plan a trip here" / "Open trip" → `onSelect`).
  - The `live` ref pattern: props are copied into a ref so the long-running animation loop reads current values **without restarting the effect**.
- **`IntroSplash.js`**: "r ◎ am" logo intro. Timers move through icon, title, morph and done. Measures the compass position (`useLayoutEffect` plus `document.fonts.ready`) so the compass ring can morph into the globe (`onMorph` passes its screen position). Shorter timeline for reduced motion.

### Header widgets
- **`ShareMenu.js`**: the Share button calls `onShare()` (save, then make sure there's a shareId) and opens a popover with the link, Copy (`navigator.clipboard`, falling back to selecting the input) and Stop sharing. `run()` handles busy and error state. A `FAILED` Symbol sentinel tells "action failed" apart from a null result.
- **`AccountMenu.js`**: guests see a Log in link (carries `?next=`). Users see an avatar with initials (`initials()`) and a menu with Your trips and Log out. Closes on outside click or Escape.
- **`ThemeToggle.js`**: sun or moon button calling `useTheme`.
- **`Wordmark.js`**: the "roam" logo with an SVG compass for the "o". `CompassMark` uses `forwardRef` so `IntroSplash` can measure its ring.
- **`icons.js`**: inline SVG icon components, plus `MODE_ICONS` (travel mode to icon, used by the map legend).

---

## 8. Appwrite backend pieces

### Data model: tables, teams and keys
- **`roam_trips`**: one row per trip. `data` is the whole itinerary as JSON, `routes` holds the map legs, plus `shareId`, `ownerId`, `teamId`, `inviteId`, `updatedBy` and `currency`. Rows start private to the owner (`Role.user`). After the first invite or expense they belong to the trip's **team**: read and update for `team:<id>`, delete for `team:<id>/owner`.
- **`roam_expenses`**: one row per expense or repayment (`tripId`, `amount` in minor units, `paidBy`, `splitType`, `splits` JSON and so on), with read, update and delete for `team:<id>`.
- **Teams**: one per trip. The owner gets the `owner` role and invited friends get `editor`. Teams make permissions simple: adding someone to the team gives them the trip and all its expenses at once.
- **Server keys**, each with the fewest scopes it needs:
  - `APPWRITE_SHARE_API_KEY` (`rows.read`): view-only `/share` pages.
  - `APPWRITE_COLLAB_API_KEY` (`rows.read`, `teams.read`, `teams.write`): joining from `/join` links and listing a trip's members.
  - `APPWRITE_API_KEY`: setup and deploy scripts only, never used at runtime.
- **`roam_tickets`** (Storage bucket): ticket files, with `fileSecurity` on, so each file has its own permissions.
- **Realtime**: the open trip's row and its expense rows, so edits and spending show up for everyone live.

### `appwrite/functions/onboarding-email/src/main.js`
A serverless function on **Appwrite**, triggered by the event `users.*.sessions.*.create` (every sign-in).
- `renderWelcome(user, appUrl)`: fills the HTML template, **HTML-escaping** the user's name.
- `onboardingEmail({req, res, log, error})`: gets the user. Skips if the email isn't verified or the user is already labelled `welcomed`. Accounts older than `WELCOME_MAX_AGE_DAYS` are labelled without an email.
- **Idempotency and race handling:** the label is added **before** sending, so two quick sign-ins can't both send. If sending fails, the label is **rolled back** so the next sign-in retries. Labels are server-only, so users can't remove them.
- `welcome.html`: the email template. `package.json`: the function's dependencies.

### `appwrite/email-templates/*.html`
Branded templates for OTP, magic link and password recovery, pasted into the Appwrite console.

---

## 9. Scripts (`scripts/`)
- **`setup-appwrite.mjs`**: **idempotent** setup. `ensure()` treats HTTP 409 (already exists) as success. Creates the database and the table with `rowSecurity: true` (any user can create, each row is owner-only), then the columns title, data, routes and shareId. Waits for the column to become `available`, then creates the `shareId` **index** (fast lookups for the share page), and the private `roam_tickets` bucket. **Refuses** to touch a table with columns it doesn't recognise (protects a shared database).
- **`deploy-onboarding.mjs`**: checks the API key's scopes first. Creates or updates the Brevo SMTP provider and the function (runtime, event trigger, variables). Packs the source into a tar.gz, uploads it, and **polls until the build finishes**. Safe to re-run.
- **`generate-land-mask.mjs`**: uses `d3-geo`'s `geoContains` against Natural Earth land polygons (via `world-atlas`/`topojson`) on a 1° grid, where each row has `360·cos(lat)` points so the dots are evenly spaced. Packs the result into bits, base64-encodes it, and writes `lib/landMask.js`. This makes the globe **work offline and load fast**: about 5 KB instead of megabytes of GeoJSON.

---

## 10. Patterns worth naming in the interview

| Pattern | Where |
|---|---|
| Race-condition guard (AbortController + request ID) | `useSuggestPlaces` |
| Running independent work in parallel to hide latency | `suggest/route.js` (guardrail ∥ search plan), `gatherPlaces` |
| Fail closed (security) vs. fail soft (features) | guardrail → 503; each place source and routing → fall back |
| Circuit breaker | Google Routes 10-minute back-off |
| Concurrency limiter (semaphore) | `limited()` in `useDayRoutes` |
| Debouncing | routes 350 ms, route saving 1.2 s |
| Bounded FIFO caches | `googlePlaces`, `directions`, module caches on the client |
| Optimistic UI | `deleteSaved` |
| Reducer with immutable updates | `useTripState` |
| Context for shared app state | `RoamContext` |
| `useSyncExternalStore` for external state | `useTheme` |
| "Latest ref" pattern for long-lived loops and listeners | `live` refs in `TripMap`, `DestinationGlobe`, `IntroSplash` |
| Server-only secrets plus least privilege | `server-only` import, share key with `rows.read` only |
| Row-level security | Appwrite row permissions per user |
| Idempotent scripts | `ensure()` on 409, function deploy |
| Accessibility | aria labels and roles, keyboard drag sensor, `prefers-reduced-motion`, `sr-only` labels |

---

## 11. Honest weak spots (have answers ready)

- **Tests cover pure functions only** (`npm test`, Node's built-in runner): recommendations, merging, bookings, trip helpers, splits, voice edits and search links. *"Next I'd add tests for the routes with fake tools, and for the components."*
- **In-memory server caches** (directions, Places) live **per server instance**. On serverless they aren't shared and are lost on cold start. *"I'd move them to Redis or a KV store."*
- **The web search can't be limited to chosen sites.** Roam leaves some out, checks names against the page and shows the source instead.
- **No dates yet.** A trip is a list of places; splitting it into days comes later (`lib/routeOrder.js` is kept for that).
- **`RoamShell` is still large (~840 lines).** Sync and collaboration already moved into `useTripSync` and `useTripCollab`. *"Next I'd pull out `useSavedTrips`, `useArrival` and `useSharing`."*
- **Collaborative editing is last-write-wins on one JSON row.** Autosave re-reads the row first and Realtime shows a "Load theirs / Keep mine" banner, but two saves in the same instant can still overwrite each other. *"For real concurrent editing I'd store days and activities as their own rows, or use a CRDT such as Yjs."*
- Trips list is capped at 100 with no pagination. Photos are matched by Wikipedia title, so some are missing.
