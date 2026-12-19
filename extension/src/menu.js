import { createGlobe } from "./globe.js";

// The side menu: a globe at the left edge with the screens' names set around
// it. The chosen one sits level with its middle; the others fan out, faded.
// It slides out when the mouse rests on the globe and back when it moves away.

const STEP = 32; // degrees between names
const PICK_MS = 380; // long enough to see the wheel turn
const HOVER_MS = 80; // so brushing past the edge doesn't open it
const LEAVE_MS = 250;
const REOPEN_MS = 400; // closing it under the mouse mustn't open it again

export function createMenu({ dialog, toggle, items, onSelect }) {
  const canvas = dialog.querySelector("canvas");
  const list = dialog.querySelector("ul");
  const small = createGlobe(toggle.querySelector("canvas"), { speed: 0.6, every: 3 }); // fast enough to see at this size
  const globe = createGlobe(canvas);
  let chosen = 0;
  let closing = null;
  let wheelAt = 0;
  let hovering = null;
  let leaving = null;
  let closedAt = 0;

  const buttons = items.map(({ id, label }, index) => {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: label });
    // A mouse can leave the menu to close it; a key or a finger can't, so theirs closes by itself.
    button.addEventListener("click", (event) => pick(index, event.pointerType !== "mouse"));
    button.dataset.screen = id;
    const item = document.createElement("li");
    item.append(button);
    list.append(item);
    return button;
  });

  /** Half the others go above the chosen one and the rest below, wrapping round. */
  function place() {
    const half = Math.floor(items.length / 2);
    buttons.forEach((button, index) => {
      const offset = ((index - chosen + half + items.length) % items.length) - half;
      button.parentElement.style.setProperty("--angle", `${offset * STEP}deg`);
      button.toggleAttribute("aria-current", offset === 0);
    });
  }

  function turn(to) {
    const next = (to + items.length) % items.length;
    if (next === chosen) return;
    globe.spin(next > chosen ? 1 : -1);
    chosen = next;
    place();
  }

  /** The screen changes straight away, behind the menu. `leave` closes it once the wheel has turned. */
  function pick(index, leave) {
    turn(index);
    onSelect(items[chosen].id);
    clearTimeout(closing);
    if (leave) closing = setTimeout(close, PICK_MS);
  }

  function open() {
    if (dialog.open) return;
    place();
    const focused = document.activeElement;
    dialog.show(); // moves the focus into the menu, so it's put back
    if (focused && focused !== document.body) focused.focus({ preventScroll: true });
    else document.activeElement?.blur();
    toggle.setAttribute("aria-expanded", "true");
    small.stop(); // covered by the big one
    globe.start();
  }

  function close() {
    clearTimeout(closing);
    clearTimeout(leaving);
    if (!dialog.open) return;
    closedAt = Date.now();
    dialog.close();
    toggle.setAttribute("aria-expanded", "false");
    globe.stop();
    small.start();
  }

  // Hovering leaves the focus where it was, so typing isn't interrupted.
  toggle.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "mouse" || Date.now() - closedAt < REOPEN_MS) return;
    hovering = setTimeout(open, HOVER_MS);
  });
  toggle.addEventListener("pointerleave", () => clearTimeout(hovering));
  toggle.addEventListener("click", () => {
    open();
    buttons[chosen].focus();
  });
  dialog.addEventListener("pointerenter", () => clearTimeout(leaving));
  dialog.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") leaving = setTimeout(close, LEAVE_MS);
  });
  dialog.addEventListener("focusout", (event) => {
    if (event.relatedTarget && !dialog.contains(event.relatedTarget)) close();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!dialog.contains(event.target) && !toggle.contains(event.target)) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !dialog.open) return;
    event.stopPropagation(); // Escape also stops the voice chat; not while it closes the menu
    close();
    toggle.focus();
  });
  // A tap on the globe or on the empty space closes the menu.
  dialog.addEventListener("click", (event) => {
    if (!event.target.closest("li button")) close();
  });
  dialog.addEventListener("keydown", (event) => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    turn(chosen + step);
    buttons[chosen].focus();
  });
  dialog.addEventListener("wheel", (event) => {
    if (Math.abs(event.deltaY) < 8 || Date.now() - wheelAt < 250) return;
    wheelAt = Date.now();
    turn(chosen + Math.sign(event.deltaY));
  }, { passive: true });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => small.draw());

  place();
  small.start();

  return {
    close,
    /** After the colours change. */
    redraw: () => small.draw(),
    /** Keeps the wheel on the screen that's showing. */
    show(id) {
      chosen = items.findIndex((item) => item.id === id);
      place();
    },
  };
}
