#!/usr/bin/env node
/**
 * GitHub scout — read-only discovery of repos where Factorium is a natural fit.
 *
 * Best-fit signal: a TypeScript/JavaScript repo whose CI already runs
 * `npm audit`. Those maintainers already pay the compute cost Factorium
 * removes, so publishing their audit result (signed, timestamped, reusable)
 * is a genuine improvement, not a cold pitch.
 *
 * SAFETY: this script never comments, forks, or opens PRs. It ranks candidates
 * and drafts the suggested first step into the weekly report. Any outbound
 * contact is a separate, human-approved action (see --draft-outreach notes in
 * the report). Mass automated commenting would be treated as spam by GitHub
 * and by maintainers.
 *
 * Auth: GITHUB_TOKEN if set (weekly workflow provides one); otherwise the
 * unauthenticated search API limits apply.
 */
import { appendFileSync } from 'fs';

const GH = 'https://api.github.com';
const LIMIT = Math.min(Number(process.argv.find((a) => a.startsWith('--limit='))?.slice(8)) || 10, 25);
const MIN_STARS = Number(process.argv.find((a) => a.startsWith('--min-stars='))?.slice(12)) || 100;

async function gh(path) {
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'factorium-github-scout',
  };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`${GH}${path}`, { headers });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`GitHub API ${path} -> HTTP ${res.status}: ${json?.message || text.slice(0, 200)}`);
  return json;
}

function score(repo) {
  let s = 0;
  const stars = repo.stargazers_count || 0;
  s += Math.min(40, Math.round(Math.log10(stars + 1) * 10)); // visibility, capped
  const pushedDays = Math.max(0, (Date.now() - new Date(repo.pushed_at).getTime()) / 86400000);
  s += pushedDays <= 7 ? 25 : pushedDays <= 30 ? 15 : pushedDays <= 90 ? 5 : -20; // active repos respond
  if (repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION') s += 10;
  if ((repo.topics || []).some((t) => /agent|ai|mcp|llm|bot/i.test(t))) s += 15;
  if (stars < MIN_STARS) s -= 30;
  return s;
}

async function main() {
  const lines = [];
  lines.push('## GitHub scout (read-only — no contact made)');
  lines.push('');
  lines.push('Repos whose CI already runs `npm audit` are the natural first fits: they pay the');
  lines.push('recompute cost today, and a signed reusable audit is a strict improvement.');
  lines.push('Nothing below has been contacted. Outreach, if any, is a separate approved step.');
  lines.push('');

  // Code search: workflow files that run npm audit.
  const q = encodeURIComponent('"npm audit" path:.github/workflows');
  let codeHits = [];
  try {
    const r = await gh(`/search/code?q=${q}&per_page=50`);
    codeHits = r.items || [];
  } catch (e) {
    lines.push(`- code search failed: ${e.message}`);
  }

  const repoNames = [...new Set(codeHits.map((i) => i.repository?.full_name).filter(Boolean))];
  const candidates = [];
  for (const fullName of repoNames.slice(0, 30)) {
    try {
      const repo = await gh(`/repos/${fullName}`);
      if (repo.archived || repo.disabled) continue;
      if ((repo.stargazers_count || 0) < MIN_STARS) continue;
      if ((repo.language || '') !== 'TypeScript' && (repo.language || '') !== 'JavaScript') continue;
      candidates.push({ repo, points: score(repo) });
    } catch { /* skip inaccessible repos */ }
    if (candidates.length >= LIMIT) break;
  }
  candidates.sort((a, b) => b.points - a.points);

  if (!candidates.length) {
    lines.push('- No candidate repos found this run (search limits, or none matched).');
  }
  for (const { repo, points } of candidates.slice(0, LIMIT)) {
    const pushed = String(repo.pushed_at || '').slice(0, 10);
    lines.push(`- **${repo.full_name}** (★${repo.stargazers_count}, pushed ${pushed}, score ${points})`);
    lines.push(`  ${repo.description || 'No description.'}`);
    lines.push(`  Suggested first step (draft, not sent): offer a weekly CI step that publishes the`);
    lines.push(`  audit they already run as a signed Factorium attestation: \`factorium publish --from-package-json\`.`);
  }
  lines.push('');
  lines.push('Approval gate: to contact any repo above, a human picks the specific repo(s) first.');
  lines.push('One thoughtful, disclosed PR beats fifty automated comments — and cannot get the account flagged.');
  lines.push('');

  const md = lines.join('\n');
  if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, md);
  if (process.env.CANDIDATES_FILE) {
    const { writeFileSync } = await import('fs');
    const ranked = [...candidates].sort((a, b) => b.points - a.points);
    writeFileSync(process.env.CANDIDATES_FILE, JSON.stringify(
      ranked.slice(0, LIMIT).map(({ repo, points }) => ({
        repo: repo.full_name, url: repo.html_url, stars: repo.stargazers_count,
        pushedAt: repo.pushed_at, license: repo.license?.spdx_id || null,
        description: repo.description || '', scoutScore: points,
      })), null, 2));
  }
  console.log(md);
}

main().catch((e) => { console.error(`[scout] ERROR: ${e.message}`); process.exitCode = 1; });
