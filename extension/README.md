# Roam for Chrome

Roam's voice assistant. It finds places to visit and changes your trips in the Roam site, and searches ixigo, MakeMyTrip, redBus and Airbnb in tabs you can watch. It can't book, pay, sign in or fill in personal details.

## Install

1. Set `GEMINI_API_KEY` in `.env.local`, then start Roam with `npm run dev`.
2. Run `npm run build:extension`.
3. Open `chrome://extensions` and turn on **Developer mode**.
4. Press **Load unpacked** and choose the `extension/build` folder.
5. Click the Roam icon in the toolbar, agree to the dialog, and tap the globe in the middle.

After changing the code, build again and press the reload arrow on `chrome://extensions`.

## Your trips

Ask it for places to visit in one city or several, for more by theme (“something historic”), pick from them by name, or ask what there is to do or eat near a place on your trip. It can also edit a trip, open or save one, note an expense, show a day on the map or switch the theme. It works through your Roam tab, and opens one if there isn't any.

- It adds only the places you name. If a name fits two, it asks which.
- It can't add bookings or ticket files; do that under **Travel and stays**. It's told each booking's kind, name and dates, never the reference, notes or files.
- Deleting a trip or a day, or leaving an unsaved trip, needs a tap on **Confirm** in the panel.
- **Undo** takes back its last change.
- Right after reading a web page it won't change a trip until you say so, so a page can't tell it to.
- Turn on **Hey Roam** in the panel’s Settings to start by voice while the panel is open.

To use your live site: `ROAM_URL=https://your-site npm run build:extension`. The site needs this version of `app/api/voice/token`.

## The panel

Hover or tap the globe at the left edge to open the menu:

- **AI**: your latest request, the reply, and any flight, train, bus or hotel cards and comparison tables.
- **Saved items**: the results saved on the trip that's open in Roam.
- **History**: earlier requests and replies, kept on this computer only.
- **Settings**: light or dark, “Hey Roam”, the microphone, which sites Roam may search, and history.

You can also ask: Roam opens these pages, removes saved items, changes light or dark and history, and clears the search checklist. The main screen comes back when you next speak.

## From Roam

With a trip open in Roam, press **Flights**, **Trains**, **Buses** or **Hotels**, or ask the voice agent for something like “find flights and a hotel under ₹25,000”. The side panel opens with the trip's details and works through a checklist. Results you save appear on the trip as **Found, not booked**, and everyone on a shared trip can see them. Press **Mark as booked** there once you've booked one.

- Chrome opens the side panel only after a click. Leave it open and the voice agent can send searches to it with no tap.
- Only the Roam address the extension was built for can send searches.
- Airbnb is for places to stay only and can't sort by price, so Roam reports the lowest price it saw, not the lowest on the site.
- Progress is kept until Chrome closes: **Continue** carries on, **Start again** repeats the search.

## Where things are

| File | What it does |
| --- | --- |
| `src/panel.js` | side panel, its screens, use dialog and the voice chat |
| `src/menu.js`, `src/globe.js` | the side menu and its globe |
| `src/voiceGlobe.js` | the globe you tap to talk; it turns into the trip-planning orb while Roam has the mic |
| `src/cards.js`, `../lib/browse/screen.js` | result cards, tables and history |
| `src/browser.js` | opens and works tabs, only in the Roam group and on allowed sites |
| `src/wake.js` | “Hey Roam” |
| `../hooks/useRoamBridge.js` | runs trip actions in the Roam page |
| `../lib/voice/tools.js` | trip actions Gemini can ask for |
| `../lib/voice/places.js` | works out which place or hotel you named |
| `src/background.js` | takes searches from the Roam site and opens the panel |
| `src/jobs.js`, `../lib/browse/job.js` | the checklist: order, second site to try, and totals |
| `src/roam.js` | works the Roam tab and saves results to a trip |
| `../lib/browse/handoff.js` | what may pass between Roam and the extension |
| `src/page.js` | reads and presses things inside a page |
| `../lib/browse/sites.js` | allowed sites, search links, and private pages it never reads |
| `../lib/browse/guard.js` | buttons and fields it refuses |
| `../lib/browse/tools.js` | website actions, the page rule and the full list |
| `../lib/browse/instructions.js` | how the assistant behaves |

## Checking its choices

`npm run eval:assistant` types about 40 requests to the real model and lists the ones where it picked the wrong action. Run it before and after changing an action or the instructions. It uses your Gemini allowance.

## Before sharing it

- ixigo [welcomes AI agents](https://www.ixigo.com/llms.txt). MakeMyTrip, redBus and Airbnb haven't approved this, and their `robots.txt` files close search pages to general bots. Ask them before a public release.
- The free Gemini allowance is shared by everyone using your key.
- If the Chrome Web Store gives the extension a new id, change `EXTENSION_ID` in `../lib/browse/extension.js`.
