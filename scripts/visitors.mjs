// Fetches the game's visit lines from Vercel's runtime log and keeps the visitor list on this computer.
//
//   node scripts/visitors.mjs            fetch the last hour, update the files, print the summary
//   node scripts/visitors.mjs --watch    do that every 10 minutes until stopped
//   node scripts/visitors.mjs --report   only print the summary of what is already saved
//
// Vercel's free plan keeps runtime logs for one hour, so it must run more often than that
// (--watch, or a cron job every 30 minutes) or visits in the gap are lost for good.
// Needs the Vercel CLI (`npx vercel`), logged in (`npx vercel login`) and linked (`npx vercel link`).
//
// Writes to data/ (ignored by git): visits.jsonl, every event ever fetched; visitors.json, the list built from them.

import { exec } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { build, eventIn, merge } from './visitor-db.mjs';

const DIR = new URL('../data/', import.meta.url);
const EVENTS = new URL('visits.jsonl', DIR), LIST = new URL('visitors.json', DIR);
const args = process.argv.slice(2);

const saved = () => (existsSync(EVENTS) ? readFileSync(EVENTS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// A fixed command line, run through the shell: on Windows npx is a .cmd script, which Node only starts that way.
const FETCH = 'npx --yes vercel logs --json --environment production --since 1h --limit 10000 --query mmc';

function fetchLogs() {
  return new Promise((resolve, reject) => {
    exec(FETCH, { maxBuffer: 256 * 1024 * 1024 }, (err, out, errText) => (err ? reject(new Error(errText || err.message)) : resolve(out)));
  });
}

function summary(db, now = Date.now()) {
  const day = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
  const back = db.visitors.filter((v) => v.visits > 1);
  console.log(`${db.visitors.length} visitors, ${back.length} returning, ${db.rooms.length} rooms, ${db.online.length} inside now`);
  for (const v of db.visitors.slice(0, 15)) console.log(`  ${v.id}  ${String(v.visits).padStart(3)} visits  ${String(v.minutes).padStart(4)} min  first ${day(v.first)}  last ${day(v.last)}`);
  if (db.visitors.length > 15) console.log(`  … and ${db.visitors.length - 15} more in data/visitors.json`);
  void now;
}

async function once() {
  mkdirSync(DIR, { recursive: true });
  const now = Date.now();
  const fresh = (await fetchLogs()).split('\n').map((l) => eventIn(l, now)).filter(Boolean);
  const known = saved();
  const all = merge(known, fresh);
  for (const e of all.slice(known.length)) appendFileSync(EVENTS, `${JSON.stringify(e)}\n`);
  const db = build(all, now);
  writeFileSync(LIST, JSON.stringify(db, null, 2));
  console.log(`${new Date(now).toLocaleTimeString()}  fetched ${fresh.length} events, ${all.length - known.length} new`);
  summary(db);
}

if (args.includes('--report')) {
  summary(build(saved()));
} else if (args.includes('--watch')) {
  for (;;) {
    try { await once(); } catch (e) { console.error(`fetch failed: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 10 * 60 * 1000));
  }
} else {
  try { await once(); } catch (e) { console.error(`fetch failed: ${e.message}`); process.exit(1); }
}
