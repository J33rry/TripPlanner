// Clicking the Roam icon opens the side panel; everything else lives there.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
