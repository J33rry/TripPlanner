import { buildLandDots, toView, viewFor } from "../../lib/globeGeometry.js";

// The dotted globes of the side menu: the big one and the one that opens it.

let land = null;

/** `speed` is degrees a frame; `every` draws one dot in so many, for a small globe. */
export function createGlobe(canvas, { speed = 0.12, every = 1 } = {}) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let lon = 78; // India faces the user first
  let target = null;

  function draw() {
    land ||= buildLandDots();
    const size = canvas.clientWidth;
    if (!size) return;
    const scale = devicePixelRatio || 1;
    if (canvas.width !== Math.round(size * scale)) canvas.width = canvas.height = Math.round(size * scale);
    const context = canvas.getContext("2d");
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, size, size);
    context.fillStyle = getComputedStyle(canvas).color;
    const view = viewFor(18, lon);
    const radius = size / 2 - 3;
    for (let i = 0; i < land.count; i += every) {
      const [x, y, z] = toView(land.x[i], land.y[i], land.z[i], view);
      if (z <= 0) continue;
      context.globalAlpha = 0.25 + 0.75 * z;
      context.beginPath();
      context.arc(size / 2 + x * radius, size / 2 - y * radius, Math.max(0.6, size / 260) * (0.5 + z / 2), 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  function tick() {
    if (target === null) lon += speed;
    else {
      lon += (target - lon) * 0.12;
      if (Math.abs(target - lon) < 0.5) target = null;
    }
    draw();
    frame = requestAnimationFrame(tick);
  }

  return {
    draw,
    start() {
      cancelAnimationFrame(frame);
      if (still.matches) draw();
      else frame = requestAnimationFrame(tick);
    },
    stop: () => cancelAnimationFrame(frame),
    /** A quick turn when the menu moves to another item. */
    spin(steps) {
      target = lon + steps * 50;
    },
  };
}
