import { DESTINATIONS, FLIGHT_ROUTES } from "../../lib/destinations.js";
import { buildArc, buildLandDots, buildSphereDots, cross, normalize, toView, viewFor, worldVector } from "../../lib/globeGeometry.js";

// The globe that stands where the mic button was: the Roam site's globe, which
// turns into its trip-planning orb while Roam has the mic. The motion follows
// components/DestinationGlobe.js, without the page layout, dragging and labels.

const IDLE_SPIN = 3; // degrees a second
const THINKING_SPIN = 9;
const ORB_AXES = [normalize([0.18, 1, 0.12]), normalize([1, 0.3, -0.25]), normalize([-0.55, 0.45, 0.7])];
const ORB_SPEEDS = [1.6, -1.2, 2.05];
const ORB_COLORS = [[214, 190, 255], [170, 118, 255], [246, 236, 255]];
const IDLE_COLOR = [247, 245, 251];
const LEVELS = 6;
const RINGS = [
  { radius: 1.17, inclination: 64, azimuth: -30, precession: 1.2, speed: 0.22, riders: [0.1, 0.58] },
  { radius: 1.25, inclination: 76, azimuth: 38, precession: -0.8, speed: -0.16, riders: [0.36] },
  { radius: 1.11, inclination: 22, azimuth: 60, precession: 1.6, speed: 0.28, riders: [0.82] },
];
const REACH = 1.34; // the canvas is this many globe radii from the middle to its edge

const clamp01 = (t) => Math.min(1, Math.max(0, t));

export function createVoiceGlobe(canvas) {
  const context = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const land = buildLandDots();
  const ocean = buildSphereDots(1400);
  const buckets = Array.from({ length: 3 * LEVELS }, () => []);
  const cities = DESTINATIONS.map((d) => worldVector(d.latitude, d.longitude));
  const flights = FLIGHT_ROUTES.map((route) => buildArc(route.from, route.to, 40));

  let on = false;
  let level = 0; // how loud the mic is, 0 to 1
  let loud = 0; // the same, smoothed
  let orb = 0; // 0 is the globe, 1 the orb
  let orbTime = 0;
  let clock = 0;
  let lon = 22;
  let last = performance.now();

  function path(points, alpha, width, seen) {
    context.lineWidth = width;
    context.strokeStyle = `rgba(186, 140, 255, ${alpha})`;
    context.beginPath();
    let drawing = false;
    for (const point of points) {
      if (seen && !seen(point)) drawing = false;
      else if (drawing) context.lineTo(point[0], point[1]);
      else {
        context.moveTo(point[0], point[1]);
        drawing = true;
      }
    }
    context.stroke();
  }

  function disc(x, y, radius, fill) {
    context.fillStyle = fill;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }

  function glow(x, y, radius, alpha) {
    const halo = context.createRadialGradient(x, y, 0, x, y, radius * 4);
    halo.addColorStop(0, `rgba(196, 150, 255, ${0.55 * alpha})`);
    halo.addColorStop(1, "rgba(196, 150, 255, 0)");
    disc(x, y, radius * 4, halo);
    disc(x, y, radius, `rgba(255, 255, 255, ${alpha})`);
  }

  function collect(dots, view, r, c, base, turns) {
    const dotSize = Math.max(0.6, r * 0.0062);
    for (let i = 0; i < dots.count; i++) {
      let [x, y, z] = toView(dots.x[i], dots.y[i], dots.z[i], view);
      const family = dots.family[i];
      if (orb > 0.001) {
        const { k, cos, sin } = turns[family];
        const dot = k[0] * x + k[1] * y + k[2] * z;
        const rx = x * cos + (k[1] * z - k[2] * y) * sin + k[0] * dot * (1 - cos);
        const ry = y * cos + (k[2] * x - k[0] * z) * sin + k[1] * dot * (1 - cos);
        const rz = z * cos + (k[0] * y - k[1] * x) * sin + k[2] * dot * (1 - cos);
        x += (rx - x) * orb;
        y += (ry - y) * orb;
        z += (rz - z) * orb;
        const ripple = (1 + orb * 0.05 * Math.sin(clock * 3.1 + dots.phase[i])) / (Math.hypot(x, y, z) || 1);
        x *= ripple;
        y *= ripple;
        z *= ripple;
      }
      if (z <= 0.02) continue;
      let alpha = base * (0.16 + 0.84 * z ** 0.7);
      if (orb > 0.001) alpha *= 1 - orb * 0.45 + orb * 0.6 * (0.5 + 0.5 * Math.sin(clock * 4.2 - y * 5 + family * 2.1));
      if (alpha < 0.04) continue;
      buckets[family * LEVELS + Math.min(LEVELS - 1, Math.floor(alpha * LEVELS))].push(c + x * r, c - y * r, dotSize * (0.55 + 0.45 * z) * (1 + orb * 0.3));
    }
  }

  // Dots of one colour and strength are filled together.
  function flush() {
    buckets.forEach((bucket, index) => {
      if (!bucket.length) return;
      const tint = ORB_COLORS[Math.floor(index / LEVELS)];
      const rgb = IDLE_COLOR.map((from, i) => Math.round(from + (tint[i] - from) * orb)).join(",");
      context.fillStyle = `rgba(${rgb}, ${((index % LEVELS) + 0.5) / LEVELS})`;
      context.beginPath();
      for (let i = 0; i < bucket.length; i += 3) {
        context.moveTo(bucket[i] + bucket[i + 2], bucket[i + 1]);
        context.arc(bucket[i], bucket[i + 1], bucket[i + 2], 0, Math.PI * 2);
      }
      context.fill();
      bucket.length = 0;
    });
  }

  function draw() {
    const size = canvas.clientWidth;
    if (!size) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(size * scale)) canvas.width = canvas.height = Math.round(size * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, size, size);

    const c = size / 2;
    const r = (c / REACH) * (1 + orb * 0.035 * Math.sin(clock * 2.4) + loud * 0.05);
    const view = viewFor(18, lon);
    const turns = ORB_AXES.map((k, i) => ({ k, cos: Math.cos(orbTime * ORB_SPEEDS[i]), sin: Math.sin(orbTime * ORB_SPEEDS[i]) }));
    const project = ([x, y, z]) => [c + x * r, c - y * r, z];
    // In front of the globe, or lifted past its edge.
    const seen = ([x, y, z]) => z > 0 || Math.hypot(x - c, y - c) > r;

    const halo = context.createRadialGradient(c, c, r * 0.9, c, c, c);
    halo.addColorStop(0, `rgba(160, 110, 245, ${Math.min(0.9, 0.22 + orb * (0.26 + 0.12 * Math.sin(clock * 3)) + loud * 0.4)})`);
    halo.addColorStop(1, "rgba(160, 110, 245, 0)");
    disc(c, c, c, halo);

    const boost = 1 + orb * 3;
    const rings = RINGS.map((ring) => {
      const inclination = (ring.inclination * Math.PI) / 180;
      const azimuth = ((ring.azimuth + ring.precession * clock * boost) * Math.PI) / 180;
      const n = [Math.sin(inclination) * Math.cos(azimuth), Math.cos(inclination), Math.sin(inclination) * Math.sin(azimuth)];
      const u = normalize(cross(n, [0, 0, 1]));
      const v = cross(n, u);
      const at = (turn) => project([0, 1, 2].map((i) => (u[i] * Math.cos(turn * Math.PI * 2) + v[i] * Math.sin(turn * Math.PI * 2)) * ring.radius));
      return {
        points: Array.from({ length: 91 }, (_, i) => at(i / 90)),
        riders: ring.riders.map((offset) => at(offset + clock * ring.speed * boost)),
      };
    });
    // Flight paths step aside while the globe is an orb, as on the site.
    const flying = (1 - orb) ** 2;
    const routes = flying > 0.01 ? flights.map((flight) => flight.map(([x, y, z]) => project(toView(x, y, z, view)))) : [];

    rings.forEach(({ points }) => path(points, 0.42 + orb * 0.3, 1));
    routes.forEach((points) => path(points, 0.3 * flying, 1));

    const body = context.createRadialGradient(c - r * 0.35, c - r * 0.42, r * 0.05, c, c, r * 1.05);
    body.addColorStop(0, "#47464d");
    body.addColorStop(0.5, "#1d1d22");
    body.addColorStop(1, "#0b0b0e");
    disc(c, c, r, body);

    if (orb > 0.001) {
      context.globalCompositeOperation = "lighter";
      const core = context.createRadialGradient(c, c, 0, c, c, r);
      core.addColorStop(0, `rgba(150, 95, 240, ${orb * clamp01(0.34 * (0.75 + 0.25 * Math.sin(clock * 2.6)) + loud * 0.3)})`);
      core.addColorStop(0.7, `rgba(120, 70, 210, ${0.12 * orb})`);
      core.addColorStop(1, "rgba(120, 70, 210, 0)");
      disc(c, c, r, core);
      context.globalCompositeOperation = "source-over";
    }

    collect(land, view, r, c, 1, turns);
    if (orb > 0.02) collect(ocean, view, r, c, orb * 0.75, turns);
    flush();

    const rim = context.createRadialGradient(c, c, r * 0.82, c, c, r);
    rim.addColorStop(0, "rgba(255, 255, 255, 0)");
    rim.addColorStop(1, `rgba(225, 205, 255, ${0.1 + orb * 0.12})`);
    disc(c, c, r, rim);

    rings.forEach(({ points, riders }) => {
      path(points, 0.55 + orb * 0.3, 1.1, seen);
      riders.filter(seen).forEach(([x, y]) => glow(x, y, 1.6, 1));
    });
    if (flying > 0.01) {
      context.setLineDash([3, 4]);
      context.lineDashOffset = -clock * 8;
      routes.forEach((points) => path(points, 0.75 * flying, 1.1, seen));
      context.setLineDash([]);
      for (const [wx, wy, wz] of cities) {
        const [x, y, z] = project(toView(wx, wy, wz, view));
        if (z > 0.12) glow(x, y, 1.6, flying * Math.min(1, (z - 0.12) / 0.15));
      }
    }
  }

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    // With reduced motion the globe only changes into the orb's colours; nothing turns.
    if (still.matches) orb = on ? 1 : 0;
    else {
      clock += dt;
      orb += ((on ? 1 : 0) - orb) * (1 - Math.exp(-dt * (on ? 2.2 : 3)));
      if (Math.abs(orb - (on ? 1 : 0)) < 0.002) orb = on ? 1 : 0;
      loud += ((on ? level : 0) - loud) * (1 - Math.exp(-dt * 12));
      if (orb > 0.001) orbTime += dt * (0.4 + orb + loud);
      lon += (on ? THINKING_SPIN : IDLE_SPIN) * dt;
    }
    draw();
  }
  requestAnimationFrame(tick);

  return {
    /** Whether Roam has the mic. */
    listen(value) {
      on = value;
    },
    level(value) {
      level = value;
    },
  };
}
