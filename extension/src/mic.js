// Chrome won't show its microphone question in a side panel, so it's asked
// once from this tab. The answer then holds for the whole extension.
const title = document.getElementById("title");
const detail = document.getElementById("detail");
const again = document.getElementById("again");

async function ask() {
  again.hidden = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    title.textContent = "Roam can hear you now";
    detail.textContent = "Go back to the side panel and tap the mic.";
    await chrome.runtime.sendMessage({ roam: "mic-allowed" }).catch(() => {});
    setTimeout(() => window.close(), 900);
  } catch (error) {
    const missing = error.name === "NotFoundError";
    title.textContent = missing ? "No microphone found" : "The microphone is blocked";
    detail.textContent = missing
      ? "Connect a microphone and ask again. You can also type to Roam in the side panel."
      : "Click the icon at the left of the address bar, allow the microphone, then ask again. You can also type to Roam in the side panel.";
    again.hidden = false;
  }
}

again.addEventListener("click", ask);
ask();
