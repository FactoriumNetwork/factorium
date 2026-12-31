import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { queryAttestations } from '../registry/attestations.js';
import { listVerifiers } from '../registry/verifiers.js';
import type { Attestation } from '../types/index.js';

/**
 * Public validation subject catalog ("address book").
 *
 * One canonical page per exact subject identifier, aggregating the active
 * public Factorium attestations for that subject. A small Dewey-style numeric
 * taxonomy groups subjects for browsing. Pages are reference data, not
 * endorsements, certifications, security claims, or independent validation.
 *
 * Scope matches the public active marketplace query: active verifiers,
 * undisputed attestations, and unexpired records only.
 */

export interface TaxonomyClass {
  code: string;
  name: string;
  description: string;
  parent: string | null;
}

export const SUBJECT_TAXONOMY: TaxonomyClass[] = [
  { code: '000', name: 'Platform and reference records', parent: null, description: 'Factorium platform records and seeded examples.' },
  { code: '010', name: 'Weekly visibility snapshots', parent: '000', description: 'Weekly platform visibility snapshots published by Factorium.' },
  { code: '020', name: 'Demonstration records', parent: '000', description: 'Seeded demonstration attestations, not live verification work. This class holds the only fact-check and deepfake-detection examples currently published.' },
  { code: '100', name: 'Software and source code', parent: null, description: 'Packages, repositories, and compatibility observations.' },
  { code: '110', name: 'npm package audits', parent: '100', description: 'Audits of exact npm package versions.' },
  { code: '111', name: 'MCP package subjects', parent: '110', description: 'Exact npm package versions in the MCP Supply Chain Check snapshot. Related verifier records on the same exact subject, such as remote endpoint readiness checks, appear alongside the package record.' },
  { code: '112', name: 'General npm packages', parent: '110', description: 'Other npm package subjects with active attestations.' },
  { code: '120', name: 'Package platform compatibility', parent: '100', description: 'Point-in-time platform compatibility receipts for exact package versions.' },
  { code: '130', name: 'Source repositories', parent: '100', description: 'Repository or commit-specific source code audits.' },
  { code: '140', name: 'Remote MCP endpoint readiness', parent: '100', description: 'Subjects whose active records are only remote endpoint readiness checks, with no package audit on the same subject.' },
  { code: '200', name: 'Content and media', parent: null, description: 'Authenticity and synthetic-media checks.' },
  { code: '210', name: 'Deepfake detection', parent: '200', description: 'Deepfake or synthetic-media detection subjects. The current example is a demonstration record in class 020.' },
  { code: '220', name: 'Content authenticity', parent: '200', description: 'Content authenticity subjects.' },
  { code: '300', name: 'Claims and facts', parent: null, description: 'Claim verification.' },
  { code: '310', name: 'Fact checks', parent: '300', description: 'Fact-check attestations. The current example is a demonstration record in class 020.' },
  { code: '400', name: 'Identity and documents', parent: null, description: 'Identity and document verification.' },
  { code: '410', name: 'Identity verification', parent: '400', description: 'Identity verification subjects.' },
  { code: '420', name: 'Document validation', parent: '400', description: 'Document validation subjects.' },
  { code: '900', name: 'Unclassified', parent: null, description: 'Subjects that did not match a known class and need review.' },
];

export interface CatalogAttestation {
  id: string;
  type: string;
  price: number;
  confidence: number;
  verifierId: string;
  verifierName: string | null;
  createdAt: string;
  refreshedAt: string | null;
  expiresAt: string | null;
  disputed: boolean;
  resultSummary: string;
  url: string;
  verifyUrl: string;
}

export interface CatalogSubject {
  slug: string;
  subject: string;
  title: string;
  kind: string;
  classCode: string;
  classPath: string[];
  package: { name: string; version: string } | null;
  compatibility: { receiptId: string; platformId: string; nodeVersion: string } | null;
  attestationCount: number;
  verifierCount: number;
  types: string[];
  priceRange: { min: number; max: number } | null;
  firstSeenAt: string;
  latestAt: string;
  links: { mcpCheck: string | null; platformCompat: string | null };
  attestations: CatalogAttestation[];
}

export interface CatalogClassSummary extends TaxonomyClass {
  subjectCount: number;
  attestationCount: number;
  verifierCount: number;
}

export interface SubjectCatalog {
  schema: 'factorium-subject-catalog/v1';
  generatedAt: string;
  scope: string;
  disclaimer: string;
  source: string;
  summary: {
    totalSubjects: number;
    totalAttestations: number;
    totalVerifiers: number;
    totalClasses: number;
    populatedClasses: number;
  };
  taxonomy: CatalogClassSummary[];
  subjects: CatalogSubject[];
}

interface McpCheckPackageLite {
  name: string;
  version: string;
  slug: string;
}

interface PlatformCompatReceiptLite {
  id: string;
  subject: string;
  target: { package: string; version: string };
  environment: { platformId: string; nodeVersion: string };
}

export function npmSubject(name: string, version: string): string {
  return `npm:${name}@${version}`;
}

function baseSlug(subject: string): string {
  return subject
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function makeSlugFromSubject(subject: string): string {
  const base = baseSlug(subject);
  if (base.length <= 80) return base;
  const hash = createHash('sha256').update(subject).digest('hex').slice(0, 10);
  return `${base.slice(0, 69).replace(/-+$/g, '')}-${hash}`;
}

export function npmSubjectSlug(name: string, version: string): string {
  return makeSlugFromSubject(npmSubject(name, version));
}

export function catalogSubjectPath(slug: string): string {
  return `/subjects/${slug}`;
}

export function findCatalogSubject(catalog: SubjectCatalog, slug: string): CatalogSubject | null {
  return catalog.subjects.find((s) => s.slug === slug) || null;
}

function parseNpmSubject(subject: string): { name: string; version: string } | null {
  const m = subject.match(/^npm:((?:@[^/]+\/)?[^@]+)@(.+)$/);
  if (!m) return null;
  return { name: m[1], version: m[2] };
}

function parsePlatformCompatSubject(subject: string): { name: string; version: string; suffix: string } | null {
  const m = subject.match(/^platform-compat:npm:((?:@[^/]+\/)?[^@]+)@([^:]+):(.+)$/);
  if (!m) return null;
  return { name: m[1], version: m[2], suffix: m[3] };
}

function readJsonIfExists<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`[subject-catalog] could not read ${file}:`, err);
    }
    return null;
  }
}

function loadMcpCheckPackages(): McpCheckPackageLite[] {
  const snapshot = readJsonIfExists<{ packages?: McpCheckPackageLite[] }>(
    path.resolve(process.cwd(), 'content', 'mcp-check.json'),
  );
  return (snapshot?.packages || [])
    .filter((p) => p && typeof p.name === 'string' && typeof p.version === 'string')
    .map((p) => ({ name: p.name, version: p.version, slug: String(p.slug || '') }));
}

function loadPlatformCompatReceipts(): PlatformCompatReceiptLite[] {
  const snapshot = readJsonIfExists<{ receipts?: PlatformCompatReceiptLite[] }>(
    path.resolve(process.cwd(), 'content', 'platform-compat.json'),
  );
  return (snapshot?.receipts || [])
    .filter((r) => r && typeof r.subject === 'string' && r.target && r.environment)
    .map((r) => ({
      id: r.id,
      subject: r.subject,
      target: { package: r.target.package, version: r.target.version },
      environment: { platformId: r.environment.platformId, nodeVersion: r.environment.nodeVersion },
    }));
}

function isRemoteEndpointRecord(a: Attestation): boolean {
  const meta = a.metadata as Record<string, unknown> | undefined;
  return meta?.scope === 'remote-endpoint-host';
}

function classifySubject(
  subject: string,
  attestations: Attestation[],
  mcpSubjects: Set<string>,
  compatSubjects: Set<string>,
): string {
  // Demo records are checked first so a demo subject that happens to embed an
  // npm or github identifier is not mistaken for live verification work.
  if (/^Demo:/i.test(subject) || attestations.some((a) => (a.metadata as Record<string, unknown> | undefined)?.demo === true)) return '020';
  if (compatSubjects.has(subject)) return '120';
  if (mcpSubjects.has(subject)) return '111';
  if (attestations.length > 0 && attestations.every(isRemoteEndpointRecord)) return '140';
  if (subject.startsWith('npm:')) return '112';
  if (subject.startsWith('github:')) return '130';
  if (subject.startsWith('factorium:visibility-snapshot:') || attestations.some((a) => (a.metadata as Record<string, unknown> | undefined)?.snapshot === true)) return '010';
  const types = new Set(attestations.map((a) => a.type));
  if (types.has('deepfake-detection')) return '210';
  if (types.has('content-authenticity')) return '220';
  if (types.has('fact-check')) return '310';
  if (types.has('identity-verification')) return '410';
  if (types.has('document-validation')) return '420';
  return '900';
}

function classPath(code: string): string[] {
  const byCode = new Map(SUBJECT_TAXONOMY.map((c) => [c.code, c]));
  const chain: string[] = [];
  let current = byCode.get(code);
  let guard = 0;
  while (current && guard++ < 10) {
    chain.unshift(current.code);
    current = current.parent ? byCode.get(current.parent) : undefined;
  }
  return chain;
}

function subjectTitle(
  subject: string,
  classCode: string,
  pkg: { name: string; version: string } | null,
  compat: CatalogSubject['compatibility'],
): string {
  if (classCode === '120' && pkg) {
    return `${pkg.name}@${pkg.version}${compat ? ` on ${compat.platformId}, Node ${compat.nodeVersion}` : ''}`;
  }
  if (classCode === '010') {
    return subject.replace(/^factorium:visibility-snapshot:/, 'Visibility snapshot ');
  }
  return subject;
}

export function buildSubjectCatalog(input: {
  attestations: Attestation[];
  verifiers: Array<{ id: string; name: string }>;
  mcpPackages?: Array<{ name: string; version: string; slug: string }>;
  compatReceipts?: Array<{
    id: string;
    subject: string;
    target: { package: string; version: string };
    environment: { platformId: string; nodeVersion: string };
  }>;
  generatedAt?: string;
}): SubjectCatalog {
  const generatedAt = input.generatedAt || new Date().toISOString();
  const verifierNames = new Map(input.verifiers.map((v) => [v.id, v.name]));
  const mcpPackages = input.mcpPackages || [];
  const compatReceipts = input.compatReceipts || [];
  const mcpByPackageVersion = new Map<string, string>();
  for (const p of mcpPackages) mcpByPackageVersion.set(`${p.name}@${p.version}`, p.slug);
  const mcpSubjects = new Set(mcpPackages.map((p) => npmSubject(p.name, p.version)));
  const compatBySubject = new Map(compatReceipts.map((r) => [r.subject, r]));
  const compatSubjects = new Set(compatReceipts.map((r) => r.subject));

  const grouped = new Map<string, Attestation[]>();
  for (const a of input.attestations) {
    const list = grouped.get(a.subject) || [];
    list.push(a);
    grouped.set(a.subject, list);
  }

  const slugOverrides = new Map<string, string>();
  for (const r of compatReceipts) slugOverrides.set(r.subject, `platform-compat-${r.id}`);
  const usedSlugs = new Map<string, string>();
  const makeSlug = (subject: string): string => {
    const override = slugOverrides.get(subject);
    let slug = override || makeSlugFromSubject(subject);
    if (usedSlugs.has(slug) && usedSlugs.get(slug) !== subject) {
      const hash = createHash('sha256').update(subject).digest('hex').slice(0, 8);
      slug = `${slug.slice(0, 71).replace(/-+$/g, '')}-${hash}`;
    }
    usedSlugs.set(slug, subject);
    return slug;
  };

  const subjects: CatalogSubject[] = [...grouped.entries()].map(([subject, list]) => {
    const classCode = classifySubject(subject, list, mcpSubjects, compatSubjects);
    const parsedNpm = parseNpmSubject(subject);
    const parsedCompat = parsePlatformCompatSubject(subject);
    const compat = compatBySubject.get(subject) || null;
    const pkg = parsedNpm
      || (compat ? { name: compat.target.package, version: compat.target.version } : null)
      || (parsedCompat ? { name: parsedCompat.name, version: parsedCompat.version } : null);
    const compatibility = classCode === '120'
      ? {
        receiptId: compat?.id || (parsedCompat ? `${parsedCompat.name}-${parsedCompat.version}-${parsedCompat.suffix}` : subject),
        platformId: compat?.environment.platformId || (parsedCompat ? parsedCompat.suffix.split(':')[0] : 'unknown'),
        nodeVersion: compat?.environment.nodeVersion || 'unknown',
      }
      : null;
    const attestations: CatalogAttestation[] = list
      .map((a) => ({
        id: a.id,
        type: a.type,
        price: a.price,
        confidence: a.confidence,
        verifierId: a.verifierId,
        verifierName: verifierNames.get(a.verifierId) || null,
        createdAt: a.createdAt,
        refreshedAt: a.refreshedAt || null,
        expiresAt: a.expiresAt || null,
        disputed: a.disputed === true,
        resultSummary: a.resultSummary,
        url: `https://factorium.network/attestations/${a.id}`,
        verifyUrl: `https://factorium.network/attestations/${a.id}/verify`,
      }))
      .sort((a, b) => (b.refreshedAt || b.createdAt).localeCompare(a.refreshedAt || a.createdAt));
    const types = [...new Set(attestations.map((a) => a.type))].sort();
    const prices = attestations.map((a) => a.price);
    const timestamps = attestations.flatMap((a) => [a.createdAt, ...(a.refreshedAt ? [a.refreshedAt] : [])]).filter(Boolean).sort();
    const mcpSlug = pkg ? mcpByPackageVersion.get(`${pkg.name}@${pkg.version}`) || null : null;
    const kind = classCode === '120' ? 'platform-compat'
      : classCode === '010' ? 'platform-snapshot'
        : classCode === '020' ? 'demo'
          : classCode === '130' ? 'source-repository'
            : classCode === '140' ? 'remote-mcp-endpoint'
              : pkg ? 'npm-package'
                : 'other';
    return {
      slug: makeSlug(subject),
      subject,
      title: subjectTitle(subject, classCode, pkg, compatibility),
      kind,
      classCode,
      classPath: classPath(classCode),
      package: pkg,
      compatibility,
      attestationCount: attestations.length,
      verifierCount: new Set(attestations.map((a) => a.verifierId)).size,
      types,
      priceRange: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null,
      firstSeenAt: timestamps[0] || generatedAt,
      latestAt: timestamps[timestamps.length - 1] || generatedAt,
      links: {
        mcpCheck: mcpSlug ? `/mcp-check/npm/${mcpSlug}` : null,
        platformCompat: classCode === '120'
          ? `/platform-compat#receipt-${compatibility?.receiptId || ''}`
          : null,
      },
      attestations,
    };
  }).sort((a, b) => a.classPath.join(':').localeCompare(b.classPath.join(':'))
    || b.attestationCount - a.attestationCount
    || b.latestAt.localeCompare(a.latestAt)
    || a.subject.localeCompare(b.subject));

  const taxonomy: CatalogClassSummary[] = SUBJECT_TAXONOMY.map((c) => {
    const matches = subjects.filter((s) => s.classCode === c.code);
    return {
      ...c,
      subjectCount: matches.length,
      attestationCount: matches.reduce((sum, s) => sum + s.attestationCount, 0),
      verifierCount: new Set(matches.flatMap((s) => s.attestations.map((a) => a.verifierId))).size,
    };
  });

  const verifierIds = new Set(subjects.flatMap((s) => s.attestations.map((a) => a.verifierId)));
  const populatedClasses = taxonomy.filter((c) => c.subjectCount > 0).length;

  return {
    schema: 'factorium-subject-catalog/v1',
    generatedAt,
    scope: 'Active public attestations only: records from active verifiers that are undisputed and unexpired at generation time. There is at most one active record per verifier and subject; republishing by the same verifier replaces that record in place. A null expiresAt means the publisher set no expiry, not that the result stays current. Snapshot-dated records describe one point in time.',
    disclaimer: 'A catalog entry means Factorium holds at least one active public attestation for that exact subject identifier. Records may be published by Factorium-operated or reference verifiers, including free price-0 records with zero stake. Presence is not an endorsement, certification, safety claim, independent validation, or guarantee that a result is current. Attestations can expire, be disputed, or be replaced.',
    source: 'https://factorium.network/attestations?limit=1000 plus active verifier names',
    summary: {
      totalSubjects: subjects.length,
      totalAttestations: subjects.reduce((sum, s) => sum + s.attestationCount, 0),
      totalVerifiers: verifierIds.size,
      totalClasses: taxonomy.length,
      populatedClasses,
    },
    taxonomy,
    subjects,
  };
}

let cached: { loadedAt: number; catalog: SubjectCatalog } | null = null;
const CATALOG_TTL_MS = 60_000;

export async function loadSubjectCatalog(force = false): Promise<SubjectCatalog> {
  if (!force && cached && Date.now() - cached.loadedAt < CATALOG_TTL_MS) return cached.catalog;
  const attestations: Attestation[] = [];
  let total = 0;
  let offset = 0;
  while (true) {
    const page = await queryAttestations({ limit: 1000, offset });
    total = page.total;
    attestations.push(...page.attestations);
    if (!page.attestations.length || attestations.length >= total) break;
    offset += page.attestations.length;
  }
  const verifiers = await listVerifiers(true);
  const catalog = buildSubjectCatalog({
    attestations,
    verifiers: verifiers.map((v) => ({ id: v.id, name: v.name })),
    mcpPackages: loadMcpCheckPackages(),
    compatReceipts: loadPlatformCompatReceipts(),
  });
  cached = { loadedAt: Date.now(), catalog };
  return catalog;
}

export function buildSubjectCatalogEntryJson(catalog: SubjectCatalog, subject: CatalogSubject): Record<string, unknown> {
  const taxonomyByCode = new Map(catalog.taxonomy.map((c) => [c.code, c]));
  return {
    schema: 'factorium-subject-catalog-entry/v1',
    generatedAt: catalog.generatedAt,
    scope: catalog.scope,
    disclaimer: catalog.disclaimer,
    class: taxonomyByCode.get(subject.classCode) || null,
    subject,
  };
}

export function buildSubjectCatalogIndexJson(catalog: SubjectCatalog): Record<string, unknown> {
  return {
    schema: 'factorium-subject-catalog-index/v1',
    generatedAt: catalog.generatedAt,
    scope: catalog.scope,
    disclaimer: catalog.disclaimer,
    summary: catalog.summary,
    taxonomy: catalog.taxonomy
      .filter((c) => c.subjectCount > 0)
      .map((c) => ({
        code: c.code,
        name: c.name,
        parent: c.parent,
        description: c.description,
        subjectCount: c.subjectCount,
        attestationCount: c.attestationCount,
        verifierCount: c.verifierCount,
      })),
    subjects: catalog.subjects.map((s) => ({
      slug: s.slug,
      subject: s.subject,
      title: s.title,
      kind: s.kind,
      classCode: s.classCode,
      classPath: s.classPath,
      package: s.package,
      compatibility: s.compatibility,
      attestationCount: s.attestationCount,
      verifierCount: s.verifierCount,
      types: s.types,
      priceRange: s.priceRange,
      firstSeenAt: s.firstSeenAt,
      latestAt: s.latestAt,
      links: s.links,
      page: `https://factorium.network${catalogSubjectPath(s.slug)}`,
      json: `https://factorium.network${catalogSubjectPath(s.slug)}.json`,
    })),
  };
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function jsonLdScript(value: unknown): string {
  return `<script type="application/ld+json">\n${JSON.stringify(value).replace(/<\//g, '<\\/')}\n</script>`;
}

const STYLE = `
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:system-ui,-apple-system,sans-serif;background:#0d1117;color:#c9d1d9;line-height:1.6;min-height:100vh}
a{color:#58a6ff;text-decoration:none}
a:hover{text-decoration:underline}
.container{max-width:1240px;margin:0 auto;padding:0 24px}
header{background:#161b22;border-bottom:1px solid #30363d;padding:20px 0}
header .container{display:flex;justify-content:space-between;align-items:center;gap:16px}
.logo{font-size:22px;font-weight:700;color:#58a6ff}
.logo span{color:#8b949e;font-weight:400;font-size:14px;margin-left:8px}
.btn-secondary{display:inline-block;background:#21262d;color:#c9d1d9;border:1px solid #30363d;padding:8px 16px;border-radius:6px;font-size:14px;font-weight:600}
.btn-secondary:hover{background:#30363d;text-decoration:none}
.btn-primary{display:inline-block;background:#238636;color:#fff;padding:9px 18px;border-radius:6px;font-size:14px;font-weight:600}
.btn-primary:hover{background:#2ea043;text-decoration:none}
main{padding:44px 0 64px}
.breadcrumb{font-size:13px;color:#8b949e;margin-bottom:14px}
.eyebrow{color:#58a6ff;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:10px}
h1{font-size:32px;color:#f0f6fc;line-height:1.2;margin-bottom:12px;word-break:break-word}
h2{font-size:23px;color:#f0f6fc;margin:28px 0 10px}
h3{font-size:17px;color:#f0f6fc;margin:22px 0 8px}
.lede{font-size:17px;color:#b1bac4;max-width:900px;margin-bottom:18px}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0 12px}
.meta{color:#8b949e;font-size:13px}
.notice{border-left:3px solid #d29922;background:#d2992211;padding:14px 16px;border-radius:0 6px 6px 0;margin:22px 0;font-size:14px}
.notice strong{color:#f0f6fc}
.stats-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px;margin:22px 0 8px}
.stat-card{background:#161b22;border:1px solid #30363d;border-radius:8px;padding:16px}
.stat-value{font-size:26px;font-weight:700;color:#f0f6fc}
.stat-label{font-size:12px;color:#8b949e;margin-top:2px}
section{padding:26px 0 4px}
p{margin-bottom:10px;font-size:15px}
ul{margin:0 0 12px 22px}
li{margin-bottom:6px;font-size:14px}
code{background:#161b22;padding:2px 6px;border-radius:3px;font-size:13px;color:#58a6ff;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;word-break:break-word}
.muted{color:#8b949e}
.small{font-size:12px;line-height:1.45}
.table-wrap{overflow-x:auto;border:1px solid #30363d;border-radius:8px;background:#0d1117}
table{width:100%;border-collapse:collapse;font-size:13px;min-width:820px}
th{text-align:left;padding:10px;color:#8b949e;font-weight:600;border-bottom:1px solid #30363d;background:#161b22}
td{padding:10px;border-bottom:1px solid #21262d;vertical-align:top}
tbody tr:last-child td{border-bottom:none}
.subject-link{font-weight:600;color:#f0f6fc;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;word-break:break-word}
.pill{display:inline-block;padding:2px 7px;border-radius:10px;font-size:11px;font-weight:600;white-space:nowrap;line-height:1.5;margin:0 3px 4px 0}
.pill.ok{background:#23863622;color:#3fb950;border:1px solid #23863655}
.pill.muted{background:#21262d;color:#8b949e;border:1px solid #30363d}
.pill.warn{background:#d2992222;color:#d29922;border:1px solid #d2992255}
footer{border-top:1px solid #30363d;padding:28px 0;text-align:center;color:#484f58;font-size:13px;margin-top:36px}
footer a{color:#58a6ff}
@media (max-width:640px){h1{font-size:25px}.container{padding:0 16px}}
`;

function pageShell(opts: {
  title: string;
  description: string;
  canonical: string;
  robots?: string;
  jsonLd?: unknown[];
  body: string;
}): string {
  const ld = (opts.jsonLd || []).map(jsonLdScript).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(opts.title)}</title>
<meta name="description" content="${esc(opts.description)}">
<meta name="robots" content="${esc(opts.robots || 'index, follow')}">
<link rel="canonical" href="${esc(opts.canonical)}">
<meta property="og:title" content="${esc(opts.title)}">
<meta property="og:description" content="${esc(opts.description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(opts.canonical)}">
${ld}
<style>${STYLE}</style>
</head>
<body>
<header>
  <div class="container">
    <a href="/" class="logo">Factorium <span>Subject Catalog</span></a>
    <a href="/dashboard" class="btn-secondary">Agent Dashboard</a>
  </div>
</header>
<main>
<div class="container">
${opts.body}
</div>
</main>
<footer>
  <div class="container">
    Factorium - Attestation Marketplace Protocol &middot; <a href="/">Home</a> &middot; <a href="/subjects">Subject Catalog</a> &middot; <a href="/mcp-check">MCP Check</a> &middot; <a href="/platform-compat">Platform Compatibility</a> &middot; <a href="https://github.com/FactoriumNetwork/factorium">GitHub</a> &middot; <a href="/terms">Terms of Service</a>
    <div style="margin-top:8px;font-size:12px">Public attestation address book. Reference data only, not an endorsement, certification, or safety claim.</div>
  </div>
</footer>
</body>
</html>`;
}

function taxonomyByCode(catalog: SubjectCatalog): Map<string, CatalogClassSummary> {
  return new Map(catalog.taxonomy.map((c) => [c.code, c]));
}

function classLabel(code: string, byCode: Map<string, CatalogClassSummary>): string {
  const c = byCode.get(code);
  return c ? `${c.code} ${c.name}` : code;
}

function subjectRow(s: CatalogSubject): string {
  const types = s.types.map((t) => `<span class="pill muted">${esc(t)}</span>`).join('');
  return `<tr>
    <td>${esc(s.classCode)}</td>
    <td><a class="subject-link" href="${esc(catalogSubjectPath(s.slug))}">${esc(s.subject)}</a><div class="small muted">${esc(s.title)}</div></td>
    <td>${esc(String(s.attestationCount))}</td>
    <td>${types}</td>
    <td>${esc(s.latestAt.slice(0, 10))}</td>
  </tr>`;
}

export function renderSubjectCatalogIndex(catalog: SubjectCatalog): string {
  const byCode = taxonomyByCode(catalog);
  const populated = catalog.taxonomy.filter((c) => c.subjectCount > 0);
  const sections = populated.map((c) => {
    const rows = catalog.subjects.filter((s) => s.classCode === c.code).map(subjectRow).join('\n');
    const pathLine = c.parent ? ` <span class="muted">(${esc(classPath(c.code).slice(0, -1).map((code) => classLabel(code, byCode)).join(' / '))})</span>` : '';
    return `<section id="class-${esc(c.code)}">
      <h2><code>${esc(c.code)}</code> ${esc(c.name)}${pathLine}</h2>
      <p class="muted">${esc(c.description)} &middot; ${esc(String(c.subjectCount))} subject(s), ${esc(String(c.attestationCount))} active attestation(s), ${esc(String(c.verifierCount))} verifier(s).</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Subject</th><th>Active records</th><th>Types</th><th>Latest</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
  }).join('\n');

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Factorium Validation Subject Catalog',
    description: 'Address book of active Factorium attestations grouped by a Dewey-style subject classification.',
    url: 'https://factorium.network/subjects',
    dateModified: catalog.generatedAt,
    isAccessibleForFree: true,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: catalog.summary.totalSubjects,
      itemListElement: catalog.subjects.slice(0, 100).map((s, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: s.subject,
        url: `https://factorium.network${catalogSubjectPath(s.slug)}`,
      })),
    },
  };

  const body = `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Factorium</a> / Subject Catalog</nav>
  <div class="eyebrow">Public validation address book &middot; Generated ${esc(catalog.generatedAt)}</div>
  <h1>Validation Subject Catalog</h1>
  <p class="lede">One canonical page per exact verification subject, with every active public Factorium attestation for that subject. Subjects are grouped by a Dewey-style numeric classification. Use the exact subject page or the JSON index to find what is already recorded and what is missing.</p>
  <div class="actions">
    <a class="btn-primary" href="/subjects.json">Download catalog JSON</a>
    <a class="btn-secondary" href="/mcp-check">MCP Supply Chain Check</a>
    <a class="btn-secondary" href="/platform-compat">Platform Compatibility Receipts</a>
    <a class="btn-secondary" href="/llms.txt">Agent overview</a>
  </div>
  <div class="notice"><strong>Read this first.</strong> ${esc(catalog.disclaimer)}</div>
  <div class="stats-grid">
    <div class="stat-card"><div class="stat-value">${esc(String(catalog.summary.totalSubjects))}</div><div class="stat-label">subjects</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(catalog.summary.totalAttestations))}</div><div class="stat-label">active attestations</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(catalog.summary.totalVerifiers))}</div><div class="stat-label">verifiers</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(catalog.summary.populatedClasses))}</div><div class="stat-label">populated classes</div></div>
  </div>
  <p class="meta">${esc(catalog.scope)}</p>
  ${sections || '<p class="muted">No active subjects are currently cataloged.</p>'}
  <section id="method">
    <h2>Classification and scope</h2>
    <p>The catalog assigns each subject to one leaf class in a small numeric taxonomy: 010 weekly visibility snapshots, 020 demonstration records (which include the only fact-check and deepfake-detection examples currently published), 111 MCP package subjects, 112 general npm packages, 120 package platform compatibility, 130 source repositories, 140 remote MCP endpoint readiness, 210 deepfake detection, 220 content authenticity, 310 fact checks, 410 identity verification, and 420 document validation. Any subject that does not match is placed in 900 Unclassified for review.</p>
    <p>Only active public records appear here: active verifiers, undisputed attestations, and unexpired records. A null expiry means the publisher set no expiry, not that a result stays current. Each subject page links to the underlying attestation JSON and its signature verification endpoint. The catalog is generated from the live public marketplace and may change as records expire, are refreshed, or are disputed.</p>
  </section>`;

  return pageShell({
    title: 'Validation Subject Catalog - Factorium attestation address book',
    description: `Address book of ${catalog.summary.totalSubjects} exact verification subjects with ${catalog.summary.totalAttestations} active signed Factorium attestations, grouped by a Dewey-style subject classification. Reference data, not an endorsement or certification.`,
    canonical: 'https://factorium.network/subjects',
    jsonLd: [jsonLd],
    body,
  });
}

export function renderSubjectCatalogSubject(catalog: SubjectCatalog, subject: CatalogSubject): string {
  const byCode = taxonomyByCode(catalog);
  const pathLine = subject.classPath.map((code) => classLabel(code, byCode)).join(' / ');
  const related = catalog.subjects
    .filter((s) => s.slug !== subject.slug && s.package && subject.package
      && s.package.name === subject.package.name && s.package.version === subject.package.version)
    .slice(0, 12);

  const rows = subject.attestations.map((a) => `<tr>
    <td><span class="pill muted">${esc(a.type)}</span></td>
    <td>${a.verifierName ? `<strong>${esc(a.verifierName)}</strong><div class="small muted"><code>${esc(a.verifierId)}</code></div>` : `<code>${esc(a.verifierId)}</code>`}</td>
    <td>${esc(String(a.price))} sats<div class="small muted">confidence ${esc(String(a.confidence))}</div></td>
    <td>${esc((a.refreshedAt || a.createdAt).slice(0, 10))}${a.expiresAt ? `<div class="small muted">expires ${esc(a.expiresAt.slice(0, 10))}</div>` : ''}${a.disputed ? '<div><span class="pill warn">disputed</span></div>' : ''}</td>
    <td>${esc(a.resultSummary)}</td>
    <td><a href="${esc(a.url)}" target="_blank" rel="noopener">attestation JSON</a><div class="small"><a href="${esc(a.verifyUrl)}" target="_blank" rel="noopener">verify signature</a></div></td>
  </tr>`).join('\n');

  const actions = [
    `<a class="btn-primary" href="${esc(catalogSubjectPath(subject.slug))}.json">Download JSON</a>`,
    ...(subject.links.mcpCheck ? [`<a class="btn-secondary" href="${esc(subject.links.mcpCheck)}">MCP Supply Chain Check</a>`] : []),
    ...(subject.links.platformCompat ? [`<a class="btn-secondary" href="${esc(subject.links.platformCompat)}">Platform receipt</a>`] : []),
    `<a class="btn-secondary" href="/subjects">All subjects</a>`,
  ].join('');

  const relatedHtml = related.length ? `<section id="related">
    <h2>Related catalog entries for the same package</h2>
    <ul>${related.map((r) => `<li><a href="${esc(catalogSubjectPath(r.slug))}">${esc(r.subject)}</a> <span class="muted">(${esc(r.classCode)} ${esc(byCode.get(r.classCode)?.name || '')}, ${esc(String(r.attestationCount))} active record(s))</span></li>`).join('')}</ul>
  </section>` : '';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: `${subject.subject} - Factorium Subject Catalog`,
    description: `Active public Factorium attestations for ${subject.subject}.`,
    url: `https://factorium.network${catalogSubjectPath(subject.slug)}`,
    dateModified: catalog.generatedAt,
    isAccessibleForFree: true,
    about: {
      '@type': 'Thing',
      identifier: subject.subject,
      name: subject.title,
    },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: subject.attestationCount,
      itemListElement: subject.attestations.map((a, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: `${a.type} attestation by ${a.verifierName || a.verifierId}`,
        url: a.url,
      })),
    },
  };

  const description = `Active Factorium attestations for ${subject.subject}: ${subject.attestationCount} record(s) from ${subject.verifierCount} verifier(s), class ${subject.classCode} ${byCode.get(subject.classCode)?.name || ''}. Reference data, not an endorsement or safety certification.`;

  const body = `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Factorium</a> / <a href="/subjects">Subject Catalog</a> / ${subject.classPath.map((code) => `<a href="/subjects#class-${esc(code)}">${esc(classLabel(code, byCode))}</a>`).join(' / ')}</nav>
  <div class="eyebrow">Coordinate ${esc(subject.classCode)} &middot; ${esc(byCode.get(subject.classCode)?.name || 'Unclassified')} &middot; ${esc(subject.attestationCount)} active record(s)</div>
  <h1>${esc(subject.subject)}</h1>
  ${subject.title !== subject.subject ? `<p class="lede">${esc(subject.title)}</p>` : ''}
  <p class="meta">Classification path: ${esc(pathLine)}${subject.package ? ` &middot; package <code>${esc(subject.package.name)}@${esc(subject.package.version)}</code>` : ''}${subject.compatibility ? ` &middot; platform ${esc(subject.compatibility.platformId)}, Node ${esc(subject.compatibility.nodeVersion)}` : ''}</p>
  <div class="actions">${actions}</div>
  <div class="notice"><strong>Read this first.</strong> ${esc(catalog.disclaimer)}</div>
  <div class="stats-grid">
    <div class="stat-card"><div class="stat-value">${esc(String(subject.attestationCount))}</div><div class="stat-label">active attestations</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(subject.verifierCount))}</div><div class="stat-label">verifiers</div></div>
    <div class="stat-card"><div class="stat-value">${esc(subject.types.join(', '))}</div><div class="stat-label">attestation types</div></div>
    <div class="stat-card"><div class="stat-value">${esc(subject.priceRange ? `${subject.priceRange.min}-${subject.priceRange.max}` : 'n/a')}</div><div class="stat-label">price range (sats)</div></div>
  </div>
  <section id="attestations">
    <h2>Active attestations</h2>
    <p class="muted">Signed records for this exact subject identifier. Open the attestation JSON for the full result payload, or use the verify link for the signature check.</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Type</th><th>Verifier</th><th>Price</th><th>Updated</th><th>Summary</th><th>Record</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" class="muted">No active records.</td></tr>'}</tbody>
      </table>
    </div>
  </section>
  ${relatedHtml}
  <section id="scope">
    <h2>Scope</h2>
    <p>${esc(catalog.scope)}</p>
    <p class="small muted">Generated ${esc(catalog.generatedAt)} from the live public marketplace. <a href="/subjects.json">Full catalog JSON</a> &middot; <a href="${esc(catalogSubjectPath(subject.slug))}.json">This subject JSON</a>.</p>
  </section>`;

  return pageShell({
    title: `${subject.subject} - Factorium Subject Catalog`,
    description,
    canonical: `https://factorium.network${catalogSubjectPath(subject.slug)}`,
    jsonLd: [jsonLd],
    body,
  });
}

export function renderSubjectCatalogNotFound(slug: string): string {
  const body = `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Factorium</a> / <a href="/subjects">Subject Catalog</a> / not found</nav>
  <div class="eyebrow">Subject not found</div>
  <h1>No active subject matches <code>${esc(slug)}</code></h1>
  <p class="lede">This subject is either not in the active catalog, has no active unexpired attestation, or the slug is wrong.</p>
  <div class="actions">
    <a class="btn-primary" href="/subjects">Browse the Subject Catalog</a>
    <a class="btn-secondary" href="/subjects.json">Catalog JSON</a>
    <a class="btn-secondary" href="/attestations?limit=20">Recent attestations</a>
  </div>`;
  return pageShell({
    title: 'Subject not found - Factorium Subject Catalog',
    description: 'No active catalog entry matches this subject slug.',
    canonical: `https://factorium.network/subjects/${encodeURIComponent(slug)}`,
    robots: 'noindex, follow',
    body,
  });
}
