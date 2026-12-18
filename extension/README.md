# Roam for Chrome

Ask out loud, and Roam searches ixigo, MakeMyTrip and redBus in tabs you can watch, then tells you what it found. It can't book, pay, sign in or fill in personal details.

## Install

1. Set `GEMINI_API_KEY` in `.env.local`, then start Roam with `npm run dev`.
2. Run `npm run build:extension`.
3. Open `chrome://extensions` and turn on **Developer mode**.
4. Press **Load unpacked** and choose the `extension/build` folder.
5. Click the Roam icon in the toolbar, agree to the dialog, and tap the mic.

After changing the code, build again and press the reload arrow on `chrome://extensions`.

To use your live site: `ROAM_URL=https://your-site npm run build:extension`. The site needs this version of `app/api/voice/token`.

## Where things are

| File | What it does |
| --- | --- |
| `src/panel.js` | side panel, use dialog and the voice chat |
| `src/browser.js` | opens and works tabs, only in the Roam group and on allowed sites |
| `src/page.js` | reads and presses things inside a page |
| `../lib/browse/sites.js` | allowed sites, search links, and private pages it never reads |
| `../lib/browse/guard.js` | buttons and fields it refuses |
| `../lib/browse/tools.js` | actions Gemini can ask for |
| `../lib/browse/instructions.js` | how the assistant behaves |

## Before sharing it

- ixigo [welcomes AI agents](https://www.ixigo.com/llms.txt). MakeMyTrip and redBus haven't approved this, and their `robots.txt` files close search pages to general bots. Ask them before a public release.
- The free Gemini allowance is shared by everyone using your key.
- If the Chrome Web Store gives the extension a new id, change `EXTENSION_ID` in `../lib/browse/extension.js`.
