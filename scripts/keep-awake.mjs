#!/usr/bin/env node
/**
 * Pings the BLADUS backend every 10 minutes so Render's free plan does not put it to sleep.
 *
 * Usage (Node 18 or newer, no install needed):
 *   node scripts/keep-awake.mjs https://<your-service>.onrender.com/api/v1/health
 *   BACKEND_HEALTH_URL=https://... node scripts/keep-awake.mjs
 *   node scripts/keep-awake.mjs <url> --every 10   (minutes, default 10)
 *
 * It only works while this computer is on. For a pinger that always runs, use the
 * GitHub workflow .github/workflows/keep-backend-awake.yml instead.
 * /api/v1/health does not touch the database, so Neon can still pause.
 */

const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith("http")) || process.env.BACKEND_HEALTH_URL;
const everyIndex = args.indexOf("--every");
const minutes = everyIndex >= 0 ? Number(args[everyIndex + 1]) : 10;

if (!url) {
  console.error("Give the health URL: node scripts/keep-awake.mjs https://<your-service>.onrender.com/api/v1/health");
  process.exit(1);
}
if (!Number.isFinite(minutes) || minutes < 1 || minutes > 14) {
  console.error("--every must be between 1 and 14 minutes (Render sleeps after about 15).");
  process.exit(1);
}

async function ping() {
  const started = Date.now();
  const stamp = new Date().toLocaleTimeString();
  try {
    // A sleeping instance can take up to a minute to answer.
    const res = await fetch(url, { signal: AbortSignal.timeout(90_000), headers: { "User-Agent": "bladus-keep-awake" } });
    console.log(`[${stamp}] HTTP ${res.status} in ${Date.now() - started} ms`);
  } catch (error) {
    console.log(`[${stamp}] no answer (${error.name === "TimeoutError" ? "timeout" : error.message})`);
  }
}

console.log(`Pinging ${url} every ${minutes} min. Press Ctrl+C to stop.`);
await ping();
setInterval(ping, minutes * 60_000);
