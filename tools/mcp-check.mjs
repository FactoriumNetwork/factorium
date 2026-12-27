#!/usr/bin/env node
/**
 * Factorium MCP Supply Chain Check builder.
 *
 * Public trust page for the top local/open-source npm MCP server packages.
 * Collects only public facts (npm registry metadata, npm advisories, OSV,
 * npm audit of the resolved dependency tree, npm provenance), writes a
 * versioned snapshot, and publishes one signed Factorium code-audit
 * attestation per package.
 *
 *   node tools/mcp-check.mjs collect [--skip-deps-audit] [--limit N]
 *   node tools/mcp-check.mjs publish [--dry-run] [--limit N]
 *   node tools/mcp-check.mjs summary
 *
 * `collect` uses only public HTTP APIs and runs npm install with
 * --package-lock-only --ignore-scripts in a throwaway temp directory. No
 * package code from the audited packages is executed.
 *
 * `publish` requires `npm run build` first (it imports the compiled signing
 * helpers). Credentials are stored in verifiers/.mcp-check/credentials.json
 * (gitignored); the private key never leaves this machine.
 */
import { exec } from 'child_process';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';

const execP = promisify(exec);
const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const candidatesPath = join(root, 'tools', 'mcp-check-candidates.json');
const snapshotPath = join(root, 'content', 'mcp-check.json');
const credsDir = join(root, 'verifiers', '.mcp-check');
const credsPath = join(credsDir, 'credentials.json');

const BASE_URL = (process.env.FACTORIUM_BASE_URL || 'https://factorium.network').replace(/\/$/, '');
const VERIFIER_NAME = 'Factorium MCP Supply Chain Check';
const VERIFIER_ENDPOINT = `${BASE_URL}/mcp-check`;
const UA = 'Factorium-MCP-Supply-Chain-Check/1.0 (+https://factorium.network/mcp-check)';
const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info', 'unknown'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function log(...args) {
  console.log(...args);
}

function parseArgs(argv) {
  const command = argv[2] || 'summary';
  const flags = new Set(argv.slice(3).filter((a) => a.startsWith('--')));
  let limit = null;
  const idx = argv.indexOf('--limit');
  if (idx > 0 && argv[idx + 1]) {
    limit = Number(argv[idx + 1]);
    if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit must be a positive integer');
  }
  return { command, flags, limit };
}

async function fetchWithRetry(url, init = {}, { retries = 3, timeoutMs = 30000, backoffMs = 1500 } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: { 'user-agent': UA, ...(init.headers || {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if ((res.status === 429 || res.status === 503 || res.status >= 500) && attempt < retries) {
        const retryAfter = Number(res.headers.get('retry-after')) || 0;
        await sleep(Math.max(backoffMs * (attempt + 1), retryAfter * 1000));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(backoffMs * (attempt + 1));
    }
  }
  throw lastErr || new Error(`fetch failed: ${url}`);
}

async function fetchJson(url, init = {}, opts = {}) {
  const res = await fetchWithRetry(url, init, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { ok: res.ok, status: res.status, json, text };
}

async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

function normalizeRepository(repo) {
  if (!repo) return { url: null, directory: null };
  let raw = typeof repo === 'string' ? repo : repo.url;
  const directory = typeof repo === 'object' ? (repo.directory || null) : null;
  if (!raw || typeof raw !== 'string') return { url: null, directory };
  let url = raw.trim()
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^github:/, 'https://github.com/');
  if (/^git@github\.com:/.test(url)) url = 'https://github.com/' + url.slice('git@github.com:'.length);
  url = url.replace(/\.git(#.*)?$/, '').replace(/#.*$/, '');
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return { url: null, directory };
    u.hash = '';
    return { url: u.toString().replace(/\/$/, ''), directory };
  } catch {
    return { url: null, directory };
  }
}

function normalizeLicense(v) {
  if (!v) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'object' && typeof v.type === 'string') return v.type;
  if (Array.isArray(v) && v[0] && typeof v[0].type === 'string') return v[0].type;
  return null;
}

async function fetchProvenance(versionMeta) {
  const trustedPublisher = versionMeta?._npmUser?.trustedPublisher?.id || null;
  const att = versionMeta?.dist?.attestations;
  const empty = {
    present: false, attestationsUrl: null, predicateTypes: [],
    sourceRepository: null, sourceCommit: null, workflowPath: null, builder: null,
    trustedPublisher,
  };
  if (!att?.url) return empty;
  const out = { ...empty, present: true, attestationsUrl: att.url };
  try {
    const res = await fetchJson(att.url, {}, { retries: 2, timeoutMs: 20000 });
    const list = Array.isArray(res.json?.attestations) ? res.json.attestations : [];
    out.predicateTypes = list.map((a) => a.predicateType).filter(Boolean);
    for (const a of list) {
      if (!String(a.predicateType || '').includes('slsa')) continue;
      try {
        const statement = JSON.parse(Buffer.from(a.bundle.dsseEnvelope.payload, 'base64').toString('utf8'));
        const pred = statement.predicate || {};
        const wf = pred.buildDefinition?.externalParameters?.workflow || {};
        if (wf.repository) out.sourceRepository = wf.repository;
        if (wf.path) out.workflowPath = wf.path;
        const deps = pred.buildDefinition?.resolvedDependencies || [];
        const gitDep = deps.find((d) => typeof d.uri === 'string' && d.uri.startsWith('git+') && d.digest?.gitCommit)
          || deps.find((d) => d.digest?.gitCommit);
        if (gitDep?.digest?.gitCommit) out.sourceCommit = gitDep.digest.gitCommit;
        if (pred.runDetails?.builder?.id) out.builder = pred.runDetails.builder.id;
      } catch {}
    }
  } catch (err) {
    log(`[provenance] could not read attestation bundle for provenance: ${err.message}`);
  }
  return out;
}

async function collectOneMeta(name) {
  const encoded = name.replace('/', '%2f');
  const res = await fetchJson(`https://registry.npmjs.org/${encoded}`, {}, { retries: 3, timeoutMs: 30000 });
  if (!res.ok || !res.json) throw new Error(`npm registry returned ${res.status} for ${name}`);
  const packument = res.json;
  const latest = packument['dist-tags']?.latest;
  const vm = packument.versions?.[latest];
  if (!latest || !vm) throw new Error(`no latest version found for ${name}`);
  const repo = normalizeRepository(vm.repository);
  const installScripts = ['preinstall', 'install', 'postinstall'].filter(
    (k) => vm.scripts && Object.prototype.hasOwnProperty.call(vm.scripts, k),
  );
  const provenance = await fetchProvenance(vm);
  return {
    name,
    version: latest,
    description: String(vm.description || '').replace(/\s+/g, ' ').trim().slice(0, 400),
    weeklyDownloads: null,
    publishedAt: packument.time?.[latest] || null,
    deprecated: Boolean(vm.deprecated),
    deprecationMessage: vm.deprecated ? String(vm.deprecated).slice(0, 200) : null,
    license: normalizeLicense(vm.license || vm.licenses),
    repository: repo.url,
    repositoryDirectory: repo.directory,
    homepage: typeof vm.homepage === 'string' ? vm.homepage : null,
    maintainersCount: Array.isArray(packument.maintainers) ? packument.maintainers.length : 0,
    dependencyCount: Object.keys(vm.dependencies || {}).length,
    installScripts,
    provenance,
    advisories: null,
    dependencyAudit: null,
    attestation: null,
  };
}

function severityRank(sev) {
  const i = SEVERITIES.indexOf(sev);
  return i === -1 ? SEVERITIES.length : i;
}

function worseSeverity(a, b) {
  return severityRank(b) < severityRank(a) ? b : a;
}

function normalizeSeverity(value) {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'medium') return 'moderate';
  return SEVERITIES.includes(v) ? v : 'unknown';
}

function buildAdvisories(npmList, osvRefs, osvDetails) {
  const items = new Map();
  let npmCount = 0;
  let osvCount = 0;

  for (const a of npmList || []) {
    npmCount++;
    const ghsa = typeof a.url === 'string' ? (a.url.match(/GHSA-[a-z0-9-]+/i)?.[0] || null) : null;
    const id = ghsa || `npm-${a.id ?? 'unknown'}`;
    const sev = normalizeSeverity(a.severity);
    const existing = items.get(id) || {
      id,
      aliases: [],
      severity: sev,
      summary: a.title || '',
      url: a.url || (ghsa ? `https://github.com/advisories/${ghsa}` : null),
      sources: [],
    };
    if (!existing.sources.includes('npm')) existing.sources.push('npm');
    existing.severity = worseSeverity(existing.severity, sev);
    if (!existing.summary && a.title) existing.summary = a.title;
    for (const cve of a.cves || []) if (!existing.aliases.includes(cve)) existing.aliases.push(cve);
    items.set(id, existing);
  }

  for (const ref of osvRefs || []) {
    const id = ref?.id;
    if (!id) continue;
    osvCount++;
    const d = osvDetails.get(id) || {};
    const aliases = Array.isArray(d.aliases) ? d.aliases : [];
    const sev = normalizeSeverity(d.database_specific?.severity || '');
    const existing = items.get(id) || {
      id,
      aliases: [...aliases],
      severity: sev,
      summary: d.summary || '',
      url: `https://osv.dev/vulnerability/${id}`,
      sources: [],
    };
    if (!existing.sources.includes('osv')) existing.sources.push('osv');
    existing.severity = worseSeverity(existing.severity, sev);
    if (!existing.summary && d.summary) existing.summary = d.summary;
    for (const alias of aliases) if (!existing.aliases.includes(alias)) existing.aliases.push(alias);
    items.set(id, existing);
  }

  const sorted = [...items.values()].sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || a.id.localeCompare(b.id),
  );
  const severityCounts = { critical: 0, high: 0, moderate: 0, low: 0, info: 0, unknown: 0 };
  for (const item of sorted) severityCounts[item.severity] = (severityCounts[item.severity] || 0) + 1;
  return {
    exactVersion: {
      count: sorted.length,
      maxSeverity: sorted.length ? sorted[0].severity : null,
      npmCount,
      osvCount,
      severityCounts,
      items: sorted,
    },
  };
}

async function collectAdvisories(metas) {
  const bulkBody = {};
  for (const m of metas) bulkBody[m.name] = [m.version];

  let npmData = {};
  try {
    const res = await fetchJson(
      'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bulkBody) },
      { retries: 3, timeoutMs: 30000 },
    );
    if (res.ok && res.json && typeof res.json === 'object' && !Array.isArray(res.json)) npmData = res.json;
    else log(`[advisories] npm bulk returned unexpected ${res.status}`);
  } catch (err) {
    log(`[advisories] npm bulk failed: ${err.message}`);
  }

  let osvResults = [];
  try {
    const queries = metas.map((m) => ({ package: { ecosystem: 'npm', name: m.name }, version: m.version }));
    const res = await fetchJson(
      'https://api.osv.dev/v1/querybatch',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries }) },
      { retries: 3, timeoutMs: 60000 },
    );
    if (res.ok && Array.isArray(res.json?.results)) osvResults = res.json.results;
    else log(`[advisories] OSV querybatch returned unexpected ${res.status}`);
  } catch (err) {
    log(`[advisories] OSV querybatch failed: ${err.message}`);
  }

  const osvIds = new Set();
  for (const r of osvResults) for (const v of r?.vulns || []) if (v?.id) osvIds.add(v.id);
  const details = new Map();
  await mapPool([...osvIds], 4, async (id) => {
    try {
      const res = await fetchJson(`https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`, {}, { retries: 2, timeoutMs: 20000 });
      if (res.ok && res.json) details.set(id, res.json);
    } catch {}
  });

  metas.forEach((m, i) => {
    m.advisories = buildAdvisories(npmData[m.name] || [], osvResults[i]?.vulns || [], details);
  });
  log(`[advisories] npm entries: ${Object.values(npmData).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0)}, OSV ids: ${osvIds.size}`);
}

async function collectDownloads(metas, previousByName) {
  let nextSlot = Date.now();
  let consecutiveFailures = 0;
  for (const m of metas) {
    const wait = nextSlot - Date.now();
    if (wait > 0) await sleep(wait);
    nextSlot = Date.now() + 1400;

    let value = null;
    let rateLimited = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(
          `https://api.npmjs.org/downloads/point/last-week/${m.name.replace('/', '%2f')}`,
          { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) },
        );
        if (res.status === 429) {
          rateLimited = true;
          await sleep(10000 * (attempt + 1));
          continue;
        }
        if (res.ok) {
          const j = await res.json();
          if (typeof j.downloads === 'number') value = j.downloads;
        }
        break;
      } catch {
        await sleep(1500);
      }
    }

    if (value == null && previousByName.has(m.name) && previousByName.get(m.name).weeklyDownloads != null) {
      value = previousByName.get(m.name).weeklyDownloads;
    }
    m.weeklyDownloads = value;
    consecutiveFailures = value == null ? consecutiveFailures + 1 : 0;

    if (value == null && rateLimited && consecutiveFailures >= 3) {
      log('\n[downloads] rate-limited repeatedly; leaving remaining download counts as null (re-run collect later to fill).');
      for (const rest of metas.slice(metas.indexOf(m) + 1)) {
        const prev = previousByName.get(rest.name);
        rest.weeklyDownloads = prev?.weeklyDownloads ?? null;
      }
      return;
    }
    process.stdout.write(value == null ? 'x' : '.');
  }
  process.stdout.write('\n');
}

async function auditDependencies(pkg, version) {
  if (!/^[@a-zA-Z0-9._/-]+$/.test(pkg) || !/^[0-9A-Za-z.+-]+$/.test(version)) {
    return { ok: false, error: 'invalid package spec' };
  }
  const dir = mkdtempSync(join(tmpdir(), 'factorium-mcp-audit-'));
  const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
  const quote = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
  const baseOpts = {
    cwd: dir, timeout: 120000, windowsHide: true, shell,
    maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, npm_config_update_notifier: 'false', npm_config_fund: 'false' },
  };
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'factorium-mcp-audit-probe', version: '1.0.0', private: true }));
    await execP(
      `npm install ${quote(`${pkg}@${version}`)} --package-lock-only --ignore-scripts --no-audit --no-fund --silent`,
      baseOpts,
    );
    let stdout = '';
    try {
      const r = await execP('npm audit --json', baseOpts);
      stdout = r.stdout || '';
    } catch (err) {
      stdout = err.stdout || '';
    }
    let json = null;
    try { json = JSON.parse(stdout.slice(stdout.indexOf('{'))); } catch {}
    if (!json) return { ok: false, error: 'npm audit did not return JSON' };
    const v = json.metadata?.vulnerabilities;
    if (!v) return { ok: false, error: 'npm audit metadata missing' };
    return {
      ok: true,
      checkedAt: new Date().toISOString(),
      total: Number(v.total ?? 0),
      critical: Number(v.critical ?? 0),
      high: Number(v.high ?? 0),
      moderate: Number(v.moderate ?? 0),
      low: Number(v.low ?? 0),
      info: Number(v.info ?? 0),
      vulnerablePackages: Object.keys(json.vulnerabilities || {}).length,
      totalDependencies: json.metadata?.dependencies?.total ?? null,
    };
  } catch (err) {
    return { ok: false, error: String(err.message || err).slice(0, 200) };
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

async function collectDependencyAudits(metas, concurrency = 3) {
  let done = 0;
  await mapPool(metas, concurrency, async (m) => {
    m.dependencyAudit = await auditDependencies(m.name, m.version);
    done++;
    if (done % 10 === 0 || done === metas.length) log(`[deps-audit] ${done}/${metas.length} complete`);
  });
}

function slugify(name) {
  return name.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function buildSummary(entries) {
  const okAudits = entries.filter((p) => p.dependencyAudit?.ok);
  return {
    totalPackages: entries.length,
    exactVersionAdvisoryPackages: entries.filter((p) => (p.advisories?.exactVersion?.count || 0) > 0).length,
    exactVersionAdvisories: entries.reduce((n, p) => n + (p.advisories?.exactVersion?.count || 0), 0),
    dependencyTreeAdvisoryPackages: okAudits.filter((p) => (p.dependencyAudit.total || 0) > 0).length,
    dependencyTreeAdvisories: okAudits.reduce((n, p) => n + (p.dependencyAudit.total || 0), 0),
    dependencyAuditFailed: entries.length - okAudits.length,
    provenancePackages: entries.filter((p) => p.provenance?.present).length,
    installScriptPackages: entries.filter((p) => (p.installScripts?.length || 0) > 0).length,
    deprecatedPackages: entries.filter((p) => p.deprecated).length,
    downloadsUnavailable: entries.filter((p) => p.weeklyDownloads == null).length,
    attestationsPublished: entries.filter((p) => p.attestation?.id).length,
  };
}

async function runCollect({ flags, limit }) {
  const candidates = JSON.parse(readFileSync(candidatesPath, 'utf8'));
  let names = candidates.packages;
  if (limit) names = names.slice(0, limit);
  const previous = existsSync(snapshotPath) ? JSON.parse(readFileSync(snapshotPath, 'utf8')) : null;
  const previousByName = new Map((previous?.packages || []).map((p) => [p.name, p]));

  log(`[collect] ${names.length} candidate packages; snapshot target ${snapshotPath}`);
  let metas = await mapPool(names, 4, async (name, i) => {
    const m = await collectOneMeta(name);
    log(`[meta] ${String(i + 1).padStart(3)} ${name}@${m.version}${m.deprecated ? ' (deprecated)' : ''}`);
    return m;
  });

  log('[advisories] querying npm bulk advisories and OSV...');
  await collectAdvisories(metas);

  const skipDeps = flags.has('--skip-deps-audit');
  log('[downloads + deps-audit] fetching weekly downloads and dependency-tree audits...');
  await Promise.all([
    collectDownloads(metas, previousByName),
    skipDeps ? Promise.resolve() : collectDependencyAudits(metas, 3),
  ]);
  if (skipDeps) {
    for (const m of metas) m.dependencyAudit = previousByName.get(m.name)?.dependencyAudit || { ok: false, error: 'skipped' };
  }

  // Preserve valid signed attestation only when the exact same version is still latest.
  for (const m of metas) {
    const prev = previousByName.get(m.name);
    if (prev?.attestation && prev.version === m.version) m.attestation = prev.attestation;
  }

  metas.sort((a, b) => (b.weeklyDownloads ?? -1) - (a.weeklyDownloads ?? -1) || a.name.localeCompare(b.name));
  const usedSlugs = new Map();
  metas.forEach((m, i) => {
    m.rank = i + 1;
    let slug = slugify(m.name);
    if (usedSlugs.has(slug)) slug = `${slug}-${m.rank}`;
    usedSlugs.set(slug, true);
    m.slug = slug;
  });

  // Stable field order for readable diffs.
  metas = metas.map((m) => ({
    rank: m.rank,
    slug: m.slug,
    name: m.name,
    version: m.version,
    description: m.description,
    weeklyDownloads: m.weeklyDownloads,
    publishedAt: m.publishedAt,
    deprecated: m.deprecated,
    deprecationMessage: m.deprecationMessage,
    license: m.license,
    repository: m.repository,
    repositoryDirectory: m.repositoryDirectory,
    homepage: m.homepage,
    maintainersCount: m.maintainersCount,
    dependencyCount: m.dependencyCount,
    installScripts: m.installScripts,
    provenance: m.provenance,
    advisories: m.advisories,
    dependencyAudit: m.dependencyAudit,
    attestation: m.attestation,
  }));

  const snapshot = {
    schema: 'factorium-mcp-check/v1',
    snapshotDate: new Date().toISOString().slice(0, 10),
    generatedAt: new Date().toISOString(),
    selectionMethod: candidates.selectionMethod,
    disclaimer: 'This page reports public registry facts for one snapshot date. It is not a security audit, certification, endorsement, or guarantee that any package is safe. No known advisories does not mean a package is safe. Review the code and your own risk before running any package.',
    sources: {
      npmRegistry: 'https://registry.npmjs.org',
      npmAdvisories: 'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk',
      osv: 'https://api.osv.dev',
      npmDownloads: 'https://api.npmjs.org/downloads',
      npmProvenance: 'https://docs.npmjs.com/generating-provenance-statements',
    },
    scope: {
      advisoryCheck: 'npm registry bulk advisories plus OSV.dev query for the exact published package version',
      dependencyAudit: 'npm install <package>@<version> --package-lock-only --ignore-scripts --no-audit, then npm audit --json in an empty temp directory; no package code is executed',
      provenance: 'npm dist.attestations presence and SLSA provenance fields decoded from the npm attestations API',
      installScripts: 'preinstall, install, and postinstall entries declared in the published package.json',
      limitations: [
        'Does not read or review package source code, runtime behavior, network calls, or credential handling.',
        'Does not run or test the MCP server or its tools.',
        'Known advisories only cover the exact version at snapshot time; advisories published later are not reflected until the next snapshot.',
        'Dependency-tree results can change as dependency ranges resolve to newer versions over time.',
        'Not affiliated with or endorsed by any listed maintainer, MCP registry, or directory.',
      ],
    },
    summary: buildSummary(metas),
    verifier: previous?.verifier || null,
    publishedAt: null,
    packages: metas,
  };

  mkdirSync(dirname(snapshotPath), { recursive: true });
  writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n');
  log(`[collect] wrote ${snapshotPath}`);
  log('[collect] summary:', JSON.stringify(snapshot.summary));
}

// ---------------------------------------------------------------------------
// publish: signed Factorium attestations
// ---------------------------------------------------------------------------

async function api(method, path, body, creds) {
  const headers = { 'content-type': 'application/json' };
  if (creds) {
    headers['X-Agent-Id'] = creds.agentId;
    headers['X-Api-Key'] = creds.apiKey;
  }
  return fetchJson(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  }, { retries: 2, timeoutMs: 30000 });
}

async function credsAreValid(creds) {
  try {
    const me = await api('GET', '/me', undefined, creds);
    return me.ok;
  } catch {
    return false;
  }
}

async function loadOrCreateCreds() {
  if (existsSync(credsPath)) {
    const existing = JSON.parse(readFileSync(credsPath, 'utf8'));
    if (!(existing.agentId && existing.apiKey && existing.verifierId && existing.privateKeyPem && existing.publicKeyPem)) {
      throw new Error(`${credsPath} is missing required fields. Move it aside to create a new identity.`);
    }
    if (!(await credsAreValid(existing))) {
      throw new Error(`Saved credentials in ${credsPath} are not valid on ${BASE_URL}.`);
    }
    log(`[creds] using verifier ${existing.verifierId} (${existing.name})`);
    return existing;
  }

  log(`[creds] creating verifier identity "${VERIFIER_NAME}" on ${BASE_URL}...`);
  const signup = await api('POST', '/signup', { name: VERIFIER_NAME });
  if (!signup.ok) throw new Error(`signup failed: ${signup.status} ${JSON.stringify(signup.json)}`);
  const { agentId, apiKey } = signup.json;

  const signing = await import('../dist/src/trust/signing.js');
  const kp = signing.generateVerifierKeypair();
  const reg = await api('POST', '/verifiers', {
    name: VERIFIER_NAME,
    endpoint: VERIFIER_ENDPOINT,
    publicKey: kp.publicKeyPem,
    initialStake: 100,
  }, { agentId, apiKey });
  if (!reg.ok) throw new Error(`verifier registration failed: ${reg.status} ${JSON.stringify(reg.json)}`);
  const creds = {
    agentId,
    apiKey,
    verifierId: reg.json.id || agentId,
    privateKeyPem: kp.privateKeyPem,
    publicKeyPem: kp.publicKeyPem,
    baseUrl: BASE_URL,
    name: VERIFIER_NAME,
    endpoint: VERIFIER_ENDPOINT,
  };
  if (creds.verifierId !== agentId) {
    throw new Error(`server returned verifier id ${creds.verifierId} for agent ${agentId}`);
  }
  if (!(await credsAreValid(creds))) throw new Error('fresh credentials did not authenticate');
  mkdirSync(credsDir, { recursive: true });
  writeFileSync(credsPath, JSON.stringify(creds, null, 2), { mode: 0o600 });
  log(`[creds] saved to ${credsPath}`);
  return creds;
}

function buildAttestationResult(pkg, snapshot) {
  return {
    schema: 'factorium-mcp-check-result/v1',
    checkedAt: snapshot.generatedAt,
    snapshotDate: snapshot.snapshotDate,
    page: `${BASE_URL}/mcp-check/npm/${pkg.slug}`,
    scope: 'Public npm registry, npm audit, and OSV data for this exact package version at snapshot time. Not a security audit or certification.',
    package: {
      name: pkg.name,
      version: pkg.version,
      weeklyDownloads: pkg.weeklyDownloads,
      publishedAt: pkg.publishedAt,
      deprecated: pkg.deprecated,
      license: pkg.license,
      repository: pkg.repository,
      maintainersCount: pkg.maintainersCount,
      dependencyCount: pkg.dependencyCount,
      installScripts: pkg.installScripts,
    },
    provenance: pkg.provenance,
    advisories: pkg.advisories,
    dependencyAudit: pkg.dependencyAudit,
  };
}

function buildResultSummary(pkg, snapshot) {
  const exact = pkg.advisories?.exactVersion?.count ?? 0;
  const dep = pkg.dependencyAudit?.ok ? (pkg.dependencyAudit.total ?? 0) : null;
  const parts = [
    `MCP supply chain check for ${pkg.name}@${pkg.version} (snapshot ${snapshot.snapshotDate})`,
    exact === 0
      ? '0 known advisories for this version'
      : `${exact} known advisor${exact === 1 ? 'y' : 'ies'} for this version (${pkg.advisories.exactVersion.maxSeverity || 'unknown'})`,
    dep === null
      ? 'dependency-tree audit unavailable'
      : dep === 0
        ? '0 dependency-tree advisories'
        : `${dep} dependency-tree advisor${dep === 1 ? 'y' : 'ies'}`,
    pkg.provenance?.present ? 'SLSA provenance published' : 'no npm provenance published',
    pkg.installScripts?.length ? `install scripts: ${pkg.installScripts.join(', ')}` : 'no install scripts',
    pkg.deprecated ? 'package deprecated' : null,
  ].filter(Boolean);
  let summary = parts.join('; ') + '. Not a certification.';
  if (summary.length > 500) summary = summary.slice(0, 497) + '...';
  return summary;
}

async function runPublish({ flags, limit }) {
  const dryRun = flags.has('--dry-run');
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  const signing = await import('../dist/src/trust/signing.js');
  const { canonicalAttestationPayload, signPayload, verifyPayload } = signing;
  const { hashSubject } = await import('../dist/src/registry/attestations.js');

  let creds = null;
  if (!dryRun) {
    creds = await loadOrCreateCreds();
  } else if (existsSync(credsPath)) {
    creds = JSON.parse(readFileSync(credsPath, 'utf8'));
  }
  const dryRunKey = creds || { agentId: 'dry-run-verifier', verifierId: 'dry-run-verifier', privateKeyPem: null, publicKeyPem: null };

  const targets = limit ? snapshot.packages.slice(0, limit) : snapshot.packages;
  let published = 0, refreshed = 0, skipped = 0, failed = 0;

  for (const pkg of targets) {
    const subject = `npm:${pkg.name}@${pkg.version}`;
    const result = JSON.stringify(buildAttestationResult(pkg, snapshot));
    const resultSummary = buildResultSummary(pkg, snapshot);
    const type = 'code-audit';
    const confidence = 1;
    const price = 0;

    if (dryRun) {
      let localValid = null;
      if (creds?.privateKeyPem) {
        const payload = canonicalAttestationPayload({ type, subjectHash: hashSubject(subject), result, confidence, price, verifierId: creds.verifierId });
        localValid = verifyPayload(creds.publicKeyPem, payload, signPayload(creds.privateKeyPem, payload));
      }
      log(`[dry-run] ${subject} :: ${resultSummary} :: localSignatureValid=${localValid}`);
      skipped++;
      continue;
    }

    const payload = canonicalAttestationPayload({ type, subjectHash: hashSubject(subject), result, confidence, price, verifierId: creds.verifierId });
    const signature = signPayload(creds.privateKeyPem, payload);
    const localValid = verifyPayload(creds.publicKeyPem, payload, signature);
    if (!localValid) { log(`[publish] local signature check failed for ${subject}`); failed++; continue; }

    const metadata = {
      tool: 'factorium-mcp-check',
      schema: 'factorium-mcp-check/v1',
      snapshotDate: snapshot.snapshotDate,
      package: pkg.name,
      version: pkg.version,
      page: `${BASE_URL}/mcp-check/npm/${pkg.slug}`,
      npmUrl: `https://www.npmjs.com/package/${pkg.name}/v/${pkg.version}`,
      notSecurityCertification: true,
    };

    try {
      const res = await api('POST', '/attestations', {
        type, subject, result, resultSummary, confidence, verifierId: creds.verifierId, price, signature,
        royaltyPerAccess: 0, expiresInSeconds: null, metadata,
      }, creds);
      if (!res.ok) {
        log(`[publish] FAILED ${subject}: HTTP ${res.status} ${JSON.stringify(res.json).slice(0, 250)}`);
        failed++;
        continue;
      }
      const att = res.json;
      const verifyRes = await api('GET', `/attestations/${att.id}/verify`);
      const remoteValid = verifyRes.ok && verifyRes.json?.signatureValid === true;
      const refreshedNow = Boolean(att.refreshedAt) && res.status === 200;

      pkg.attestation = {
        id: att.id,
        verifierId: creds.verifierId,
        subject,
        type,
        price: att.price,
        confidence: att.confidence,
        resultSummary: att.resultSummary,
        url: `${BASE_URL}/attestations/${att.id}`,
        verifyUrl: `${BASE_URL}/attestations/${att.id}/verify`,
        signatureVerified: remoteValid,
        createdAt: att.createdAt || null,
        refreshedAt: att.refreshedAt || null,
      };
      if (refreshedNow) refreshed++; else published++;
      log(`[publish] ${refreshedNow ? 'refreshed' : 'published'} ${subject} -> ${att.id} verify=${remoteValid}`);

      snapshot.summary.attestationsPublished = snapshot.packages.filter((p) => p.attestation?.id).length;
      writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n');
      await sleep(80);
    } catch (err) {
      log(`[publish] ERROR ${subject}: ${err.message}`);
      failed++;
    }
  }

  if (!dryRun && published + refreshed > 0) {
    const ver = await api('GET', `/verifiers/${creds.verifierId}`);
    snapshot.verifier = {
      id: creds.verifierId,
      name: creds.name,
      endpoint: creds.endpoint,
      publicKey: ver.ok && ver.json?.publicKey ? ver.json.publicKey : creds.publicKeyPem,
      page: `${BASE_URL}/verifiers/${creds.verifierId}`,
    };
    snapshot.summary.attestationsPublished = snapshot.packages.filter((p) => p.attestation?.id).length;
    snapshot.publishedAt = new Date().toISOString();
    writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n');
    log(`[publish] updated verifier info and snapshot at ${snapshotPath}`);
  }

  log(`\n=== PUBLISH SUMMARY: ${published} published, ${refreshed} refreshed, ${skipped} dry-run, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

function runSummary() {
  if (!existsSync(snapshotPath)) {
    log('No snapshot yet. Run: node tools/mcp-check.mjs collect');
    return;
  }
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  log(`Snapshot ${snapshot.snapshotDate} | ${snapshot.packages.length} packages | verifier ${snapshot.verifier?.id || 'not set'}`);
  log(JSON.stringify(snapshot.summary, null, 2));
  const issues = snapshot.packages.filter(
    (p) => (p.advisories?.exactVersion?.count || 0) > 0 || (p.dependencyAudit?.ok && (p.dependencyAudit.total || 0) > 0) || p.deprecated,
  );
  log(`\nPackages with advisories or deprecation (${issues.length}):`);
  for (const p of issues) {
    const ex = p.advisories?.exactVersion?.count || 0;
    const dep = p.dependencyAudit?.ok ? p.dependencyAudit.total : 'n/a';
    log(`  ${String(p.rank).padStart(3)} ${p.name}@${p.version} exact=${ex} depTree=${dep}${p.deprecated ? ' DEPRECATED' : ''}`);
  }
}

const args = parseArgs(process.argv);
if (args.command === 'collect') {
  await runCollect(args);
} else if (args.command === 'publish') {
  await runPublish(args);
} else if (args.command === 'summary') {
  runSummary();
} else {
  console.log('Usage: node tools/mcp-check.mjs <collect|publish|summary> [--skip-deps-audit] [--limit N] [--dry-run]');
}
