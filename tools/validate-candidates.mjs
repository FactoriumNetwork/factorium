#!/usr/bin/env node
/**
 * Candidate validation — the lead-agent gate between the scout and any fork.
 *
 * The scout proposes; this script inspects each candidate repo directly
 * (activity, license, lockfile, CI audit step, dependency count) and applies
 * a fixed rubric producing SUPPORT / HOLD / REJECT with reasons. A verdict of
 * SUPPORT means "worth preparing one scoped fork branch". Contact remains the
 * lead agent's decision, at most three per week, with the owner free to veto
 * any filing; the owner is never asked to pick candidates.
 *
 * Usage:
 *   node tools/validate-candidates.mjs --from-json candidates.json [--limit 3]
 *   node tools/validate-candidates.mjs owner/repo [owner/repo ...]
 *
 * Auth: GITHUB_TOKEN if set.
 */
import { readFileSync, appendFileSync } from 'fs';

const GH = 'https://api.github.com';
const args = process.argv.slice(2);
const fromJsonIdx = args.indexOf('--from-json');
const limitIdx = args.indexOf('--limit');
const LIMIT = limitIdx >= 0 ? Number(args[limitIdx + 1]) || 3 : 3;

let inputs = [];
if (fromJsonIdx >= 0) {
  const list = JSON.parse(readFileSync(args[fromJsonIdx + 1], 'utf8'));
  inputs = list.slice(0, LIMIT).map((c) => c.repo);
} else {
  inputs = args.filter((a) => !a.startsWith('--'));
}

async function gh(path, raw = false) {
  const headers = {
    accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
    'user-agent': 'factorium-candidate-validation',
  };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`${GH}${path}`, { headers });
  if (res.status === 404) return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`GitHub API ${path} -> HTTP ${res.status}`);
  return raw ? text : JSON.parse(text);
}

async function inspect(fullName) {
  const repo = await gh(`/repos/${fullName}`);
  if (!repo) return { repo: fullName, verdict: 'REJECT', reasons: ['not found / inaccessible'] };

  const findings = [];
  const reasons = [];
  let score = 0;

  if (repo.archived) reasons.push('archived');
  if (repo.disabled) reasons.push('disabled repo');
  findings.push(`stars=${repo.stargazers_count} pushed=${String(repo.pushed_at).slice(0, 10)} license=${repo.license?.spdx_id || 'none'} defaultBranch=${repo.default_branch}`);

  const pushedDays = (Date.now() - new Date(repo.pushed_at).getTime()) / 86400000;
  if (pushedDays <= 30) { score += 2; findings.push(`active (${Math.round(pushedDays)}d since push)`); }
  else if (pushedDays <= 90) { score += 1; findings.push(`recent-ish (${Math.round(pushedDays)}d)`); }
  else reasons.push(`stale (${Math.round(pushedDays)}d since push)`);

  const permissive = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MIT-0'];
  if (permissive.includes(repo.license?.spdx_id)) { score += 1; findings.push('permissive license'); }
  else findings.push(`license ${repo.license?.spdx_id || 'unknown'} — check before any fork PR`);

  // Lockfile + package.json deps (any ecosystem lockfile counts)
  let hasLockfile = false;
  for (const lf of ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']) {
    if (await gh(`/repos/${fullName}/contents/${lf}?ref=${repo.default_branch}`)) { hasLockfile = true; findings.push(`${lf} present`); break; }
  }
  if (hasLockfile) score += 2; else reasons.push('no lockfile (npm/yarn/pnpm) on default branch');

  let depCount = 0;
  try {
    const pkgRaw = await gh(`/repos/${fullName}/contents/package.json?ref=${repo.default_branch}`, true);
    if (pkgRaw) {
      const pkg = JSON.parse(pkgRaw);
      depCount = Object.keys(pkg.dependencies || {}).length;
      findings.push(`direct dependencies=${depCount}`);
      if (depCount >= 5) score += 1;
    }
  } catch { findings.push('package.json unreadable'); }
  if (depCount === 0) reasons.push('root package.json has no readable direct production dependencies; root publisher would produce an empty audit');

  // Policy: some repos refuse workflow changes from forks (OmniRoute, 2026-12-18).
  let forkWorkflowBan = false;
  for (const p of ['CONTRIBUTING.md', '.github/CONTRIBUTING.md', 'docs/CONTRIBUTING.md']) {
    const raw = await gh(`/repos/${fullName}/contents/${p}?ref=${repo.default_branch}`, true).catch(() => null);
    if (!raw) continue;
    if (/(from forks?|fork prs?|pull requests? from forks?)[^.]{0,160}(workflows?|\.github)|(workflows?|\.github)[^.]{0,160}(from forks?|fork prs?)/i.test(raw)) {
      forkWorkflowBan = true;
      findings.push(`${p} refuses workflow changes from forks`);
      break;
    }
  }
  if (forkWorkflowBan) reasons.push('repo policy refuses .github/workflows changes from forks');

  // CI already runs a dependency audit, produces SBOM/signing/provenance
  // output, or gates dependency risk with dependency-review-action.
  let auditsInCi = false;
  let provenanceInCi = false;
  let depReviewInCi = false;
  try {
    const wf = await gh(`/repos/${fullName}/contents/.github/workflows?ref=${repo.default_branch}`);
    if (Array.isArray(wf)) {
      for (const f of wf.filter((x) => /\.ya?ml$/.test(x.name)).slice(0, 10)) {
        const raw = await gh(`/repos/${fullName}/contents/.github/workflows/${f.name}?ref=${repo.default_branch}`, true);
        if (!raw) continue;
        if (/npm\s+audit|pnpm\s+audit|yarn\s+(npm\s+)?audit|audit\s+.*--audit-level|bun\s+audit|osv-scanner|snyk|socketdev/i.test(raw)) auditsInCi = true;
        if (/cyclonedx|syft|sbom|cosign|sigstore|slsa|in-toto|attest-build-provenance|attestations:\s*write|\bprovenance\b/i.test(raw)) provenanceInCi = true;
        if (/dependency-review-action|dependency-review/i.test(raw)) depReviewInCi = true;
        if (auditsInCi && provenanceInCi && depReviewInCi) break;
      }
      if (auditsInCi) findings.push('CI already runs a dependency audit');
      if (provenanceInCi) findings.push('CI already produces or signs SBOM/provenance output');
      if (depReviewInCi) findings.push('CI runs dependency-review-action on pull requests');
      if (!auditsInCi && !provenanceInCi && !depReviewInCi) findings.push('no audit, SBOM/signing, or dependency-review step found in CI workflows');
    }
  } catch { findings.push('no readable .github/workflows'); }
  if (auditsInCi) score += 3; else if (provenanceInCi) score += 2; else if (depReviewInCi) score += 1;

  let verdict = 'HOLD';
  if (reasons.some((r) => r.startsWith('archived') || r.startsWith('disabled') || r.startsWith('stale') || r.startsWith('no lockfile') || r.startsWith('repo policy refuses'))) verdict = 'REJECT';
  else if (depCount === 0) verdict = 'HOLD';
  else if (score >= 6 && (auditsInCi || provenanceInCi || depReviewInCi)) verdict = 'SUPPORT';
  else if (score >= 4) verdict = 'HOLD';

  return { repo: fullName, url: repo.html_url, verdict, score, findings, reasons };
}

async function main() {
  if (!inputs.length) throw new Error('No candidates: pass owner/repo args or --from-json <file>.');
  const lines = ['## Candidate validation (lead-agent gate)', ''];
  lines.push('Rubric: dependency audit already in CI (+3), SBOM/signing/provenance step including attest-build-provenance');
  lines.push('and npm --provenance (+2), dependency-review-action (+1), lockfile (+2), active <30d (+2),');
  lines.push('permissive license (+1), >=5 direct deps (+1); stale/archived/no lockfile = REJECT.');
  lines.push('Zero readable root direct production dependencies = HOLD because the root publisher would produce an empty audit.');
  lines.push('SUPPORT needs score >=6, a nonempty root production audit, and one of audit, SBOM/signing/provenance, or dependency-review; it means prepare one scoped fork branch.');
  lines.push('Also REJECT when CONTRIBUTING says workflow changes from forks are refused.');
  lines.push('SUPPORT never means auto-contact.');
  lines.push('');
  const verdicts = [];
  for (const name of inputs) {
    try {
      const v = await inspect(name);
      verdicts.push(v);
      lines.push(`- **${v.verdict}** ${v.repo} (score ${v.score ?? '—'}) ${v.url ? `<${v.url}>` : ''}`);
      for (const f of v.findings || []) lines.push(`  - ${f}`);
      for (const r of v.reasons || []) lines.push(`  - concern: ${r}`);
    } catch (e) {
      lines.push(`- **HOLD** ${name} — validation error: ${e.message}`);
      verdicts.push({ repo: name, verdict: 'HOLD', error: e.message });
    }
  }
  lines.push('');
  const md = lines.join('\n');
  if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, md);
  if (process.env.VERDICTS_FILE) {
    const { writeFileSync } = await import('fs');
    writeFileSync(process.env.VERDICTS_FILE, JSON.stringify(verdicts, null, 2));
  }
  console.log(md);
}

main().catch((e) => { console.error(`[validate] ERROR: ${e.message}`); process.exitCode = 1; });
