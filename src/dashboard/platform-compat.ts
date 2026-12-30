import fs from 'fs';
import path from 'path';

/**
 * Platform Compatibility Receipts.
 *
 * Snapshot lives in content/platform-compat.json (git-versioned, produced by
 * tools/platform-compat.mjs from GitHub-hosted probe artifacts). Each receipt
 * links to its signed Factorium `custom` attestation. These are point-in-time
 * observations, not security certifications or endorsements.
 */

export interface PlatformCompatTarget {
  id: string;
  package: string;
  version: string;
}

export interface PlatformCompatEnvironment {
  platformId: string;
  os: string;
  osRelease?: string;
  arch: string;
  nodeVersion: string;
  nodeMajor: number;
  npmVersion: string | null;
  hosting?: string;
  runnerOs?: string | null;
  runnerImage?: string | null;
  ci?: string | null;
}

export interface PlatformCompatCliCheck {
  attempted: boolean;
  ok?: boolean | null;
  exitCode?: number | null;
  timedOut?: boolean;
  durationMs?: number;
  command?: string;
  args?: string[];
  binName?: string | null;
  reason?: string;
  stdoutSnippet?: string;
  stderrSnippet?: string;
}

export interface PlatformCompatMcpCheck {
  attempted: boolean;
  ok?: boolean | null;
  timedOut?: boolean;
  durationMs?: number;
  command?: string;
  args?: string[];
  protocolVersion?: string | null;
  serverInfo?: { name?: string; version?: string } | null;
  capabilities?: Record<string, unknown> | null;
  toolCount?: number | null;
  toolNames?: string[];
  toolSchemaHash?: string | null;
  error?: string | null;
  reason?: string;
  stderrSnippet?: string;
  stderrSha256?: string | null;
}

export interface PlatformCompatChecks {
  installOk: boolean;
  installedVersion: string | null;
  declaredEngine: string | null;
  engineSatisfied: boolean | null;
  cli: {
    attempted: boolean;
    ok: boolean | null;
    exitCode: number | null;
    timedOut: boolean;
  } | null;
  mcp: {
    attempted: boolean;
    ok: boolean | null;
    timedOut: boolean;
    protocolVersion: string | null;
    serverName: string | null;
    serverVersion: string | null;
    toolCount: number | null;
    error: string | null;
  } | null;
  overall: string;
}

export interface PlatformCompatAttestation {
  id: string;
  verifierId: string;
  subject: string;
  type: string;
  price: number;
  confidence: number;
  resultSummary: string;
  url: string;
  verifyUrl: string;
  signatureVerified: boolean;
  createdAt: string | null;
  refreshedAt: string | null;
  expiresAt?: string | null;
}

export interface PlatformCompatObservation {
  schema: string;
  observedAt: string;
  target: PlatformCompatTarget;
  environment: PlatformCompatEnvironment;
  installation: {
    spec: string;
    command: string;
    ignoreScripts: boolean;
    ok: boolean;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    installedVersion: string | null;
    declaredEngines?: { node?: string } | null;
    engineSatisfied: boolean | null;
    declaredInstallScripts?: string[];
    stdoutSnippet?: string;
    stderrSnippet?: string;
  };
  cli: PlatformCompatCliCheck | null;
  mcp: PlatformCompatMcpCheck | null;
  coverage?: {
    tested?: string[];
    notTested?: string[];
    expiryDays?: number;
    requiredRetests?: string[];
  };
  limitations?: string[];
  scope?: string;
}

export interface PlatformCompatArtifact {
  registry: string;
  package: string;
  version: string;
  tarball: string;
  integrity: string | null;
  shasum: string | null;
  resolvedAt: string;
}

export interface PlatformCompatReceipt {
  id: string;
  subject: string;
  target: PlatformCompatTarget;
  artifact?: PlatformCompatArtifact | null;
  environment: PlatformCompatEnvironment;
  checks: PlatformCompatChecks;
  validityDays?: number;
  expiresAt?: string | null;
  observation: PlatformCompatObservation;
  attestation: PlatformCompatAttestation | null;
}

export interface PlatformCompatSnapshot {
  schema: string;
  generatedAt: string;
  probeDate: string | null;
  disclaimer: string;
  scope?: {
    install?: string;
    cli?: string;
    mcp?: string;
    noCredentials?: boolean;
    expiryDays?: number;
    requiredRetests?: string[];
    artifactIntegrity?: string;
    notTested?: string[];
  };
  artifacts?: Record<string, PlatformCompatArtifact>;
  verifier: {
    id: string;
    name: string;
    endpoint: string;
    publicKey?: string;
    page?: string;
  } | null;
  publishedAt?: string | null;
  summary: Record<string, number>;
  receipts: PlatformCompatReceipt[];
}

let cached: { mtimeMs: number; snapshot: PlatformCompatSnapshot } | null = null;

export function loadPlatformCompatSnapshot(): PlatformCompatSnapshot | null {
  try {
    const file = path.resolve(process.cwd(), 'content', 'platform-compat.json');
    const stat = fs.statSync(file);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.snapshot;
    const snapshot = JSON.parse(fs.readFileSync(file, 'utf8')) as PlatformCompatSnapshot;
    cached = { mtimeMs: stat.mtimeMs, snapshot };
    return snapshot;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[platform-compat] could not load content/platform-compat.json:', err);
    }
    return null;
  }
}

export function findPlatformCompatReceipts(
  snapshot: PlatformCompatSnapshot | null,
  packageName: string,
  version: string,
): PlatformCompatReceipt[] {
  if (!snapshot) return [];
  return snapshot.receipts.filter(
    (r) => r.target.package === packageName && r.target.version === version,
  );
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function packageSlug(name: string): string {
  return name.replace(/^@/, '').replace(/\//g, '-').toLowerCase();
}

function environmentLabel(env: PlatformCompatEnvironment): string {
  const platform = env.platformId === 'windows-x64'
    ? 'Windows x64'
    : env.platformId === 'linux-x64'
      ? 'Linux x64'
      : env.platformId;
  return `${platform} &middot; Node ${env.nodeVersion}`;
}

function checkPill(ok: boolean | null | undefined, label: string, title?: string): string {
  const cls = ok === true ? 'ok' : ok === false ? 'bad' : 'muted';
  const text = ok === true ? 'OK' : ok === false ? 'failed' : 'n/a';
  const titleAttr = title ? ` title="${esc(title)}"` : '';
  return `<span class="pill ${cls}"${titleAttr}>${esc(label)}: ${esc(text)}</span>`;
}

function checksSummaryHtml(r: PlatformCompatReceipt): string {
  const c = r.checks;
  const bits: string[] = [];
  bits.push(checkPill(c.installOk, 'install', c.installOk ? 'npm install with --ignore-scripts succeeded' : 'npm install failed'));
  if (c.engineSatisfied === false) {
    bits.push(`<span class="pill warn" title="The package declares a Node engine range that the runner Node version does not satisfy">engine mismatch${c.declaredEngine ? ` (${esc(c.declaredEngine)})` : ''}</span>`);
  } else if (c.engineSatisfied === true) {
    bits.push(`<span class="pill ok" title="Runner Node version satisfies the package engines.node range">engine OK</span>`);
  } else if (c.declaredEngine) {
    bits.push(`<span class="pill muted" title="Declared engine range could not be evaluated simply">engine ${esc(c.declaredEngine)}</span>`);
  }
  if (c.cli?.attempted) {
    bits.push(checkPill(c.cli.ok, 'CLI', c.cli.timedOut ? 'Timed out' : c.cli.ok ? 'CLI exited 0' : `CLI exit ${c.cli.exitCode}`));
  }
  if (c.mcp?.attempted) {
    const title = c.mcp.ok
      ? `MCP initialize + tools/list succeeded with ${c.mcp.toolCount ?? 0} tools`
      : c.mcp.error || (c.mcp.timedOut ? 'Timed out' : 'MCP handshake failed');
    bits.push(checkPill(c.mcp.ok, c.mcp.ok ? `MCP (${c.mcp.toolCount ?? 0} tools)` : 'MCP', title));
  }
  return `<div class="pill-row">${bits.join(' ')}</div>`;
}

function attestationHtml(r: PlatformCompatReceipt): string {
  const a = r.attestation;
  if (!a) return '<span class="muted">not published</span>';
  const sig = a.signatureVerified
    ? `<span class="pill sig" title="Ed25519 signature verified via the Factorium API">signed</span>`
    : `<span class="pill warn" title="Signature verification did not pass">unverified</span>`;
  return `${sig}<div class="small"><a href="${esc(a.url)}" target="_blank" rel="noopener">attestation JSON</a> &middot; <a href="${esc(a.verifyUrl)}" target="_blank" rel="noopener">verify signature</a></div>`
    + (a.expiresAt ? `<div class="small muted">expires ${esc(a.expiresAt.slice(0, 10))}</div>` : '');
}

export function renderPlatformCompatPackageSection(
  packageName: string,
  version: string,
  receipts: PlatformCompatReceipt[],
): string {
  if (!receipts.length) return '';
  const rows = receipts.map((r) => `<tr>
    <td>${esc(r.environment.platformId)}<div class="small muted">Node ${esc(r.environment.nodeVersion)} &middot; npm ${esc(r.environment.npmVersion || 'n/a')}</div></td>
    <td>${checksSummaryHtml(r)}</td>
    <td>${attestationHtml(r)}</td>
  </tr>`).join('');
  const latest = receipts
    .map((r) => r.observation.observedAt)
    .sort()
    .pop();
  return `<h2 id="platform-compatibility">Platform compatibility receipts</h2>
    <p>Point-in-time probes of <code>${esc(packageName)}@${esc(version)}</code> on disposable GitHub-hosted runners${latest ? ` (probed ${esc(latest.slice(0, 10))})` : ''}. Each probe records npm install with lifecycle scripts disabled, the declared Node engine range, and the CLI or MCP stdio checks listed below. These are factual observations, not a security certification, and only cover the environments shown.</p>
    <div class="table-wrap">
      <table class="compat-table">
        <thead><tr><th>Environment</th><th>Observed checks</th><th>Signed receipt</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="small muted">Full scope, commands, output snippets, and limitations: <a href="/platform-compat">Platform Compatibility Receipts</a> &middot; <a href="/platform-compat.json">JSON</a>. Factorium operates the probe and publishes these as platform reference data, not an independent third-party audit.</p>`;
}

export function renderPlatformCompatPage(snapshot: PlatformCompatSnapshot): string {
  const rows = snapshot.receipts.map((r) => `<tr id="receipt-${esc(r.id)}">
    <td>
      <div class="pkg-name"><a href="/mcp-check/npm/${esc(packageSlug(r.target.package))}">${esc(r.target.package)}</a><span class="pkg-ver">@${esc(r.target.version)}</span></div>
      <div class="small muted">${esc(r.target.id)} &middot; probed ${esc(r.observation.observedAt.slice(0, 10))}</div>
    </td>
    <td>${environmentLabel(r.environment)}<div class="small muted">${esc(r.environment.hosting || 'hosted runner')}${r.environment.runnerOs ? ` (${esc(r.environment.runnerOs)})` : ''}</div></td>
    <td>${checksSummaryHtml(r)}</td>
    <td>${attestationHtml(r)}</td>
  </tr>`).join('\n');
  const s = snapshot.summary || {};
  const verifier = snapshot.verifier;
  const verifierLine = verifier
    ? `<a href="${esc(verifier.page || `/verifiers/${verifier.id}`)}" target="_blank" rel="noopener">${esc(verifier.name)}</a> (${esc(verifier.id)})`
    : 'verifier not yet registered';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Platform Compatibility Receipts - signed cross-platform package probes | Factorium</title>
<meta name="description" content="Point-in-time signed observations of whether exact npm package versions install and start on Windows and Linux with specific Node versions. Not a security certification. Probe date ${esc(snapshot.probeDate || 'n/a')}.">
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://factorium.network/platform-compat">
<meta property="og:title" content="Platform Compatibility Receipts">
<meta property="og:description" content="Signed point-in-time observations of npm package install and MCP startup behavior across Windows, Linux, and Node versions.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://factorium.network/platform-compat">
<script type="application/ld+json">
${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: 'Factorium Platform Compatibility Receipts',
    description: 'Point-in-time observations of npm package installation and CLI/MCP startup behavior on named operating systems and Node versions, linked to signed Factorium attestations.',
    url: 'https://factorium.network/platform-compat',
    dateModified: snapshot.probeDate,
    isAccessibleForFree: true,
    distribution: [{
      '@type': 'DataDownload',
      encodingFormat: 'application/json',
      contentUrl: 'https://factorium.network/platform-compat.json',
    }],
  }).replace(/<\//g, '<\\/')}
</script>
<style>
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
.eyebrow{color:#58a6ff;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:10px}
h1{font-size:36px;color:#f0f6fc;line-height:1.15;margin-bottom:12px}
.lede{font-size:17px;color:#b1bac4;max-width:860px;margin-bottom:18px}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0 12px}
.meta{color:#8b949e;font-size:13px}
.notice{border-left:3px solid #d29922;background:#d2992211;padding:14px 16px;border-radius:0 6px 6px 0;margin:22px 0;font-size:14px}
.notice strong{color:#f0f6fc}
.stats-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px;margin:22px 0 8px}
.stat-card{background:#161b22;border:1px solid #30363d;border-radius:8px;padding:16px}
.stat-value{font-size:26px;font-weight:700;color:#f0f6fc}
.stat-label{font-size:12px;color:#8b949e;margin-top:2px}
section{padding:30px 0 8px}
h2{font-size:24px;color:#f0f6fc;margin-bottom:10px}
h3{font-size:17px;color:#f0f6fc;margin:22px 0 8px}
p{margin-bottom:10px;font-size:15px}
ul{margin:0 0 12px 22px}
li{margin-bottom:6px;font-size:14px}
code{background:#161b22;padding:2px 6px;border-radius:3px;font-size:13px;color:#58a6ff;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;word-break:break-word}
.muted{color:#8b949e}
.small{font-size:12px;line-height:1.45}
.table-wrap{overflow-x:auto;border:1px solid #30363d;border-radius:8px;background:#0d1117}
table{width:100%;border-collapse:collapse;font-size:13px;min-width:920px}
th{text-align:left;padding:10px;color:#8b949e;font-weight:600;border-bottom:1px solid #30363d;background:#161b22}
td{padding:10px;border-bottom:1px solid #21262d;vertical-align:top}
tbody tr:last-child td{border-bottom:none}
.pkg-name{font-weight:600;color:#f0f6fc;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;word-break:break-word}
.pkg-ver{color:#8b949e;font-weight:400;font-size:12px;margin-left:4px}
.pill{display:inline-block;padding:2px 7px;border-radius:10px;font-size:11px;font-weight:600;white-space:nowrap;line-height:1.5;margin:0 3px 4px 0}
.pill.ok{background:#23863622;color:#3fb950;border:1px solid #23863655}
.pill.bad{background:#b6232422;color:#f85149;border:1px solid #b6232455}
.pill.warn{background:#d2992222;color:#d29922;border:1px solid #d2992255}
.pill.muted{background:#21262d;color:#8b949e;border:1px solid #30363d}
.pill.sig{background:#23863622;color:#3fb950;border:1px solid #23863655}
.pill-row{display:flex;flex-wrap:wrap;gap:4px}
footer{border-top:1px solid #30363d;padding:28px 0;text-align:center;color:#484f58;font-size:13px;margin-top:36px}
footer a{color:#58a6ff}
@media (max-width:640px){h1{font-size:28px}.container{padding:0 16px}}
</style>
</head>
<body>
<header>
  <div class="container">
    <a href="/" class="logo">Factorium <span>Platform Compatibility Receipts</span></a>
    <a href="/dashboard" class="btn-secondary">Agent Dashboard</a>
  </div>
</header>
<main>
<div class="container">
  <div class="eyebrow">Signed point-in-time observations &middot; Probe date ${esc(snapshot.probeDate || 'n/a')}</div>
  <h1>Platform Compatibility Receipts</h1>
  <p class="lede">Factual observations of whether exact npm package versions install and start their CLI or MCP stdio interface on named operating systems and Node versions. Each row links to a signed Factorium attestation. Nothing here is a security audit, certification, endorsement, or guarantee that a package works everywhere.</p>
  <div class="actions">
    <a class="btn-primary" href="/platform-compat.json">Download JSON</a>
    <a class="btn-secondary" href="/mcp-check">MCP Supply Chain Check</a>
    <a class="btn-secondary" href="#methodology">Methodology and limits</a>
  </div>
  <p class="meta">Receipts: ${esc(String(snapshot.receipts.length))} &middot; packages: ${esc(String(s.packages ?? 'n/a'))} &middot; environments: ${esc(String(s.environments ?? 'n/a'))} &middot; verifier: ${verifierLine}${snapshot.publishedAt ? ` &middot; receipts published ${esc(snapshot.publishedAt)}` : ''}</p>

  <div class="notice">
    <strong>Read this first.</strong> ${esc(snapshot.disclaimer)}
  </div>

  <div class="stats-grid">
    <div class="stat-card"><div class="stat-value">${esc(String(snapshot.receipts.length))}</div><div class="stat-label">observations</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(s.packages ?? 0))}</div><div class="stat-label">package versions</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(s.environments ?? 0))}</div><div class="stat-label">OS + Node environments</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(s.installsOk ?? 0))}</div><div class="stat-label">installs succeeded</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(s.issuesObserved ?? 0))}</div><div class="stat-label">observations with issues</div></div>
    <div class="stat-card"><div class="stat-value">${esc(String(s.attestationsPublished ?? 0))}</div><div class="stat-label">signed receipts published</div></div>
  </div>
</div>

<section id="receipts">
  <div class="container">
    <h2>Receipts</h2>
    <p class="muted">Each observation runs on a disposable GitHub-hosted runner with no repository secrets. Package code is executed only on that runner. Install lifecycle scripts are disabled with <code>--ignore-scripts</code>.</p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Package and version</th><th>Environment</th><th>Observed checks</th><th>Signed receipt</th></tr>
        </thead>
        <tbody>
${rows || '<tr><td colspan="4" class="muted">No receipts recorded yet.</td></tr>'}
        </tbody>
      </table>
    </div>
  </div>
</section>

<section id="methodology">
  <div class="container">
    <h2>Methodology and limits</h2>
    <ul>
      <li><strong>Install:</strong> ${esc(snapshot.scope?.install || 'npm install of the exact package version in a fresh temporary directory with lifecycle scripts disabled.')}</li>
      <li><strong>CLI:</strong> ${esc(snapshot.scope?.cli || 'Run the installed package binary with recorded arguments and a timeout.')}</li>
      <li><strong>MCP:</strong> ${esc(snapshot.scope?.mcp || 'Spawn the installed binary with a minimal environment and perform initialize, notifications/initialized, and tools/list over stdio with a timeout.')}</li>
      <li><strong>Isolation:</strong> probes run on ephemeral hosted runners with a read-only repository token, minimal environment, no secrets, and a per-job timeout.</li>
      <li><strong>Exact artifact:</strong> ${esc(snapshot.scope?.artifactIntegrity || 'Tarball URL, integrity, and shasum are recorded from the npm registry for each exact target version.')}</li>
      <li><strong>Expiry and retests:</strong> receipts expire ${esc(String(snapshot.scope?.expiryDays || 30))} days after publication. Retest after that, when the package dependency resolutions change, or on a different runner image, Node version, OS, or architecture.${Array.isArray(snapshot.scope?.requiredRetests) && snapshot.scope.requiredRetests.length ? ` ${esc(snapshot.scope.requiredRetests.join(' '))}` : ''}</li>
    </ul>
    <h3>What these receipts do not establish</h3>
    <ul>
      <li>They are not a security audit, malware check, code review, or endorsement. A successful startup says nothing about whether package code is safe.</li>
      <li>They do not test real browser, device, network, or credential-dependent tool calls.</li>
      <li>They do not test install lifecycle scripts (disabled in these probes).</li>
      <li>They cover only the exact OS image, architecture, Node version, and package version recorded in each observation. New dependency resolutions or runner image updates can change results.</li>
      <li>They do not establish compatibility with physical mobile devices, emulators, app stores, or signing flows.</li>
      <li>Factorium operates both the probe and the marketplace. These receipts are platform-published reference data, not an independent third-party audit.</li>
    </ul>
    <p class="small muted">Source: <a href="https://github.com/FactoriumNetwork/factorium" target="_blank" rel="noopener">Factorium repository</a> (<code>tools/platform-compat.mjs</code>, <code>tools/platform-compat-targets.json</code>, <code>.github/workflows/platform-compat-probe.yml</code>). Snapshot generated ${esc(snapshot.generatedAt)}.</p>
  </div>
</section>
</main>
<footer>
  <div class="container">
    Factorium - Attestation Marketplace Protocol &middot; <a href="/">Home</a> &middot; <a href="/platform-compat.json">Platform JSON</a> &middot; <a href="/mcp-check">MCP Check</a> &middot; <a href="https://github.com/FactoriumNetwork/factorium">GitHub</a> &middot; <a href="/terms">Terms of Service</a>
    <div style="margin-top:8px;font-size:12px">Point-in-time compatibility observations, not a security certification. Probe date ${esc(snapshot.probeDate || 'n/a')}.</div>
  </div>
</footer>
</body>
</html>`;
}
