// Copies the MapLibre map worker into public/ so the site serves it as-is from its own address.
// The bundler cannot ship it: its minifier breaks the worker, and MapLibre 6 cannot find the
// worker next to a renamed bundle. Runs before `npm run dev` and `npm run build`.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const source = join(dirname(require.resolve("maplibre-gl/package.json")), "dist", "maplibre-gl-worker.mjs");
const target = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "vendor", "maplibre-gl-worker.mjs");

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log("MapLibre worker copied to public/vendor/maplibre-gl-worker.mjs");
