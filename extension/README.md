# Roam for Chrome

Ask out loud, and Roam searches ixigo, MakeMyTrip, redBus and Airbnb in tabs you can watch, then tells you what it found. It can't book, pay, sign in or fill in personal details.

## Install

1. Set `GEMINI_API_KEY` in `.env.local`, then start Roam with `npm run dev`.
2. Run `npm run build:extension`.
3. Open `chrome://extensions` and turn on **Developer mode**.
4. Press **Load unpacked** and choose the `extension/build` folder.
5. Click the Roam icon in the toolbar, agree to the dialog, and tap the mic.

After changing the code, build again and press the reload arrow on `chrome://extensions`.

To use your live site: `ROAM_URL=https://your-site npm run build:extension`. The site needs this version of `app/api/voice/token`.

## From Roam

With a trip open in Roam, press **Flights**, **Trains**, **Buses** or **Hotels**, type something like “find flights and a hotel under ₹25,000”, or ask the voice agent. The side panel opens with the trip's details and works through a checklist. Results you save appear on the trip as **Found, not booked**, and everyone on a shared trip can see them.

- Chrome opens the side panel only after a click. Leave it open and the voice agent can send searches to it with no tap.
- Only the Roam address the extension was built for can send searches.
- Airbnb is for places to stay only and can't sort by price, so Roam reports the lowest price it saw, not the lowest on the site.
- Progress is kept until Chrome closes: **Continue** carries on, **Start again** repeats the search.

## Where things are

| File | What it does |
| --- | --- |
| `src/panel.js` | side panel, use dialog and the voice chat |
| `src/browser.js` | opens and works tabs, only in the Roam group and on allowed sites |
| `src/background.js` | takes searches from the Roam site and opens the panel |
| `src/jobs.js`, `../lib/browse/job.js` | the checklist: order, second site to try, and totals |
| `src/roam.js` | saves a result to the trip open in Roam |
| `../lib/browse/handoff.js` | what may pass between Roam and the extension |
| `src/page.js` | reads and presses things inside a page |
| `../lib/browse/sites.js` | allowed sites, search links, and private pages it never reads |
| `../lib/browse/guard.js` | buttons and fields it refuses |
| `../lib/browse/tools.js` | actions Gemini can ask for |
| `../lib/browse/instructions.js` | how the assistant behaves |

## Before sharing it

- ixigo [welcomes AI agents](https://www.ixigo.com/llms.txt). MakeMyTrip, redBus and Airbnb haven't approved this, and their `robots.txt` files close search pages to general bots. Ask them before a public release.
- The free Gemini allowance is shared by everyone using your key.
- If the Chrome Web Store gives the extension a new id, change `EXTENSION_ID` in `../lib/browse/extension.js`.
