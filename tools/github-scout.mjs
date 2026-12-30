#!/usr/bin/env node
/**
 * GitHub scout — read-only discovery of repos where Factorium is a natural fit.
 *
 * Best-fit signal: a TypeScript/JavaScript repo whose CI already runs a
 * dependency audit (`npm audit` / `pnpm audit`). Those maintainers already pay
 * the recompute cost Factorium removes, so publishing their audit result
 * (signed, timestamped, reusable) is a genuine improvement, not a cold pitch.
 *
 * Loop-breaking (added 2026-12-14 after the pool repeated weekly):
 *   - Multiple rotating search angles: one dependency-audit workflow angle
 *     (npm/pnpm audit), two workflow angles from a pool (SBOM generation,
 *     cosign/Sigstore signing, SLSA/in-toto provenance, osv-scanner), and two
 *     topic searches from a pool (MCP, AI agents, supply-chain, SBOM, devsecops,
 *     security tools, dependency management).
 *   - A rotating star band by ISO week, so different popularity tiers surface
 *     on different weeks.
 *   - Recently pushed repos only for the topic searches (last 45 days), which
 *     is where genuinely new projects appear.
 *   - Hard skips by name: already-swung repos (tools/swings.json) and
 *     lead-validated rejects (tools/scout-exclusions.json) are never
 *     re-suggested. The report states how many were skipped.
 *   - Freshness bonus for repos created in the last 180 days.
 *   - Optional localized README probe (--locales=pt-BR) with a capped number
 *     of lookups and yield reported separately. It never translates outreach;
 *     proposals still use the repository's own language and the same rubric.
 *
 * SAFETY: this script never comments, forks, or opens PRs. It ranks candidates
 * and drafts the suggested first step into the weekly report. Choosing and
 * filing are the lead agent's job, at most three per week; the owner is told
 * about every filing in the report and can veto any, but is never asked to
 * pick candidates.
 *
 * Auth: GITHUB_TOKEN if set (weekly workflow provides one); otherwise the
 * unauthenticated search API limits apply.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const GH = 'https://api.github.com';
const here = dirname(fileURLToPath(import.meta.url));
const LIMIT = Math.min(Number(process.argv.find((a) => a.startsWith('--limit='))?.slice(8)) || 10, 25);
const MIN_STARS = Number(process.argv.find((a) => a.startsWith('--min-stars='))?.slice(12)) || 100;
// Optional read-only discovery pilot. These terms find repositories that
// describe relevant work in another language; they never trigger translated
// outreach or alter the validation rubric.
const LOCALE_TERMS = {
  // Require both a dependency concept and an audit/vulnerability concept.
  // Broad single words like "segurança" mostly surface unrelated privacy or
  // product copy and flood the ranking with poor audit fits.
  'pt-BR': ['dependências auditoria', 'dependências vulnerabilidades'],
};
const LOCALE_WATCHLIST_LIMIT = 2;
const LOCALES = (process.argv.find((a) => a.startsWith('--locales='))?.slice(10) || '')
  .split(',').map((s) => s.trim()).filter((s) => LOCALE_TERMS[s]);

function loadSkipSet() {
  const skip = new Map();
  const add = (repo, reason) => { if (repo) skip.set(repo.toLowerCase(), reason); };
  try {
    for (const s of JSON.parse(readFileSync(join(here, 'swings.json'), 'utf8'))) add(s.repo, 'already swung');
  } catch {}
  try {
    const exPath = join(here, 'scout-exclusions.json');
    if (existsSync(exPath)) for (const e of JSON.parse(readFileSync(exPath, 'utf8')).exclude || []) add(e.repo, e.reason);
  } catch {}
  return skip;
}

function isoWeekNumber(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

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
  s += Math.min(40, Math.round(Math.log10(stars + 1) * 10));
  const pushedDays = Math.max(0, (Date.now() - new Date(repo.pushed_at).getTime()) / 86400000);
  s += pushedDays <= 7 ? 25 : pushedDays <= 30 ? 15 : pushedDays <= 90 ? 5 : -20;
  if (repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION') s += 10;
  if ((repo.topics || []).some((t) => /agent|ai|mcp|llm|bot/i.test(t))) s += 15;
  if ((repo.topics || []).some((t) => /supply.?chain|sbom|sigstore|slsa|provenance|attestation|devsecops|security/i.test(t))) s += 12;
  if (/sbom|provenance|signed|supply chain|attestation/i.test(repo.description || '')) s += 6;
  const ageDays = (Date.now() - new Date(repo.created_at).getTime()) / 86400000;
  if (ageDays <= 180) s += 15; // genuinely new repos: where this week's growth is
  if (stars < MIN_STARS) s -= 30;
  return s;
}

async function main() {
  const skip = loadSkipSet();
  const skippedNames = [];
  const since = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
  const week = isoWeekNumber();
  const bands = [[100, 1000], [500, 5000], [100, 10000]];
  const band = bands[week % bands.length];

  // Rotate the angles so each week looks somewhere new, while keeping one
  // dependency-audit angle in every run. Provenance, signing, and dependency-
  // review repos already value reusable records or dependency risk gates, so
  // they are the next-best fits after an audit already in CI.
  // Surveyed 2026-12-22: CycloneDX/Syft workflow searches returned no JS/TS
  // repos in the top 100, and SLSA/attestation code searches were mostly
  // Python/Rust/Go, so those angles stay in the pool at low rotation rather
  // than every week.
  const auditAngles = [
    { q: '"npm audit" path:.github/workflows', label: 'npm audit' },
    { q: '"pnpm audit" path:.github/workflows', label: 'pnpm audit' },
    { q: '"yarn npm audit" path:.github/workflows', label: 'yarn npm audit' },
    { q: '"osv-scanner" path:.github/workflows', label: 'osv-scanner' },
  ];
  const otherCodeAngles = [
    { q: '"dependency-review-action" path:.github/workflows', label: 'dependency-review-action' },
    { q: '"attest-build-provenance" path:.github/workflows', label: 'attest-build-provenance' },
    { q: '"cosign" path:.github/workflows', label: 'cosign signing' },
    { q: '"sigstore" path:.github/workflows', label: 'Sigstore' },
    { q: '"slsa" path:.github/workflows', label: 'SLSA provenance' },
    { q: '"in-toto" path:.github/workflows', label: 'in-toto attestations' },
    { q: '"cyclonedx" path:.github/workflows', label: 'CycloneDX SBOM' },
    { q: '"syft" path:.github/workflows', label: 'Syft SBOM' },
  ];
  const topicAngles = ['mcp', 'ai-agent', 'supply-chain', 'sbom', 'devsecops', 'security-tools', 'dependency-management', 'mcp-server'];
  const pick = (arr, n, offset) => Array.from({ length: n }, (_, i) => arr[(offset + i) % arr.length]);
  const codeAngles = [auditAngles[week % auditAngles.length], ...pick(otherCodeAngles, 2, week)];
  const topics = pick(topicAngles, 2, week * 3);
  const angleLabels = [...codeAngles.map((a) => a.label), ...topics.map((t) => `topic:${t}`)];

  const queries = [
    ...codeAngles.map((a) => `search/code?q=${encodeURIComponent(a.q)}&per_page=30`),
    ...topics.map((t) => `search/repositories?q=${encodeURIComponent(`topic:${t} language:TypeScript stars:${band[0]}..${band[1]} pushed:>=${since}`)}&sort=stars&order=desc&per_page=30`),
  ];

  const names = [];
  const seen = new Set();
  const errors = [];
  for (const q of queries) {
    try {
      const r = await gh(`/${q}`);
      for (const item of r.items || []) {
        const full = item.repository?.full_name || item.full_name;
        if (!full) continue;
        const key = full.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        if (skip.has(key)) { skippedNames.push(`${full} (${skip.get(key)})`); continue; }
        names.push(full);
      }
    } catch (e) { errors.push(e.message); }
  }

  const candidates = [];
  let attempts = 0;
  for (const fullName of names) {
    if (candidates.length >= LIMIT || attempts >= 45) break;
    attempts++;
    try {
      const repo = await gh(`/repos/${fullName}`);
      if (repo.archived || repo.disabled) continue;
      if ((repo.stargazers_count || 0) < MIN_STARS) continue;
      if ((repo.language || '') !== 'TypeScript' && (repo.language || '') !== 'JavaScript') continue;
      candidates.push({ repo, points: score(repo) });
    } catch { /* skip inaccessible repos */ }
  }

  // Localized README discovery is deliberately separate from the main English
  // query rotation. It uses a small, capped probe so it cannot crowd out the
  // established candidates, and its yield is reported transparently.
  const localeStats = [];
  const localeCandidates = [];
  const regularNames = new Set(names.map((n) => n.toLowerCase()));
  let localeAttempts = 0;
  for (const locale of LOCALES) {
    const stats = { locale, queries: 0, hits: 0, newHits: 0, skipped: 0, accepted: 0, surfaced: 0, errors: 0 };
    localeStats.push(stats);
    const localeSeen = new Set();
    const localeNames = [];
    for (const term of LOCALE_TERMS[locale]) {
      for (const language of ['TypeScript', 'JavaScript']) {
        stats.queries++;
        const q = `language:${language} stars:${band[0]}..${band[1]} pushed:>=${since} ${term} in:readme`;
        try {
          const r = await gh(`/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=20`);
          for (const item of r.items || []) {
            stats.hits++;
            const key = String(item.full_name || '').toLowerCase();
            if (!key || localeSeen.has(key)) continue;
            localeSeen.add(key);
            if (skip.has(key)) { stats.skipped++; continue; }
            if (regularNames.has(key)) continue;
            stats.newHits++;
            localeNames.push({ fullName: item.full_name, locale });
          }
        } catch (e) {
          stats.errors++;
          errors.push(e.message);
        }
      }
    }
    for (const { fullName, locale: source } of localeNames) {
      if (localeAttempts >= 12) break;
      localeAttempts++;
      try {
        const repo = await gh(`/repos/${fullName}`);
        if (repo.archived || repo.disabled) continue;
        if ((repo.stargazers_count || 0) < MIN_STARS) continue;
        if ((repo.language || '') !== 'TypeScript' && (repo.language || '') !== 'JavaScript') continue;
        if (candidates.some((c) => c.repo.full_name.toLowerCase() === fullName.toLowerCase())) continue;
        stats.accepted++;
        localeCandidates.push({ repo, points: score(repo), localized: source });
      } catch { /* skip inaccessible repo */ }
    }
  }

  candidates.sort((a, b) => b.points - a.points);
  localeCandidates.sort((a, b) => b.points - a.points);
  const localizedWatchlist = [];
  for (const stats of localeStats) {
    const shown = localeCandidates.filter((c) => c.localized === stats.locale).slice(0, LOCALE_WATCHLIST_LIMIT);
    stats.surfaced = shown.length;
    localizedWatchlist.push(...shown);
  }

  const fresh = candidates.filter((c) => (Date.now() - new Date(c.repo.created_at).getTime()) / 86400000 <= 180);
  const lines = [];
  lines.push('## GitHub scout (read-only — no contact made)');
  lines.push('');
  lines.push(`Loop breaker: this run rotated search angles (${angleLabels.join(', ')}; star band ${band[0]}-${band[1]}, pushed since ${since}) and skipped ${skippedNames.length} repo(s) already swung or rejected by name, so this is not last week's list repeated. ${fresh.length} candidate(s) are under 180 days old.`);
  if (localeStats.length) {
    const summary = localeStats.map((s) => `${s.locale}: ${s.queries} README queries, ${s.hits} raw hits, ${s.newHits} new to this run, ${s.skipped} skipped by name, ${s.accepted} accepted JS/TS repos with at least ${MIN_STARS} stars, ${s.surfaced} in the separate watchlist${s.errors ? `, ${s.errors} query errors` : ''}`).join('; ');
    lines.push(`Localized discovery pilot (read-only; no translated outreach; separate from ranked candidates): ${summary}.`);
  }
  if (errors.length) lines.push(`Search errors this run: ${errors.join('; ')}`);
  lines.push('');
  lines.push('Repos whose CI already runs a dependency audit are the first fit: they pay the recompute');
  lines.push('cost today, and a signed reusable audit is a strict improvement. Repos that generate an SBOM');
  lines.push('or sign build artifacts are the next fit: they already value reusable, verifiable records.');
  lines.push('Nothing below has been contacted. The scout only proposes; the lead agent decides.');
  lines.push('');
  if (!candidates.length) lines.push('- No candidate repos found this run (search limits, or none matched after skips).');
  for (const { repo, points } of candidates.slice(0, LIMIT)) {
    const pushed = String(repo.pushed_at || '').slice(0, 10);
    const ageDays = Math.round((Date.now() - new Date(repo.created_at).getTime()) / 86400000);
    const freshTag = ageDays <= 180 ? `, new repo (${ageDays}d old)` : '';
    lines.push(`- **${repo.full_name}** (★${repo.stargazers_count}, pushed ${pushed}${freshTag}, score ${points})`);
    lines.push(`  ${repo.description || 'No description.'}`);
    lines.push(`  What filing would mean: one small workflow file in their repo that publishes their dependency`);
    lines.push(`  audit as a signed, reusable record. Free to them, no access granted either way, and deleting`);
    lines.push(`  the file removes it. Command: \`factorium publish --from-package-json\`.`);
  }
  if (localizedWatchlist.length) {
    lines.push('');
    lines.push('### Localized discovery watchlist');
    lines.push('');
    lines.push('Read-only leads from non-English README searches. They are separate from the ranked candidates and are not sent to automatic validation or contacted. A lead agent must manually validate and approve one before it can use a scouting slot.');
    lines.push('');
    for (const { repo, points, localized } of localizedWatchlist) {
      const pushed = String(repo.pushed_at || '').slice(0, 10);
      lines.push(`- **${repo.full_name}** (★${repo.stargazers_count}, pushed ${pushed}, ${localized} README match, scout score ${points})`);
      lines.push(`  ${repo.description || 'No description.'}`);
    }
  }
  if (skippedNames.length) {
    lines.push('');
    lines.push(`Skipped by name: ${skippedNames.join('; ')}.`);
  }
  lines.push('');
  lines.push('Who decides: the lead agent, not the owner. The scout never contacts anyone. Each week the lead');
  lines.push('validates the top three, supports at most three, prepares one fork per supported repo, and files it');
  lines.push('with a disclosure line. The owner sees every filing in this report and can veto any, but is not asked');
  lines.push('to pick candidates. One thoughtful, disclosed PR beats fifty automated comments.');
  lines.push('');

  const md = lines.join('\n');
  if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, md);
  if (process.env.CANDIDATES_FILE) {
    writeFileSync(process.env.CANDIDATES_FILE, JSON.stringify(
      candidates.slice(0, LIMIT).map(({ repo, points, localized }) => ({
        repo: repo.full_name, url: repo.html_url, stars: repo.stargazers_count,
        pushedAt: repo.pushed_at, createdAt: repo.created_at, license: repo.license?.spdx_id || null,
        description: repo.description || '', scoutScore: points, localizedFrom: localized || null,
      })), null, 2));
  }
  console.log(md);
}

main().catch((e) => { console.error(`[scout] ERROR: ${e.message}`); process.exitCode = 1; });
