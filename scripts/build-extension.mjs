// Builds the Chrome extension into extension/build, ready for "Load unpacked".
//   npm run build:extension                                  → uses http://localhost:3000
//   ROAM_URL=https://your-site npm run build:extension       → uses your live site
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = new URL("../", import.meta.url);
const from = new URL("extension/src/", root);
const to = new URL("extension/build/", root);
const roam = new URL(process.env.ROAM_URL || "http://localhost:3000");
const local = roam.hostname === "localhost";
if (roam.protocol !== "https:" && !local) throw new Error("ROAM_URL must start with https://");

await rm(to, { recursive: true, force: true });
await mkdir(to, { recursive: true });
const shared = {
  absWorkingDir: fileURLToPath(root),
  bundle: true,
  minify: true,
  target: "chrome121",
  outdir: fileURLToPath(to),
  define: { "process.env.ROAM_URL": JSON.stringify(roam.origin) },
  logLevel: "warning",
};
await build({ ...shared, format: "esm", entryPoints: ["extension/src/panel.js"] });
await build({ ...shared, format: "iife", entryPoints: ["extension/src/page.js", "extension/src/background.js", "extension/src/mic.js"] });

for (const file of ["panel.html", "panel.css", "mic.html", "icon-16.png", "icon-48.png", "icon-128.png"]) await cp(new URL(file, from), new URL(file, to));
await cp(new URL("public/voice/mic-worklet.js", root), new URL("mic-worklet.js", to));

const manifest = JSON.parse(await readFile(new URL("manifest.json", from), "utf8"));
manifest.host_permissions.push(`${roam.origin}/*`);
manifest.externally_connectable = { matches: [`${roam.origin}/*`] };
await writeFile(new URL("manifest.json", to), JSON.stringify(manifest, null, 2));
console.log(`Built extension/build for ${roam.origin}`);
