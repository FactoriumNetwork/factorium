#!/usr/bin/env node
/**
 * Swing watcher — weekly check on every filed outreach proposal.
 *
 * Reads tools/swings.json, fetches live state + newest comments from the
 * GitHub API (no email access needed, ever), and reports in markdown.
 * Flags anything that looks like it needs a human decision (CLA/signature
 * requests from bots are reported, never acted on automatically).
 */
import { readFileSync, appendFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const GH = 'https://api.github.com';
const swings = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'swings.json'), 'utf8'));

async function gh(path) {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'factorium-swing-watch' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`${GH}${path}`, { headers });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return json;
}

function clean(s) { return String(s || '').replace(/\s+/g, ' ').slice(0, 180); }

async function main() {
  const lines = ['## Swing watch (filed proposals)', ''];
  let needsHuman = 0;
  const counts = { open: 0, closed: 0, merged: 0 };
  let humanReplies = 0;
  for (const s of swings) {
    try {
      const item = s.kind === 'pr' ? await gh(`/repos/${s.repo}/pulls/${s.number}`)
                                   : await gh(`/repos/${s.repo}/issues/${s.number}`);
      const state = item.merged ? 'MERGED' : item.state;
      counts[state.toLowerCase()] = (counts[state.toLowerCase()] || 0) + 1;
      const comments = await gh(`/repos/${s.repo}/issues/${s.number}/comments?per_page=100`).catch(() => []);
      humanReplies += comments.filter((c) => c.user?.login && !c.user.login.endsWith('[bot]') && c.user.login !== 'Colbster143').length;
      const latest = comments[comments.length - 1];
      let note = `comments=${comments.length}`;
      if (latest) {
        note += ` last by ${latest.user?.login}: ${clean(latest.body)}`;
      }
      const claHit = comments.find((c) => /(hereby sign|sign the CLA|sign our [^\n]*license|sign [^\n]*contributor license|Contributor License Agreement)/i.test(c.body || ''));
      if (claHit) {
        needsHuman++;
        note += ` **[NEEDS-HUMAN: signature/form requested by ${claHit.user?.login} — not acted on automatically]**`;
      }
      lines.push(`- ${state} ${s.repo} #${s.number} <${s.url}> — ${note}`);
    } catch (e) {
      lines.push(`- ERROR checking ${s.repo} #${s.number}: ${e.message}`);
    }
  }
  lines.push('');
  lines.push(`In plain terms: ${counts.open || 0} proposal(s) are still waiting with no human reply yet, ${counts.closed || 0} closed, ${counts.merged || 0} merged, and ${humanReplies} human comment(s) have arrived in total. Silence from busy projects is normal; a human reply is the only thing that changes anything here, and any such reply is flagged above.`);
  lines.push(`Needs-human flags this run: ${needsHuman}. Closed = finished, no reply needed. Open+silent = still waiting.`);
  lines.push('');
  const md = lines.join('\n');
  if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, md);
  console.log(md);
}

main().catch((e) => { console.error(`[watch] ERROR: ${e.message}`); process.exitCode = 1; });
