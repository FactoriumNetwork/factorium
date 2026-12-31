#!/usr/bin/env node
/**
 * Submit Factorium URLs to IndexNow (Bing, Yandex, Seznam, Naver — and Bing
 * powers ChatGPT/Copilot search). The key file lives at /<KEY>.txt and is
 * served from public/.
 *
 *   node tools/indexnow.mjs            # submit the standard URL set
 *   node tools/indexnow.mjs <url> ...  # submit specific URLs
 */
import { readFileSync, readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'factorium.network';
const BASE = `https://${HOST}`;

// The key file is the only public/*.txt whose name is a 32-char hex string.
const keyFile = readdirSync(join(root, 'public')).find((f) => /^[a-f0-9]{32}\.txt$/.test(f));
if (!keyFile) {
  console.error('No IndexNow key file found in public/. Expected a 32-char hex name, e.g. public/abc123....txt');
  process.exit(1);
}
const key = keyFile.replace(/\.txt$/, '');
if (readFileSync(join(root, 'public', keyFile), 'utf8').trim() !== key) {
  console.error(`Key file ${keyFile} must contain exactly the key.`);
  process.exit(1);
}

const snapshotPath = join(root, 'content', 'mcp-check.json');
let snapshotPackageUrls = [];
try {
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  snapshotPackageUrls = (snapshot.packages || []).map((pkg) => `${BASE}/mcp-check/npm/${pkg.slug}`);
} catch (err) {
  console.error(`Could not load ${snapshotPath} to enumerate package check pages: ${err.message}`);
}

let subjectPageUrls = [];
try {
  const res = await fetch(`${BASE}/subjects/index.json`, { headers: { 'User-Agent': 'Factorium-IndexNow/1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const index = await res.json();
  subjectPageUrls = (index.subjects || []).map((s) => s.page).filter((u) => typeof u === 'string');
} catch (err) {
  console.error(`Could not load ${BASE}/subjects/index.json to enumerate subject pages: ${err.message}`);
}

const defaultUrls = [
  `${BASE}/`,
  `${BASE}/llms.txt`,
  `${BASE}/llms-full.txt`,
  `${BASE}/openapi.json`,
  `${BASE}/.well-known/agent.json`,
  `${BASE}/mcp-check`,
  `${BASE}/mcp-check.json`,
  `${BASE}/mcp-check/npm`,
  `${BASE}/mcp-check/index.json`,
  ...snapshotPackageUrls,
  `${BASE}/platform-compat`,
  `${BASE}/platform-compat.json`,
  `${BASE}/subjects`,
  `${BASE}/subjects.json`,
  `${BASE}/subjects/index.json`,
  ...subjectPageUrls,
  `${BASE}/dashboard`,
];
const urlList = process.argv.slice(2).length ? process.argv.slice(2) : defaultUrls;

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({
    host: HOST,
    key,
    keyLocation: `${BASE}/${key}.txt`,
    urlList,
  }),
});

const body = await res.text();
console.log(`IndexNow ${res.status} ${res.statusText}`);
if (body) console.log(body.slice(0, 500));
console.log('submitted:', urlList.join(', '));
process.exit(res.ok ? 0 : 1);
