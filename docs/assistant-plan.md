# Roam assistant: workers, parallel tabs, map-first trips

## Goals

- Saved tickets and stays update the itinerary with their dates and prices.
- The assistant has workers that can pass work to each other, without a graph library.
- Searches run in several tabs at once.
- Naming a place opens the map; the user picks places (their own or suggested) and Roam builds the trip from them.
- Many more tools can be added without the voice model mixing them up.

## Where things stand

| Area | Today |
| --- | --- |
| Saved items | Kept in `trip.finds` and shown only in `FindsCard`. Dates are text inside `details`; itinerary days are "Day 1", with no real dates. |
| Assistant | One voice model with 34 tools. |
| Tabs | `RoamBrowser` works one tab at a time: one `tabId`, one queue, and it prefers the tab in front. |
| New trip | The planner writes the whole trip first; the map appears afterwards. |

## Phase 1: saved items update the itinerary

1. Add structured fields to a saved item (`lib/browse/handoff.js`): `date`, `endDate`, `from`, `to`, `depart`, `arrive`, `adults`. Fill them in `toFind` (`lib/browse/job.js`).
2. Give a trip an optional `startDate`. Set it from the search or ask once. Day N is `startDate + N - 1`.
3. Show each item on its day in `DayCard`: outbound travel first, return last, a stay on each of its nights. Work out the day from the date when drawing, and don't copy items into `activities`. Removing an item then removes it everywhere, and a rework can't lose or duplicate it.
4. Show the total for everyone, using `fullPrice`, beside the plan's estimate. Keep it separate: the items are found, not booked, so they are not expenses, and the estimate may be in another currency.
5. Items outside the trip's dates, and items saved before this change, stay in the "Travel and stays" card.
6. Carry `startDate` through reworks (`lib/tripProgress.js`), and include dated items in what the assistant is told (`lib/voice/context.js`).

Note: "clock times" are banned in planned activities (`lib/prompt.js`). Ticket times are facts from the site, so show them on saved items only.

**Done when:** saving a return flight and a hotel shows them on the right days with prices and a total, and they survive a rework and a reload.

## Phase 2: orchestrator, workers and handoffs

**Shape**

- **Orchestrator:** the voice model. Quick trip and panel actions stay direct.
- **Web worker:** `web_*` and `search_*`, moved off the voice model.
- **Worker loop:** plain code in the extension. It asks a new server route for the next action, runs it, and sends back the result. The API key stays on the server.
- **Registry:** each worker is one entry: name, instructions, tools, which workers it may hand to, step limit.

**Handoffs.** A worker ends its turn with one of:

```js
{ done: "summary" }
{ handoff: { to: "places", task: "…", facts: { … } } }
{ ask: "question for the user" }
```

A small dispatcher routes it. Workers never call each other directly, so every handoff is logged in one place. Cap the hops (say 4) and refuse a handoff back with the same task. Keep the checklist in `lib/browse/job.js` as the shared record of what's known and done.

**Safety.** Text from web pages is untrusted, and a handoff can carry it onward.

- Workers that read pages get no tools that change trips.
- Saving and changing trips stay with the orchestrator.
- Anything that has read a page marks its output as page text, including after a handoff, so the page guard still applies.

**Done when:** a flight and hotel search works through the web worker, "the cheaper one" and "stop" still work, and the eval passes for the orchestrator and the worker.

## Phase 3: parallel tabs

1. First, a short trial: do ixigo, redbus and airbnb load and sort properly in background tabs? Chrome slows hidden tabs, so this decides the design. The fallback is a separate visible window per search.
2. Give each worker run its own tab, queue and page readings. Today `current()` picks whichever tab is in front.
3. Run independent searches together (flights and hotel), at most 3. Dependent steps stay in order.
4. Write checklist updates one at a time, so two workers can't overwrite each other.
5. Show one progress line per search. "Stop" cancels all; touching a tab pauses only that worker.

**Done when:** a flight and hotel search finishes noticeably faster than in sequence, with no result recorded against the wrong tab.

## Phase 4: map-first trip creation

**Flow**

1. User says or types "Jaipur".
2. Roam finds the place and opens the map at once, with a draft trip and no itinerary yet.
3. Suggested places appear as pins and a list.
4. The user picks suggestions, adds their own by name, or says "you choose".
5. "Make my plan" sends the picks and trip details to the planner, which orders them into days.

**Work**

- A draft state in `components/RoamShell.js`: place, days, picks.
- A suggestions route built on `findPlace` and `nearbyPlaces` (`lib/googlePlaces.js`), with descriptions and photos from Wikipedia.
- The planner must include every picked place, or say which didn't fit (`lib/prompt.js`, `app/api/generate/route.js`).
- A few orchestrator tools: start a draft, pick or drop a place, build the plan. Finding suggestions belongs to a **places worker**.
- It works by clicking and typing on the website too, not only by voice.
- If the free map allowance is used up, show the list without the map.

**Later:** the places worker can read travel articles for less obvious suggestions. That needs new allowed sites or a search API, with every place checked against Google Places before it is shown.

**Done when:** naming a place shows the map in a few seconds, and the plan contains the picked places.

## Adding tools after this

- A new tool goes to a worker unless it is quick and frequent.
- Aim for about 20 tools or fewer per model.
- Every tool gets eval cases, including one that could be mistaken for its neighbour.
- A tool that changes trips goes in `CHANGES_TRIPS`; one that reads pages goes in `READS_PAGES`.

## Risks

| Risk | Response |
| --- | --- |
| Each worker step is a model call, and parallel workers multiply them | Measure calls per search in Phase 2 and check rate limits before Phase 3. |
| Sites behave differently in background tabs | Trial first (Phase 3, step 1). |
| Suggestions use Google's free monthly allowance | Cache by place, fetch once per draft. |
| Workers make the assistant slower | Keep quick actions direct. |

## Choices made here, open to change

- Suggestions start from Google Places and Wikipedia, not scraped articles.
- Saved items appear on their day automatically; no extra confirmation.
- At most 3 searches run at once.
