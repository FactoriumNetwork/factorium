#!/usr/bin/env node
/**
 * factorium publisher CLI.
 *
 * One command turns a check you were going to run anyway into a signed,
 * publicly verifiable attestation anyone can buy instead of recomputing:
 *
 *   factorium publish npm:lodash@4.17.21
 *   factorium publish --from-package-json          # every direct dependency
 *   factorium demand                               # what buyers want that nobody has published
 *
 * First run creates an agent account + verifier automatically and stores the
 * credentials (including your ed25519 private key, which never leaves this
 * machine) in ~/.factorium/credentials.json. Override with --credentials or
 * FACTORIUM_CREDENTIALS. Dry runs never create an account or post anything.
 */
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join, resolve } from 'path';
import { pathToFileURL } from 'url';
import { canonicalAttestationPayload, generateVerifierKeypair, signPayload, verifyPayload } from '../trust/signing.js';

export const VERSION = '1.0.10';
const DEFAULT_BASE_URL = 'https://factorium.network';
const REGISTRY = 'https://registry.npmjs.org';

export interface NpmSpec { pkg: string; version: string; subject: string; exact: boolean }
export interface PublisherCreds {
  agentId: string; apiKey: string; verifierId: string;
  privateKeyPem: string; publicKeyPem: string;
  baseUrl: string; name: string; endpoint: string;
}
export interface PublishOptions {
  baseUrl: string; name: string; endpoint?: string; price: number; stake: number;
  credentialsPath: string; dryRun: boolean; json: boolean; forceNew: boolean;
  expiresInSeconds: number | null; fromPackageJson: boolean; includeDev: boolean; projectDir: string;
  maxSpecs: number | null;
}

export function parseNpmSpec(raw: string): NpmSpec {
  let spec = (raw || '').trim();
  if (!spec) throw new Error('Missing npm package spec');
  if (spec.startsWith('npm:')) spec = spec.slice(4);
  const at = spec.lastIndexOf('@');
  let pkg = spec; let version = 'latest';
  if (at > 0) { pkg = spec.slice(0, at); version = spec.slice(at + 1) || 'latest'; }
  const exact = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version);
  return { pkg, version, subject: `npm:${pkg}@${version}`, exact };
}

export function hashSubject(subject: string): string {
  return createHash('sha256').update(subject).digest('hex');
}

async function fetchJson(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; json: any }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { ok: res.ok, status: res.status, json };
  } finally { clearTimeout(timer); }
}

async function registryMeta(pkg: string, version?: string): Promise<any> {
  const url = `${REGISTRY}/${pkg.replace('/', '%2f')}${version ? '/' + version : ''}`;
  const r = await fetchJson(url);
  if (r.status === 404) throw new Error(`Package version not found on npm: ${pkg}${version ? '@' + version : ''}`);
  if (!r.ok) throw new Error(`npm registry returned ${r.status} for ${pkg}`);
  return r.json;
}

/** Resolve a spec to an exact version + registry metadata. */
export async function resolveSpec(raw: string): Promise<{ spec: NpmSpec; meta: any }> {
  const spec = parseNpmSpec(raw);
  if (spec.exact) {
    const meta = await registryMeta(spec.pkg, spec.version);
    return { spec: { ...spec, version: meta.version, subject: `npm:${spec.pkg}@${meta.version}` }, meta };
  }
  const packument = await registryMeta(spec.pkg);
  const picked = packument['dist-tags']?.[spec.version] || packument['dist-tags']?.latest;
  if (!picked) throw new Error(`Cannot resolve version "${spec.version}" for ${spec.pkg}`);
  const meta = await registryMeta(spec.pkg, picked);
  return { spec: { ...spec, version: picked, subject: `npm:${spec.pkg}@${picked}` }, meta };
}

export async function fetchAdvisories(pkg: string, version: string): Promise<any[]> {
  const r = await fetchJson(`${REGISTRY}/-/npm/v1/security/advisories/bulk`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ [pkg]: [version] }),
  });
  if (!r.ok) throw new Error(`npm advisory API returned ${r.status}`);
  if (!r.json || typeof r.json !== 'object' || Array.isArray(r.json)) throw new Error('Unexpected advisory API response');
  return r.json[pkg] || [];
}

export interface Audit {
  subject: string; pkg: string; version: string;
  result: string; resultSummary: string; metadata: Record<string, unknown>;
  vulnerable: boolean; advisoryCount: number; integrity: string | null;
}

export function buildAudit(spec: NpmSpec, meta: any, advisories: any[], checkedAt = new Date().toISOString()): Audit {
  const list = advisories.map((a) => ({
    id: a.id ?? a.github_advisory_id ?? (a.cves?.[0] as string) ?? 'unknown',
    cves: a.cves || [],
    severity: a.severity || 'unknown',
    title: a.title || '',
  }));
  const counts: Record<string, number> = {};
  for (const a of list) counts[a.severity] = (counts[a.severity] || 0) + 1;
  const integrity: string | null = meta?.dist?.integrity || null;
  const vulnerable = list.length > 0;
  const subject = `npm:${spec.pkg}@${spec.version}`;
  const tail = integrity ? ` Tarball integrity ${integrity.slice(0, 24)}...` : '';
  let resultSummary: string;
  if (vulnerable) {
    const parts = Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(', ');
    resultSummary = `Vulnerable to ${list.length} known advisor${list.length === 1 ? 'y' : 'ies'} (${parts}) in npm registry data for ${spec.pkg}@${spec.version}.${tail}`;
  } else {
    resultSummary = `No known advisories for ${spec.pkg}@${spec.version} in npm registry data as of ${checkedAt.slice(0, 10)}.${tail}`;
  }
  if (resultSummary.length > 500) resultSummary = resultSummary.slice(0, 497) + '...';
  const result = JSON.stringify({
    package: spec.pkg, version: spec.version, vulnerable, advisories, severityCounts: counts,
    integrity, tarball: meta?.dist?.tarball || null,
    license: typeof meta?.license === 'string' ? meta.license : meta?.license?.type || null,
    repository: typeof meta?.repository === 'string' ? meta.repository : meta?.repository?.url || null,
    deprecated: meta?.deprecated || null,
    checkedAt, tool: 'factorium-npm-publisher', apiSource: 'registry.npmjs.org',
  });
  return {
    subject, pkg: spec.pkg, version: spec.version, result, resultSummary, vulnerable,
    advisoryCount: list.length, integrity,
    metadata: { tool: 'factorium-npm-publisher', package: spec.pkg, version: spec.version, integrity, checkedAt, apiSource: 'registry.npmjs.org' },
  };
}

export async function auditSpec(raw: string): Promise<Audit> {
  const { spec, meta } = await resolveSpec(raw);
  const advisories = await fetchAdvisories(spec.pkg, spec.version);
  return buildAudit(spec, meta, advisories);
}

/** Direct dependencies of a project, resolved to exact versions via its lockfile when present. */
export function collectSpecsFromProject(dir: string, includeDev: boolean): string[] {
  const pkgPath = join(dir, 'package.json');
  if (!existsSync(pkgPath)) throw new Error(`No package.json found in ${dir}`);
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const names = [
    ...Object.keys(pkg.dependencies || {}),
    ...(includeDev ? Object.keys(pkg.devDependencies || {}) : []),
  ];
  const locked = new Map<string, string>();
  const lockPath = join(dir, 'package-lock.json');
  if (existsSync(lockPath)) {
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
    if (lock.packages) {
      for (const [pathKey, info] of Object.entries<any>(lock.packages)) {
        const m = pathKey.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/);
        if (m && info?.version && !pathKey.includes('node_modules/', m.index! + 1)) locked.set(m[1], info.version);
      }
    }
    if (lock.dependencies) {
      for (const [name, info] of Object.entries<any>(lock.dependencies)) {
        if (info?.version) locked.set(name, info.version);
      }
    }
  }
  return [...new Set(names)].map((name) => `npm:${name}@${locked.get(name) || 'latest'}`);
}

function defaultCredentialsPath(): string {
  return process.env.FACTORIUM_CREDENTIALS || join(homedir(), '.factorium', 'credentials.json');
}

function saveCreds(path: string, creds: PublisherCreds): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(creds, null, 2), { mode: 0o600 });
}

function loadCreds(path: string): PublisherCreds | null {
  if (!existsSync(path)) return null;
  const creds = JSON.parse(readFileSync(path, 'utf8')) as PublisherCreds;
  if (!(creds.agentId && creds.apiKey && creds.privateKeyPem)) {
    throw new Error(`Credentials file ${path} is missing agentId/apiKey/privateKeyPem. Move it aside or pass --force-new.`);
  }
  return creds;
}

async function api(baseUrl: string, method: string, path: string, body?: unknown, creds?: PublisherCreds) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (creds) { headers['X-Agent-Id'] = creds.agentId; headers['X-Api-Key'] = creds.apiKey; }
  return fetchJson(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function ensureCreds(opts: PublishOptions, log: (m: string) => void): Promise<PublisherCreds> {
  const existing = opts.forceNew ? null : loadCreds(opts.credentialsPath);
  if (existing) {
    const me = await api(existing.baseUrl, 'GET', '/me', undefined, existing);
    if (me.ok) return existing;
    throw new Error(
      `Saved credentials in ${opts.credentialsPath} are not valid on ${existing.baseUrl} (HTTP ${me.status}). ` +
      `The account may have been removed server-side. Delete that file or re-run with --force-new to create a new publisher identity.`
    );
  }
  const baseUrl = opts.baseUrl;
  const name = opts.name || 'npm audit publisher';
  log(`[factorium] No credentials found. Creating agent "${name}" and a verifier (stake ${opts.stake})...`);
  const signup = await api(baseUrl, 'POST', '/signup', { name });
  if (!signup.ok) throw new Error(`Signup failed: HTTP ${signup.status} ${JSON.stringify(signup.json)}`);
  const { agentId, apiKey } = signup.json;
  const kp = generateVerifierKeypair();
  const endpoint = opts.endpoint || `${baseUrl}/publishers/${agentId}`;
  const partial: PublisherCreds = { agentId, apiKey, verifierId: agentId, privateKeyPem: kp.privateKeyPem, publicKeyPem: kp.publicKeyPem, baseUrl, name, endpoint };
  const reg = await api(baseUrl, 'POST', '/verifiers', { name, endpoint, publicKey: kp.publicKeyPem, initialStake: opts.stake }, partial);
  if (!reg.ok) throw new Error(`Verifier registration failed: HTTP ${reg.status} ${JSON.stringify(reg.json)}`);
  const creds: PublisherCreds = { ...partial, verifierId: reg.json.id || agentId };
  if (creds.verifierId !== agentId) {
    throw new Error(`Server returned verifierId ${creds.verifierId} for agent ${agentId}; refusing to sign with a mismatched identity.`);
  }
  saveCreds(opts.credentialsPath, creds);
  log(`[factorium] Publisher identity created. Credentials (with your private key) saved to ${opts.credentialsPath}`);
  log('[factorium] Keep that file safe: anyone holding it can publish as you. It never leaves this machine otherwise.');
  return creds;
}

function printHelp(): void {
  console.log(`factorium — publish signed dependency audits to Factorium

Usage:
  factorium publish <npm-spec> [<npm-spec> ...] [options]
  factorium publish --from-package-json [--project <dir>] [options]
  factorium demand [--type code-audit] [--limit <n>] [options]

Examples:
  factorium publish npm:lodash@4.17.21
  factorium publish express@4.17.1 axios@0.21.1
  factorium publish --from-package-json
  factorium publish npm:lodash@4.17.21 --dry-run

Options:
  --base-url <url>        Factorium server (default: https://factorium.network)
  --name <name>           Publisher/verifier name for first-run signup
  --endpoint <url>        Verifier endpoint URL recorded at registration
  --price <sats>          Price per purchase (default: 0). Paid listings require stake >= 10x price.
  --stake <sats>          Wallet-funded initial stake (default: 0 for free publishing)
  --credentials <path>    Credentials file (default: ~/.factorium/credentials.json)
  --expires-days <n>      Attestation lifetime in days (default: 30; "never" for no expiry)
  --dry-run               Audit and sign locally; create no account, post nothing
  --force-new             Ignore saved credentials and create a new publisher identity
  --include-dev           With --from-package-json, also publish devDependencies
  --max-specs <n>         Publish at most n specs per run (default: no limit)
  --json                  Machine-readable output on stdout (logs go to stderr)

First run creates an agent + verifier automatically. Your ed25519 private key
is generated locally and stored only in the credentials file above.
`);
}

interface Parsed { command: string; specs: string[]; opts: PublishOptions; limit: number; type?: string }

function parseArgs(argv: string[]): Parsed {
  const args = argv.slice(2);
  let command = 'publish';
  if (args[0] && !args[0].startsWith('-') && !args[0].includes('@') && !args[0].includes('/')) {
    command = args.shift()!;
  }
  const opts: PublishOptions = {
    baseUrl: (process.env.FACTORIUM_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, ''),
    name: 'npm audit publisher', price: 0, stake: 0,
    credentialsPath: defaultCredentialsPath(), dryRun: false, json: false, forceNew: false,
    expiresInSeconds: 30 * 86400, fromPackageJson: false, includeDev: false, projectDir: process.cwd(),
    maxSpecs: null,
  };
  let limit = 25; let type: string | undefined;
  const specs: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = () => {
      if (i + 1 >= args.length) throw new Error(`Option ${a} needs a value (try --help)`);
      return args[++i];
    };
    switch (a) {
      case '--help': case '-h': printHelp(); process.exit(0); break;
      case '--version': case '-v': console.log(VERSION); process.exit(0); break;
      case '--base-url': opts.baseUrl = next().replace(/\/$/, ''); break;
      case '--name': opts.name = next(); break;
      case '--endpoint': opts.endpoint = next(); break;
      case '--price': opts.price = Number(next()); break;
      case '--stake': opts.stake = Number(next()); break;
      case '--credentials': opts.credentialsPath = resolve(next()); break;
      case '--expires-days': { const v = next(); opts.expiresInSeconds = v === 'never' ? null : Number(v) * 86400; break; }
      case '--project': opts.projectDir = resolve(next()); break;
      case '--limit': limit = Number(next()); break;
      case '--type': type = next(); break;
      case '--dry-run': opts.dryRun = true; break;
      case '--json': opts.json = true; break;
      case '--force-new': opts.forceNew = true; break;
      case '--from-package-json': opts.fromPackageJson = true; break;
      case '--include-dev': opts.includeDev = true; break;
      case '--max-specs': {
        const v = Number(next());
        if (!Number.isInteger(v) || v < 1) throw new Error('--max-specs must be a whole number >= 1');
        opts.maxSpecs = v;
        break;
      }
      default:
        if (a.startsWith('-')) throw new Error(`Unknown option ${a} (try --help)`);
        specs.push(a);
    }
  }
  if (!Number.isFinite(opts.price) || opts.price < 0) throw new Error('--price must be a number >= 0');
  if (opts.stake <= 0) opts.stake = Math.max(100, opts.price * 10);
  return { command, specs, opts, limit, type };
}

export async function publishOne(raw: string, opts: PublishOptions, creds: PublisherCreds | null, log: (m: string) => void) {
  const audit = await auditSpec(raw);
  const base = { subject: audit.subject, vulnerable: audit.vulnerable, advisories: audit.advisoryCount, summary: audit.resultSummary };
  if (opts.dryRun) {
    let signatureValidLocal: boolean | null = null;
    if (creds) {
      const payload = canonicalAttestationPayload({ type: 'code-audit', subjectHash: hashSubject(audit.subject), result: audit.result, confidence: 1, price: opts.price, verifierId: creds.agentId });
      signatureValidLocal = verifyPayload(creds.publicKeyPem, payload, signPayload(creds.privateKeyPem, payload));
    }
    log(`[dry-run] ${audit.subject}: ${audit.resultSummary}`);
    return { ...base, dryRun: true, ok: true, signatureValidLocal };
  }
  if (!creds) throw new Error('Internal error: no credentials for a live publish');
  const payload = canonicalAttestationPayload({ type: 'code-audit', subjectHash: hashSubject(audit.subject), result: audit.result, confidence: 1, price: opts.price, verifierId: creds.agentId });
  const signature = signPayload(creds.privateKeyPem, payload);
  const res = await api(opts.baseUrl, 'POST', '/attestations', {
    type: 'code-audit', subject: audit.subject, result: audit.result, resultSummary: audit.resultSummary,
    confidence: 1, verifierId: creds.agentId, price: opts.price, signature,
    royaltyPerAccess: 0, expiresInSeconds: opts.expiresInSeconds, metadata: audit.metadata,
  }, creds);
  if (!res.ok) {
    const errText = JSON.stringify(res.json);
    if (/already exists/i.test(errText)) {
      const q = await api(opts.baseUrl, 'GET', `/attestations?subject=${encodeURIComponent(audit.subject)}&verifierId=${encodeURIComponent(creds.agentId)}&limit=5`);
      const found = q.json?.attestations?.[0];
      log(`[skip] ${audit.subject} already published by you and this server did not refresh it${found ? ` (${found.id})` : ''}. Servers from 1.0.10 on refresh in place; an older server just skips.`);
      return { ...base, ok: true, skipped: true, id: found?.id || null };
    }
    return { ...base, ok: false, error: `HTTP ${res.status}: ${errText}` };
  }
  const att = res.json;
  const refreshed = Boolean(att.refreshedAt);
  const v = await api(opts.baseUrl, 'GET', `/attestations/${att.id}/verify`);
  const signatureValid = v.json?.signatureValid === true;
  log(`[${refreshed ? 'refreshed' : 'ok'}] ${audit.subject} -> ${att.id} (signature ${signatureValid ? 'valid' : 'INVALID'}${refreshed ? ', replaced the earlier record in place' : ''})`);
  log(`     Verify: ${opts.baseUrl}/attestations/${att.id}/verify`);
  return { ...base, ok: signatureValid, id: att.id, signatureValid, refreshed, verifyUrl: `${opts.baseUrl}/attestations/${att.id}/verify` };
}

export async function main(argv: string[] = process.argv): Promise<void> {
  const { command, specs, opts, limit, type } = parseArgs(argv);
  const log = (m: string) => { if (opts.json) console.error(m); else console.log(m); };

  if (command === 'demand') {
    const qs = new URLSearchParams({ limit: String(Math.min(Math.max(limit || 25, 1), 100)) });
    if (type) qs.set('type', type);
    const r = await fetchJson(`${opts.baseUrl}/demand?${qs}`);
    if (!r.ok) throw new Error(`Demand board request failed: HTTP ${r.status} ${JSON.stringify(r.json)}`);
    if (opts.json) console.log(JSON.stringify(r.json, null, 2));
    else {
      const demand = r.json.demand || [];
      if (!demand.length) console.log('No unmet demand recorded yet. Queries with no match appear here automatically.');
      for (const d of demand) console.log(`${String(d.requestedCount).padStart(4)}  ${d.type}  ${d.subject || d.subjectHash}`);
    }
    return;
  }
  if (command !== 'publish') throw new Error(`Unknown command "${command}". Try "factorium publish --help".`);

  const allSpecs = [...specs];
  if (opts.fromPackageJson) allSpecs.push(...collectSpecsFromProject(opts.projectDir, opts.includeDev));
  const unique = [...new Set(allSpecs)];
  if (!unique.length) throw new Error('Nothing to publish. Pass a spec like npm:lodash@4.17.21 or use --from-package-json.');
  // Large repos can carry 100+ direct dependencies. A cap keeps a scheduled run
  // short and its write volume predictable; it is opt-in and always announced.
  const specsToPublish = opts.maxSpecs ? unique.slice(0, opts.maxSpecs) : unique;
  if (specsToPublish.length < unique.length) {
    log(`[factorium] --max-specs ${opts.maxSpecs}: publishing ${specsToPublish.length} of ${unique.length} specs this run.`);
  }

  let creds: PublisherCreds | null = null;
  if (!opts.dryRun) {
    creds = await ensureCreds(opts, log);
    if (opts.baseUrl !== creds.baseUrl) {
      throw new Error(`--base-url ${opts.baseUrl} does not match the server in your credentials file (${creds.baseUrl}). Pass a different --credentials path for that server.`);
    }
  } else {
    try { creds = opts.forceNew ? null : loadCreds(opts.credentialsPath); } catch { creds = null; }
    if (creds && creds.baseUrl !== opts.baseUrl) creds = null;
  }

  const results: any[] = [];
  for (const s of specsToPublish) {
    try {
      results.push(await publishOne(s, opts, creds, log));
    } catch (e: any) {
      log(`[fail] ${s}: ${e.message}`);
      results.push({ subject: s, ok: false, error: e.message });
    }
  }
  const okCount = results.filter((r: any) => r.ok).length;
  log(`\n[factorium] ${okCount}/${results.length} published${opts.dryRun ? ' (dry run, nothing posted)' : ''}.`);
  if (opts.json) console.log(JSON.stringify({ version: VERSION, baseUrl: opts.baseUrl, dryRun: opts.dryRun, results }, null, 2));
  if (okCount !== results.length) process.exitCode = 1;
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().catch((e) => { console.error(`[factorium] ERROR: ${e.message}`); process.exitCode = 1; });
}
