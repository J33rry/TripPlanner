import { readRequest } from "../../lib/browse/handoff.js";

// Clicking the Roam icon opens the side panel; everything else lives there.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

// The Roam site hands over a search. Chrome only lets the site named in the
// manifest (the one this was built for) send these.
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  if (sender.origin !== process.env.ROAM_URL || !sender.tab) return;
  if (message?.type === "hello") {
    reply({ ok: true, version: chrome.runtime.getManifest().version });
    return;
  }
  const request = message?.type === "search" && readRequest(message.request);
  if (!request) return reply({ ok: false, reason: "bad request" });
  // Opened before anything is awaited: Chrome only allows it right after the user did something.
  const { windowId, id: tabId } = sender.tab;
  const opened = chrome.sidePanel.open({ windowId });
  const stored = chrome.storage.session.set({ [`request-${windowId}`]: { ...request, tabId, at: Date.now() } });
  Promise.all([opened, stored]).then(
    () => reply({ ok: true }),
    async (error) => {
      // A panel that's already open needs no tap: it picks the request up by itself.
      const open = await chrome.runtime.getContexts({ contextTypes: ["SIDE_PANEL"], windowIds: [windowId] }).catch(() => []);
      if (open.length) return stored.then(() => reply({ ok: true }), () => reply({ ok: false, reason: "failed" }));
      await chrome.storage.session.remove(`request-${windowId}`);
      reply({ ok: false, reason: /gesture/i.test(error?.message) ? "needs tap" : "failed" });
    }
  );
  return true;
});
