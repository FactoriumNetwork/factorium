#!/usr/bin/env node
/**
 * Weekly visibility audit: is Factorium still findable by agents, and is
 * anything quietly broken or drifting?
 *
 * Checks the live site, the MCP Registry, the npm registry, and the
 * agent-facing discovery files (llms.txt / agent.json). Prints a markdown
 * report to stdout (or appends to REPORT_FILE). Never throws on a failed
 * check — a failed check IS the finding.
 */
import { existsSync, readFileSync, appendFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const BASE = (process.env.FACTORIUM_BASE_URL || 'https://factorium.network').replace(/\/$/, '');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoVersion = (() => {
  try { return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version; } catch { return 'unknown'; }
})();

const rows = [];
const row = (area, checkText, status, detail = '') => rows.push(`| ${area} | ${checkText} | ${status} | ${detail} |`);

async function get(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { ok: res.ok, status: res.status, text, json };
  } finally { clearTimeout(t); }
}

async function main() {
  const now = new Date().toISOString();
  let stats = {};
  let demandCount = 0;

  try {
    const h = await get(`${BASE}/health`);
    row('site', `GET /health version = repo version (${repoVersion})`, h.ok && h.json?.version === repoVersion ? 'PASS' : 'WARN', h.ok ? `live=${h.json?.version}` : `HTTP ${h.status}`);
  } catch (e) { row('site', 'GET /health', 'FAIL', e.message); }

  try {
    const s = await get(`${BASE}/stats`);
    stats = s.json || {};
    demandCount = stats.trialCredits ? demandCount : demandCount;
    row('site', 'GET /stats', s.ok ? 'PASS' : 'FAIL', s.ok ? `attestations=${stats.totalAttestations} verifiers=${stats.totalVerifiers} trialAgents=${stats.trialCredits?.agentsGranted}/${stats.trialCredits?.maxAgents} reserveSats=${stats.reserveSats}` : `HTTP ${s.status}`);
    if (stats.cashFees > 0) row('money', 'real (cash) fees recorded', 'PASS', `${stats.cashFees} sats cashFees vs ${stats.creditFees} creditFees`);
  } catch (e) { row('site', 'GET /stats', 'FAIL', e.message); }

  try {
    const d = await get(`${BASE}/demand?limit=5`);
    const list = d.json?.demand || [];
    demandCount = list.length;
    const top = list[0] ? `${list[0].subject || list[0].subjectHash} (x${list[0].requestedCount}, type ${list[0].type})` : 'none';
    row('demand', 'unmet-demand board reachable', d.ok ? 'PASS' : 'FAIL', `top unmet: ${top}`);
  } catch (e) { row('demand', 'GET /demand', 'FAIL', e.message); }

  try {
    const reg = await get('https://registry.modelcontextprotocol.io/v0/servers?search=factorium&version=latest');
    const server = reg.json?.servers?.[0]?.server;
    row('mcp-registry', 'official registry lists latest repo version', reg.ok && server?.version === repoVersion ? 'PASS' : 'WARN', reg.ok ? `listed=${server?.version} (${server?.name})` : `HTTP ${reg.status}`);
  } catch (e) { row('mcp-registry', 'registry query', 'FAIL', e.message); }

  try {
    const npm = await get('https://registry.npmjs.org/factorium-protocol');
    const latest = npm.json?.['dist-tags']?.latest;
    row('npm', 'npm registry stays at known stale 1.0.7 (install docs point to GitHub)', latest === '1.0.7' ? 'PASS' : 'WARN', `npm=${latest} repo=${repoVersion}; README and llms install from GitHub`);
  } catch (e) { row('npm', 'registry query', 'FAIL', e.message); }

  try {
    const llms = await get(`${BASE}/llms.txt`);
    const hasDemandTool = /get_unmet_demand/.test(llms.text);
    const hasSellerPitch = /do not need a human/i.test(llms.text);
    const hasPackagePages = /\/mcp-check\/npm\//.test(llms.text);
    row('discovery', 'llms.txt advertises demand tool, agent self-publish, and package pages', hasDemandTool && hasSellerPitch && hasPackagePages ? 'PASS' : 'WARN', `demandTool=${hasDemandTool} sellerPitch=${hasSellerPitch} packagePages=${hasPackagePages}`);
  } catch (e) { row('discovery', 'GET /llms.txt', 'FAIL', e.message); }

  try {
    const idx = await get(`${BASE}/mcp-check/index.json`);
    const pkgs = idx.json?.packages || [];
    row('discovery', 'MCP check package index reachable', idx.ok && pkgs.length > 0 ? 'PASS' : 'WARN', idx.ok ? `packages=${pkgs.length} snapshot=${idx.json?.snapshotDate}` : `HTTP ${idx.status}`);
    const sitemap = await get(`${BASE}/sitemap.xml`);
    const pkgUrlCount = (sitemap.text.match(/\/mcp-check\/npm\//g) || []).length;
    row('discovery', 'sitemap lists per-package check pages', sitemap.ok && pkgs.length > 0 && pkgUrlCount >= pkgs.length ? 'PASS' : 'WARN', `packageUrls=${pkgUrlCount} packages=${pkgs.length}`);
    const first = pkgs[0];
    if (first?.slug) {
      const page = await get(`${BASE}/mcp-check/npm/${first.slug}`);
      const pkgJson = await get(`${BASE}/mcp-check/npm/${first.slug}.json`);
      const verified = pkgJson.json?.package?.attestation?.signatureVerified === true;
      row('discovery', 'per-package check page + JSON reachable', page.ok && page.text.includes(`/mcp-check/npm/${first.slug}`) && pkgJson.ok && pkgJson.json?.package?.slug === first.slug ? 'PASS' : 'WARN', `${first.name}@${first.version} html=${page.status} json=${pkgJson.status} signature=${verified ? 'verified' : 'not verified'}`);
    } else {
      row('discovery', 'per-package check page + JSON reachable', 'WARN', 'index has no packages');
    }
  } catch (e) { row('discovery', 'package index/sitemap check', 'FAIL', e.message); }

  try {
    const pc = await get(`${BASE}/platform-compat.json`);
    const page = await get(`${BASE}/platform-compat`);
    const receipts = pc.json?.receipts || [];
    const published = receipts.filter((r) => r.attestation?.id).length;
    const firstAtt = receipts.find((r) => r.attestation?.id)?.attestation;
    let sigOk = null;
    if (firstAtt) {
      const v = await get(`${BASE}/attestations/${firstAtt.id}/verify`);
      sigOk = v.json?.signatureValid === true;
    }
    row('discovery', 'platform compatibility receipts page + JSON reachable', pc.ok && page.ok && receipts.length > 0 ? 'PASS' : 'WARN', `receipts=${receipts.length} published=${published} json=${pc.status} html=${page.status}`);
    row('trust', 'platform compatibility receipt signature spot-check', firstAtt ? (sigOk ? 'PASS' : 'WARN') : 'WARN', firstAtt ? `${firstAtt.id} signatureValid=${sigOk}` : 'no published receipt found');
  } catch (e) { row('discovery', 'platform compatibility check', 'FAIL', e.message); }

  try {
    const card = await get(`${BASE}/.well-known/agent.json`);
    row('discovery', 'agent card version current', card.json?.version === repoVersion ? 'PASS' : 'WARN', `card=${card.json?.version} repo=${repoVersion}; skills=${(card.json?.skills || []).length}`);
  } catch (e) { row('discovery', 'GET /.well-known/agent.json', 'FAIL', e.message); }

  try {
    const list = await get(`${BASE}/attestations?limit=1`);
    const first = list.json?.attestations?.[0];
    if (first) {
      const v = await get(`${BASE}/attestations/${first.id}/verify`);
      row('trust', 'newest attestation signature verifies', v.json?.signatureValid === true ? 'PASS' : 'WARN', `${first.subject} -> ${v.json?.reason}`);
    } else row('trust', 'newest attestation signature verifies', 'WARN', 'no attestations found');
  } catch (e) { row('trust', 'signature spot-check', 'FAIL', e.message); }

  const warns = rows.filter((r) => r.includes('| WARN |') || r.includes('| FAIL |')).length;
  const md = [
    `## Weekly visibility audit — ${now}`,
    '',
    `Repo version ${repoVersion}. ${warns === 0 ? 'No warnings.' : `${warns} item(s) below need attention.`}`,
    `Bottom line: ${warns === 0 ? 'the site, registries, and discovery files are all healthy and findable by agents.' : 'the checks below say what is healthy and what is not, in the Result column. Nothing here needs action from the owner unless a FAIL appears.'}`,
    '',
    '| Area | Check | Result | Detail |',
    '|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
  if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, md);
  console.log(md);
}

main().catch((e) => { console.error(`[visibility] ERROR: ${e.message}`); process.exitCode = 1; });
