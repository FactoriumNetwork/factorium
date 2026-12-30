#!/usr/bin/env node
/**
 * Factorium Platform Compatibility Receipts.
 *
 * A bounded, repeatable probe of whether an exact npm package version installs
 * and starts its CLI / MCP stdio interface on a named OS and Node major.
 *
 *   node tools/platform-compat.mjs matrix
 *   node tools/platform-compat.mjs probe --target <id> --out <file>
 *   node tools/platform-compat.mjs merge --dir <artifact-dir>
 *   node tools/platform-compat.mjs publish [--dry-run] [--limit N]
 *   node tools/platform-compat.mjs summary
 *
 * `probe` is meant to run only on disposable, isolated GitHub-hosted runners
 * (see .github/workflows/platform-compat-probe.yml). It executes third-party
 * package code with a minimal environment, no credentials, and a timeout.
 * It does not run on the owner's Windows machine.
 *
 * `publish` signs observations as free Factorium `custom` attestations using
 * credentials in verifiers/.platform-compat/credentials.json (gitignored).
 * Run `npm run build` first so the compiled signing helpers exist.
 *
 * Receipts are factual point-in-time observations, not security audits,
 * certifications, or endorsements.
 */
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, writeFileSync,
} from 'fs';
import { release as osRelease, tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const manifestPath = join(root, 'tools', 'platform-compat-targets.json');
const snapshotPath = join(root, 'content', 'platform-compat.json');
const credsDir = join(root, 'verifiers', '.platform-compat');
const credsPath = join(credsDir, 'credentials.json');

const BASE_URL = (process.env.FACTORIUM_BASE_URL || 'https://factorium.network').replace(/\/$/, '');
const VERIFIER_NAME = 'Factorium Platform Compatibility Check';
const VERIFIER_ENDPOINT = `${BASE_URL}/platform-compat`;
const UA = 'Factorium-Platform-Compat/1.0 (+https://factorium.network/platform-compat)';
const RECEIPT_TTL_SECONDS = 30 * 86400;
const EXPIRY_DAYS = RECEIPT_TTL_SECONDS / 86400;
const REQUIRED_RETESTS = [
  `Retest after ${EXPIRY_DAYS} days (receipt expiry).`,
  'Retest when the package dependency resolutions change.',
  'Retest on a different runner image, Node major, or Node patch version.',
  'A different OS, architecture, or runtime requires its own receipt.',
];
const SNIPPET_CHARS = 1500;
const MAX_CAPTURE_CHARS = 8000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...args) => console.log(...args);

function parseArgs(argv) {
  const command = argv[2] || 'summary';
  const opts = { command, dryRun: false, limit: null, target: null, out: null, dir: null };
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--target') opts.target = argv[++i] || null;
    else if (a === '--out') opts.out = argv[++i] || null;
    else if (a === '--dir') opts.dir = argv[++i] || null;
    else if (a === '--limit') {
      opts.limit = Number(argv[++i]);
      if (!Number.isInteger(opts.limit) || opts.limit < 1) throw new Error('--limit must be a positive integer');
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

function readManifest() {
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

function sanitizeText(s) {
  return String(s || '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trim();
}

function snippet(raw) {
  return sanitizeText(raw).slice(0, SNIPPET_CHARS);
}

function normalizeTempPaths(value) {
  if (typeof value === 'string') {
    return value
      .replace(/\/tmp\/+factorium-platform-compat-[A-Za-z0-9_-]+/g, '<probe-temp>')
      .replace(/[A-Za-z]:\\+Users\\+[^\\\s'"]+\\+AppData\\+Local\\+Temp\\+factorium-platform-compat-[A-Za-z0-9_-]+/g, '<probe-temp>');
  }
  if (Array.isArray(value)) return value.map(normalizeTempPaths);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = normalizeTempPaths(v);
    return out;
  }
  return value;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function safeChildEnv(extra = {}) {
  const env = {};
  // Copy only the basic process/OS variables needed to find executables and
  // temp directories. Never pass workflow tokens or repository credentials.
  const allow = [
    'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'TEMP', 'TMP',
    'TMPDIR', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA',
    'LOCALAPPDATA', 'OS', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE',
    'PROCESSOR_ARCHITEW6432', 'LANG', 'LC_ALL',
  ];
  for (const key of allow) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  Object.assign(env, {
    CI: 'true',
    NO_COLOR: '1',
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    npm_config_progress: 'false',
    npm_config_loglevel: 'warn',
  }, extra);
  return env;
}

function killChildTree(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      const k = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore', windowsHide: true,
      });
      k.on('error', () => {});
    }
  } catch { /* ignore */ }
  try { child.kill('SIGKILL'); } catch { /* ignore */ }
}

function runCapture(command, args, { cwd, env, timeoutMs, shell = false }) {
  return new Promise((resolveResult) => {
    const started = Date.now();
    let child;
    try {
      child = spawn(command, args, {
        cwd, env, shell, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolveResult({
        command, args, exitCode: null, signal: null, timedOut: false,
        durationMs: Date.now() - started, ok: false, spawnError: String(err.message || err),
        stdoutRaw: '', stderrRaw: '', stdoutBytes: 0, stderrBytes: 0,
      });
      return;
    }

    let stdoutRaw = '';
    let stderrRaw = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const outHash = createHash('sha256');
    const errHash = createHash('sha256');
    let timedOut = false;
    let settled = false;
    let spawnError = null;

    const timer = setTimeout(() => {
      timedOut = true;
      killChildTree(child);
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      stdoutBytes += d.length;
      outHash.update(d);
      if (stdoutRaw.length < MAX_CAPTURE_CHARS) stdoutRaw += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderrBytes += d.length;
      errHash.update(d);
      if (stderrRaw.length < MAX_CAPTURE_CHARS) stderrRaw += d.toString('utf8');
    });

    const finish = (exitCode, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveResult({
        command, args, exitCode, signal, timedOut,
        durationMs: Date.now() - started,
        ok: !timedOut && !spawnError && exitCode === 0,
        spawnError,
        stdoutRaw, stderrRaw, stdoutBytes, stderrBytes,
        stdoutSha256: outHash.digest('hex'),
        stderrSha256: errHash.digest('hex'),
      });
    };

    child.on('error', (err) => {
      spawnError = String(err.message || err);
      finish(null, null);
    });
    child.on('close', (code, signal) => finish(code, signal));
  });
}

function capturePublic(result) {
  return {
    command: result.command,
    args: result.args,
    exitCode: result.exitCode,
    signal: result.signal,
    timedOut: result.timedOut,
    durationMs: result.durationMs,
    ok: result.ok,
    ...(result.spawnError ? { spawnError: result.spawnError } : {}),
    stdoutBytes: result.stdoutBytes,
    stderrBytes: result.stderrBytes,
    stdoutSha256: result.stdoutSha256,
    stderrSha256: result.stderrSha256,
    stdoutSnippet: snippet(result.stdoutRaw),
    stderrSnippet: snippet(result.stderrRaw),
  };
}

function parseVersion(v) {
  const parts = String(v || '').replace(/^v/, '').split(/[.+-]/).slice(0, 3)
    .map((p) => parseInt(p, 10));
  while (parts.length < 3) parts.push(0);
  return parts.map((n) => (Number.isFinite(n) ? n : 0));
}

function cmpVersion(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

function satisfiesClause(version, rawClause) {
  const clause = rawClause.trim();
  if (!clause || clause === '*' || clause === 'x') return true;
  const m = clause.match(/^(>=|<=|>|<|=|\^|~)?\s*v?([0-9]+(?:\.[0-9]+){0,2})$/);
  if (!m) return null;
  const op = m[1] || '=';
  const target = parseVersion(m[2]);
  const specified = m[2].split('.').length;
  const actual = parseVersion(version);

  if (op === '>=') return cmpVersion(actual, target) >= 0;
  if (op === '>') return cmpVersion(actual, target) > 0;
  if (op === '<') return cmpVersion(actual, target) < 0;
  if (op === '<=') return cmpVersion(actual, target) <= 0;
  if (op === '^') {
    if (cmpVersion(actual, target) < 0) return false;
    const upper = target[0] > 0
      ? [target[0] + 1, 0, 0]
      : target[1] > 0
        ? [0, target[1] + 1, 0]
        : [0, 0, target[2] + 1];
    return cmpVersion(actual, upper) < 0;
  }
  if (op === '~') {
    if (cmpVersion(actual, target) < 0) return false;
    return cmpVersion(actual, [target[0], target[1] + 1, 0]) < 0;
  }
  // Bare version or x-range: "24" means >=24.0.0 <25.0.0, "22.12" means >=22.12.0 <22.13.0.
  if (specified === 1) {
    return cmpVersion(actual, target) >= 0 && actual[0] === target[0];
  }
  if (specified === 2) {
    return cmpVersion(actual, target) >= 0
      && actual[0] === target[0] && actual[1] === target[1];
  }
  return cmpVersion(actual, target) === 0;
}

function engineSatisfied(version, range) {
  if (!range || typeof range !== 'string') return null;
  let sawUnknown = false;
  for (const clauseGroup of range.split('||')) {
    const clauses = clauseGroup.trim().split(/\s+/).filter(Boolean);
    if (!clauses.length) continue;
    let all = true;
    for (const clause of clauses) {
      // Handle hyphen ranges like "20.0.0 - 22.0.0" as unsupported rather than guessing.
      if (clause === '-') { sawUnknown = true; all = false; break; }
      const ok = satisfiesClause(version, clause);
      if (ok === null) { sawUnknown = true; all = false; break; }
      if (!ok) { all = false; break; }
    }
    if (all) return true;
  }
  return sawUnknown ? null : false;
}

function probeMcp(binPath, args, allowedDir, cwd, env, timeoutMs) {
  return new Promise((resolveResult) => {
    const started = Date.now();
    const finalArgs = args.map((a) => String(a).replaceAll('{ALLOWED_DIR}', allowedDir));
    const command = process.execPath;
    let child;
    try {
      child = spawn(command, [binPath, ...finalArgs], {
        cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolveResult({
        attempted: true, ok: false, timedOut: false, durationMs: Date.now() - started,
        command: 'node', args: [binPath, ...finalArgs],
        error: `spawn failed: ${err.message || err}`, protocolVersion: null,
        serverInfo: null, capabilities: null, toolCount: null, toolNames: [],
        toolSchemaHash: null, stderrSnippet: '', stderrSha256: null,
      });
      return;
    }

    let buffer = '';
    let stderrRaw = '';
    let stderrBytes = 0;
    const stderrHash = createHash('sha256');
    let initResponse = null;
    let toolsResponse = null;
    let settled = false;
    let timedOut = false;

    const finish = (extra = {}) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killChildTree(child);
      const base = {
        attempted: true,
        command: 'node',
        args: [binPath, ...finalArgs],
        ok: Boolean(initResponse && !initResponse.error && !initResponse.result?.error
          && toolsResponse && !toolsResponse.error && Array.isArray(toolsResponse.result?.tools)),
        timedOut,
        durationMs: Date.now() - started,
        ...(extra.error ? { error: extra.error } : {}),
        protocolVersion: initResponse?.result?.protocolVersion || null,
        serverInfo: initResponse?.result?.serverInfo || null,
        capabilities: initResponse?.result?.capabilities || null,
        toolCount: Array.isArray(toolsResponse?.result?.tools) ? toolsResponse.result.tools.length : null,
        toolNames: Array.isArray(toolsResponse?.result?.tools)
          ? toolsResponse.result.tools.map((t) => String(t?.name || '')).filter(Boolean).sort()
          : [],
        toolSchemaHash: Array.isArray(toolsResponse?.result?.tools)
          ? sha256(JSON.stringify([...toolsResponse.result.tools].sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || '')))))
          : null,
        stderrBytes,
        stderrSha256: stderrHash.digest('hex'),
        stderrSnippet: snippet(stderrRaw),
      };
      resolveResult(base);
    };

    const timer = setTimeout(() => {
      timedOut = true;
      finish({ error: `timeout after ${timeoutMs}ms while waiting for MCP ${initResponse ? 'tools/list' : 'initialize'} response` });
    }, timeoutMs);

    const send = (msg) => {
      try { child.stdin.write(JSON.stringify(msg) + '\n'); } catch { /* close handler will settle */ }
    };

    const handleMessage = (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.id === 1 && initResponse === null) {
        initResponse = msg;
        if (msg.error) {
          finish({ error: `initialize error: ${JSON.stringify(msg.error).slice(0, 500)}` });
          return;
        }
        send({ jsonrpc: '2.0', method: 'notifications/initialized' });
        send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
      } else if (msg.id === 2 && toolsResponse === null) {
        toolsResponse = msg;
        if (msg.error) {
          finish({ error: `tools/list error: ${JSON.stringify(msg.error).slice(0, 500)}` });
          return;
        }
        finish();
      }
    };

    child.stdout.on('data', (d) => {
      buffer += d.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith('{')) continue;
        try { handleMessage(JSON.parse(line)); } catch { /* ignore non-JSON log lines */ }
      }
    });
    child.stderr.on('data', (d) => {
      stderrBytes += d.length;
      stderrHash.update(d);
      if (stderrRaw.length < MAX_CAPTURE_CHARS) stderrRaw += d.toString('utf8');
    });
    child.stdin.on('error', () => { /* the close handler reports the real failure */ });
    child.on('error', (err) => finish({ error: `spawn failed: ${err.message || err}` }));
    child.on('close', (code, signal) => {
      if (!settled) finish({ error: `process exited before handshake completed (code ${code}${signal ? `, signal ${signal}` : ''})` });
    });

    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'factorium-platform-compat', version: '1.0.0' },
      },
    });
  });
}

async function runProbe(target) {
  const tempRoot = mkdtempSync(join(tmpdir(), 'factorium-platform-compat-'));
  const workDir = join(tempRoot, 'work');
  const allowedDir = join(tempRoot, 'allowed');
  const homeDir = join(tempRoot, 'home');
  mkdirSync(workDir, { recursive: true });
  mkdirSync(allowedDir, { recursive: true });
  mkdirSync(homeDir, { recursive: true });
  const emptyNpmrc = join(tempRoot, 'empty.npmrc');
  writeFileSync(emptyNpmrc, '');
  const npmCache = join(tempRoot, 'npm-cache');

  const env = safeChildEnv({
    HOME: homeDir,
    USERPROFILE: homeDir,
    npm_config_cache: npmCache,
    npm_config_userconfig: emptyNpmrc,
  });
  const installedPkgDir = join(workDir, 'node_modules', ...target.package.split('/'));
  const spec = `${target.package}@${target.version}`;
  let installation;
  let cli = null;
  let mcp = null;
  let pkgJson = null;
  let binPath = null;

  try {
    const npmVersionResult = await runCapture(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['--version'],
      { cwd: workDir, env, timeoutMs: 20000, shell: process.platform === 'win32' }
    );
    const npmVersion = sanitizeText(npmVersionResult.stdoutRaw).split(/\s+/)[0] || null;

    writeFileSync(join(workDir, 'package.json'), JSON.stringify({
      name: 'factorium-platform-compat-probe',
      version: '1.0.0',
      private: true,
      description: 'Disposable probe workspace',
    }, null, 2));

    const installArgs = [
      'install', spec, '--ignore-scripts', '--no-audit', '--no-fund',
      '--package-lock=false', '--save-exact',
    ];
    const installResult = await runCapture(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      installArgs,
      { cwd: workDir, env, timeoutMs: 180000, shell: process.platform === 'win32' }
    );

    let installedVersion = null;
    let declaredEngines = null;
    let declaredInstallScripts = [];
    if (existsSync(join(installedPkgDir, 'package.json'))) {
      try {
        pkgJson = JSON.parse(readFileSync(join(installedPkgDir, 'package.json'), 'utf8'));
        installedVersion = pkgJson.version || null;
        declaredEngines = pkgJson.engines || null;
        declaredInstallScripts = ['preinstall', 'install', 'postinstall']
          .filter((k) => pkgJson.scripts && pkgJson.scripts[k]);
      } catch { /* recorded as missing metadata */ }
    }

    const engineOk = engineSatisfied(process.versions.node, declaredEngines?.node);
    installation = {
      spec,
      command: `npm ${installArgs.join(' ')}`,
      ignoreScripts: true,
      ok: installResult.ok && installedVersion === target.version,
      exitCode: installResult.exitCode,
      signal: installResult.signal,
      timedOut: installResult.timedOut,
      durationMs: installResult.durationMs,
      installedVersion,
      versionMatches: installedVersion === target.version,
      declaredEngines,
      engineSatisfied: engineOk,
      declaredInstallScripts,
      stdoutBytes: installResult.stdoutBytes,
      stderrBytes: installResult.stderrBytes,
      stdoutSha256: installResult.stdoutSha256,
      stderrSha256: installResult.stderrSha256,
      stdoutSnippet: snippet(installResult.stdoutRaw),
      stderrSnippet: snippet(installResult.stderrRaw),
      ...(installResult.spawnError ? { spawnError: installResult.spawnError } : {}),
    };

    if (installation.ok && pkgJson) {
      const binField = pkgJson.bin;
      const binName = target.binName
        || (typeof binField === 'string' ? pkgJson.name.split('/').pop() : Object.keys(binField || {})[0]);
      const binRel = typeof binField === 'string' ? binField : binField?.[binName];
      if (binName && binRel) {
        const candidate = resolve(installedPkgDir, binRel);
        if (candidate.startsWith(installedPkgDir + (process.platform === 'win32' ? '\\' : '/'))) {
          binPath = candidate;
        }
      }
    }

    if (target.cli) {
      if (installation.ok && binPath && existsSync(binPath)) {
        const cliArgs = target.cli.args || [];
        const cliResult = await runCapture(
          process.execPath,
          [binPath, ...cliArgs],
          { cwd: workDir, env, timeoutMs: target.cli.timeoutMs || 20000 }
        );
        cli = { attempted: true, binName: target.binName || null, ...capturePublic(cliResult) };
      } else {
        cli = { attempted: false, reason: 'install failed or package has no resolvable bin' };
      }
    }

    if (target.mcp) {
      if (installation.ok && binPath && existsSync(binPath)) {
        mcp = await probeMcp(
          binPath, target.mcp.args || [], allowedDir, workDir, env, target.mcp.timeoutMs || 30000
        );
      } else {
        mcp = { attempted: false, reason: 'install failed or package has no resolvable bin' };
      }
    }

    const tested = ['Clean npm install of the exact package version with --ignore-scripts'];
    if (cli?.attempted) tested.push('CLI invocation with the recorded arguments');
    if (mcp?.attempted) tested.push('MCP stdio initialize and tools/list handshake');

    const envInfo = {
      platformId: `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`,
      os: process.platform,
      osRelease: osRelease(),
      arch: process.arch,
      nodeVersion: process.versions.node,
      nodeMajor: Number(process.versions.node.split('.')[0]),
      npmVersion,
      hosting: process.env.GITHUB_ACTIONS === 'true' ? 'github-hosted-ephemeral-runner' : 'local-machine',
      runnerOs: process.env.RUNNER_OS || null,
      runnerImage: process.env.ImageOS || process.env.RUNNER_ENVIRONMENT || null,
      ci: process.env.CI || null,
    };

    return normalizeTempPaths({
      schema: 'factorium-platform-compat-observation/v1',
      observedAt: new Date().toISOString(),
      target: { id: target.id, package: target.package, version: target.version },
      environment: envInfo,
      installation,
      cli,
      mcp,
      coverage: {
        tested,
        expiryDays: EXPIRY_DAYS,
        requiredRetests: REQUIRED_RETESTS,
        notTested: [
          'Security, malware, supply-chain, or source-code review',
          'Real browser, device, network, or credential-dependent tool calls',
          'Install lifecycle scripts (npm install ran with --ignore-scripts)',
          'Operating systems, architectures, or Node majors other than this observation',
          'Physical mobile devices, emulators, app-store builds, or signing flows',
        ],
      },
      limitations: [
        'One point-in-time observation on one ephemeral runner image.',
        'Not a security audit, certification, endorsement, or guarantee of compatibility.',
        'A successful MCP initialize/tools/list handshake only proves the server started and advertised tools at that moment.',
        'Package behavior may change with newer dependency resolutions even when the package version is unchanged.',
        `Receipt expires after ${EXPIRY_DAYS} days; retest is required after that, when dependency resolutions change, or on a different runner image, Node version, OS, or architecture.`,
      ],
      scope: 'Exact npm package version probe on a disposable hosted runner. Not a security certification. Ephemeral runner temp paths are normalized to <probe-temp>.',
    });
  } finally {
    try { rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* runner is ephemeral */ }
  }
}

function summarizeChecks(obs) {
  const allAttemptedOk = Boolean(obs.installation?.ok)
    && obs.installation?.engineSatisfied !== false
    && (!obs.cli?.attempted || obs.cli?.ok === true)
    && (!obs.mcp?.attempted || obs.mcp?.ok === true);
  return {
    installOk: Boolean(obs.installation?.ok),
    installedVersion: obs.installation?.installedVersion || null,
    declaredEngine: obs.installation?.declaredEngines?.node || null,
    engineSatisfied: obs.installation?.engineSatisfied ?? null,
    cli: obs.cli ? {
      attempted: Boolean(obs.cli.attempted),
      ok: obs.cli.attempted ? Boolean(obs.cli.ok) : null,
      exitCode: obs.cli.exitCode ?? null,
      timedOut: Boolean(obs.cli.timedOut),
    } : null,
    mcp: obs.mcp ? {
      attempted: Boolean(obs.mcp.attempted),
      ok: obs.mcp.attempted ? Boolean(obs.mcp.ok) : null,
      timedOut: Boolean(obs.mcp.timedOut),
      protocolVersion: obs.mcp.protocolVersion || null,
      serverName: obs.mcp.serverInfo?.name || null,
      serverVersion: obs.mcp.serverInfo?.version || null,
      toolCount: obs.mcp.toolCount ?? null,
      error: obs.mcp.error || null,
    } : null,
    overall: allAttemptedOk ? 'passed-tested-probes' : 'issues-observed',
  };
}

function makeReceipt(obs, existingAttestation = null, artifact = null) {
  const platform = obs.environment.platformId;
  const major = obs.environment.nodeMajor;
  return {
    id: `${obs.target.id}-${platform}-node${major}`,
    subject: `platform-compat:npm:${obs.target.package}@${obs.target.version}:${platform}:node${major}`,
    target: obs.target,
    artifact,
    environment: obs.environment,
    checks: summarizeChecks(obs),
    validityDays: EXPIRY_DAYS,
    expiresAt: existingAttestation?.expiresAt || null,
    observation: obs,
    attestation: existingAttestation,
  };
}

function ensureObservationDetails(obs, target) {
  if (obs.mcp?.attempted) {
    if (!obs.mcp.command) obs.mcp.command = 'node';
    if (!Array.isArray(obs.mcp.args)) {
      const sep = obs.environment.os === 'win32' ? '\\' : '/';
      const pkgPath = target.package.split('/').join(sep);
      const binRel = String(target.binRel || '').split('/').join(sep);
      const binPath = (Array.isArray(obs.cli?.args) && obs.cli.args[0])
        || `<probe-temp>${sep}work${sep}node_modules${sep}${pkgPath}${sep}${binRel}`;
      const argList = (target.mcp?.args || []).map((a) => String(a).replaceAll('{ALLOWED_DIR}', `<probe-temp>${sep}allowed`));
      obs.mcp.args = [binPath, ...argList];
    }
  }
  obs.coverage = obs.coverage || {};
  if (obs.coverage.expiryDays === undefined) obs.coverage.expiryDays = EXPIRY_DAYS;
  if (!Array.isArray(obs.coverage.requiredRetests)) obs.coverage.requiredRetests = REQUIRED_RETESTS;
  obs.limitations = Array.isArray(obs.limitations) ? obs.limitations : [];
  const retestNote = `Receipt expires after ${EXPIRY_DAYS} days; retest is required after that, when dependency resolutions change, or on a different runner image, Node version, OS, or architecture.`;
  if (!obs.limitations.includes(retestNote)) obs.limitations.push(retestNote);
  return obs;
}

async function resolveArtifacts(manifest, existing) {
  const map = {};
  for (const target of manifest.targets) {
    let meta = existing?.artifacts?.[target.id] || null;
    try {
      const url = `https://registry.npmjs.org/${target.package.replace('/', '%2F')}/${target.version}`;
      const res = await fetchJson(url, { headers: { 'user-agent': UA } });
      if (res.ok && res.json?.dist?.tarball) {
        meta = {
          registry: 'npm',
          package: target.package,
          version: target.version,
          tarball: res.json.dist.tarball,
          integrity: res.json.dist.integrity || null,
          shasum: res.json.dist.shasum || null,
          resolvedAt: new Date().toISOString(),
        };
      }
    } catch { /* keep prior metadata if registry lookup is unavailable */ }
    if (meta) map[target.id] = meta;
  }
  return map;
}

function walkJsonFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkJsonFiles(full));
    else if (entry === 'platform-compat-result.json' || entry.endsWith('.json')) out.push(full);
  }
  return out;
}

function summaryFromReceipts(receipts) {
  const s = {
    totalReceipts: receipts.length,
    packages: new Set(receipts.map((r) => r.target.package)).size,
    environments: new Set(receipts.map((r) => `${r.environment.platformId}|node${r.environment.nodeMajor}`)).size,
    installsOk: receipts.filter((r) => r.checks.installOk).length,
    issuesObserved: receipts.filter((r) => r.checks.overall !== 'passed-tested-probes').length,
    cliPassed: receipts.filter((r) => r.checks.cli?.attempted && r.checks.cli.ok).length,
    cliAttempted: receipts.filter((r) => r.checks.cli?.attempted).length,
    mcpPassed: receipts.filter((r) => r.checks.mcp?.attempted && r.checks.mcp.ok).length,
    mcpAttempted: receipts.filter((r) => r.checks.mcp?.attempted).length,
    attestationsPublished: receipts.filter((r) => r.attestation?.id).length,
  };
  return s;
}

async function runMerge(dir) {
  if (!dir) throw new Error('merge requires --dir <artifact-directory>');
  const resolved = resolve(dir);
  if (!existsSync(resolved)) throw new Error(`Artifact directory not found: ${resolved}`);
  const manifest = readManifest();
  const targetById = new Map(manifest.targets.map((t) => [t.id, t]));
  const targetOrder = new Map(manifest.targets.map((t, i) => [t.id, i]));
  const platformOrder = new Map(manifest.platforms.map((p, i) => [p.id, i]));
  const existing = existsSync(snapshotPath) ? JSON.parse(readFileSync(snapshotPath, 'utf8')) : null;
  const existingBySubject = new Map((existing?.receipts || []).map((r) => [r.subject, r.attestation || null]));

  const files = walkJsonFiles(resolved);
  const byKey = new Map();
  let valid = 0;
  for (const file of files) {
    let obj;
    try { obj = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
    if (obj?.schema !== 'factorium-platform-compat-observation/v1') continue;
    if (!obj.target?.id || !obj.target?.package || !obj.target?.version) continue;
    if (!targetOrder.has(obj.target.id)) continue;
    if (!obj.environment?.platformId || !Number.isFinite(obj.environment.nodeMajor)) continue;
    valid++;
    obj = normalizeTempPaths(obj);
    const key = `${obj.target.id}|${obj.environment.platformId}|node${obj.environment.nodeMajor}`;
    const prev = byKey.get(key);
    if (!prev || String(obj.observedAt) > String(prev.observedAt)) byKey.set(key, obj);
  }
  if (!byKey.size) throw new Error(`No valid platform-compat observation files found under ${resolved}`);

  for (const [key, obs] of byKey) {
    byKey.set(key, ensureObservationDetails(obs, targetById.get(obs.target.id)));
  }
  const artifacts = await resolveArtifacts(manifest, existing);

  const receipts = [...byKey.values()].map((obs) => {
    const artifact = artifacts[obs.target.id] || null;
    const base = makeReceipt(obs, null, artifact);
    return makeReceipt(obs, existingBySubject.get(base.subject) || null, artifact);
  }).sort((a, b) => {
    const ta = targetOrder.get(a.target.id) ?? 999;
    const tb = targetOrder.get(b.target.id) ?? 999;
    if (ta !== tb) return ta - tb;
    const pa = platformOrder.get(a.environment.platformId) ?? 999;
    const pb = platformOrder.get(b.environment.platformId) ?? 999;
    if (pa !== pb) return pa - pb;
    return a.environment.nodeMajor - b.environment.nodeMajor;
  });

  const latest = receipts.map((r) => String(r.observation.observedAt)).sort().pop();
  const snapshot = {
    schema: 'factorium-platform-compat/v1',
    generatedAt: new Date().toISOString(),
    probeDate: latest ? latest.slice(0, 10) : null,
    disclaimer: 'Point-in-time compatibility observations on disposable hosted runners. Not a security audit, certification, endorsement, or guarantee that a package works everywhere. Install lifecycle scripts were disabled in this probe.',
    scope: {
      install: 'npm install <package>@<exact version> --ignore-scripts --no-audit --no-fund --package-lock=false in a fresh temporary directory',
      cli: 'Run the package bin from the installed package with recorded arguments and a timeout',
      mcp: 'Spawn the installed bin locally and perform MCP stdio initialize + notifications/initialized + tools/list with a timeout',
      noCredentials: true,
      expiryDays: EXPIRY_DAYS,
      requiredRetests: REQUIRED_RETESTS,
      artifactIntegrity: 'Tarball URL, SHA-512 integrity, and sha1 shasum are recorded from the npm registry for each exact target version.',
      notTested: [
        'Real browser/device/network tool execution',
        'Install scripts',
        'Security review',
        'Other OS images, architectures, or Node majors',
      ],
    },
    artifacts,
    verifier: existing?.verifier || null,
    publishedAt: existing?.publishedAt || null,
    summary: summaryFromReceipts(receipts),
    receipts,
  };
  mkdirSync(dirname(snapshotPath), { recursive: true });
  writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n');
  log(`[merge] scanned ${files.length} JSON file(s), ${valid} observation(s), ${receipts.length} unique receipt(s)`);
  log(`[merge] wrote ${snapshotPath}`);
  log('[merge] summary:', JSON.stringify(snapshot.summary));
}

async function fetchJson(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { ok: res.ok, status: res.status, json };
}

async function api(method, path, body, creds) {
  const headers = { 'content-type': 'application/json', 'user-agent': UA };
  if (creds) {
    headers['X-Agent-Id'] = creds.agentId;
    headers['X-Api-Key'] = creds.apiKey;
  }
  return fetchJson(`${BASE_URL}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function loadOrCreateCreds() {
  if (existsSync(credsPath)) {
    const existing = JSON.parse(readFileSync(credsPath, 'utf8'));
    if (!(existing.agentId && existing.apiKey && existing.verifierId && existing.privateKeyPem && existing.publicKeyPem)) {
      throw new Error(`${credsPath} is missing required fields. Move it aside to create a new identity.`);
    }
    const me = await api('GET', '/me', undefined, existing);
    if (!me.ok) throw new Error(`Saved credentials in ${credsPath} are not valid on ${BASE_URL} (HTTP ${me.status}).`);
    log(`[creds] using verifier ${existing.verifierId} (${existing.name})`);
    return existing;
  }

  log(`[creds] creating verifier identity "${VERIFIER_NAME}" on ${BASE_URL}...`);
  const signup = await api('POST', '/signup', { name: VERIFIER_NAME });
  if (!signup.ok) throw new Error(`signup failed: HTTP ${signup.status} ${JSON.stringify(signup.json)}`);
  const { agentId, apiKey } = signup.json;
  const signing = await import('../dist/src/trust/signing.js');
  const kp = signing.generateVerifierKeypair();
  const reg = await api('POST', '/verifiers', {
    name: VERIFIER_NAME,
    endpoint: VERIFIER_ENDPOINT,
    publicKey: kp.publicKeyPem,
    initialStake: 0,
  }, { agentId, apiKey });
  if (!reg.ok) throw new Error(`verifier registration failed: HTTP ${reg.status} ${JSON.stringify(reg.json)}`);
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
  const me = await api('GET', '/me', undefined, creds);
  if (!me.ok) throw new Error('fresh credentials did not authenticate');
  mkdirSync(credsDir, { recursive: true });
  writeFileSync(credsPath, JSON.stringify(creds, null, 2), { mode: 0o600 });
  log(`[creds] saved to ${credsPath}`);
  return creds;
}

function buildReceiptResult(receipt) {
  const obs = receipt.observation;
  return JSON.stringify({
    schema: 'factorium-platform-compat-result/v1',
    checkedAt: obs.observedAt,
    target: obs.target,
    artifact: receipt.artifact,
    validityDays: receipt.validityDays,
    environment: obs.environment,
    checks: receipt.checks,
    installation: obs.installation,
    cli: obs.cli,
    mcp: obs.mcp,
    coverage: obs.coverage,
    limitations: obs.limitations,
    scope: obs.scope,
  });
}

function buildReceiptSummary(receipt) {
  const env = receipt.environment;
  const c = receipt.checks;
  const parts = [
    `Platform compatibility receipt for ${receipt.target.package}@${receipt.target.version} on ${env.platformId}, Node ${env.nodeVersion}`,
    c.installOk ? 'install OK with --ignore-scripts' : 'install failed',
    c.engineSatisfied === false ? 'declared engine range not satisfied' : null,
    c.cli?.attempted ? `CLI ${c.cli.ok ? 'OK' : c.cli.timedOut ? 'timed out' : `failed (exit ${c.cli.exitCode})`}` : null,
    c.mcp?.attempted
      ? `MCP handshake ${c.mcp.ok ? `OK (${c.mcp.toolCount} tool${c.mcp.toolCount === 1 ? '' : 's'})` : c.mcp.timedOut ? 'timed out' : 'failed'}`
      : null,
    'Not a security certification.',
  ].filter(Boolean);
  let summary = parts.join('; ');
  if (summary.length > 500) summary = summary.slice(0, 497) + '...';
  return summary;
}

async function runPublish({ dryRun, limit }) {
  if (!existsSync(snapshotPath)) throw new Error('No snapshot. Run merge first.');
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  const signing = await import('../dist/src/trust/signing.js');
  const { canonicalAttestationPayload, signPayload, verifyPayload } = signing;
  const { createHash } = await import('crypto');
  const hashSubject = (s) => createHash('sha256').update(s).digest('hex');

  let creds = null;
  if (!dryRun) creds = await loadOrCreateCreds();
  else if (existsSync(credsPath)) {
    try { creds = JSON.parse(readFileSync(credsPath, 'utf8')); } catch { creds = null; }
  }

  const receipts = limit ? snapshot.receipts.slice(0, limit) : snapshot.receipts;
  let published = 0, refreshed = 0, skipped = 0, failed = 0;

  for (const receipt of receipts) {
    const type = 'custom';
    const result = buildReceiptResult(receipt);
    const resultSummary = buildReceiptSummary(receipt);
    const confidence = 1;
    const price = 0;
    const subject = receipt.subject;

    if (dryRun) {
      let localValid = null;
      if (creds?.privateKeyPem) {
        const payload = canonicalAttestationPayload({
          type, subjectHash: hashSubject(subject), result, confidence, price, verifierId: creds.verifierId,
        });
        localValid = verifyPayload(creds.publicKeyPem, payload, signPayload(creds.privateKeyPem, payload));
      }
      log(`[dry-run] ${subject} :: ${resultSummary} :: localSignatureValid=${localValid}`);
      skipped++;
      continue;
    }

    const payload = canonicalAttestationPayload({
      type, subjectHash: hashSubject(subject), result, confidence, price, verifierId: creds.verifierId,
    });
    const signature = signPayload(creds.privateKeyPem, payload);
    if (!verifyPayload(creds.publicKeyPem, payload, signature)) {
      log(`[publish] local signature check failed for ${subject}`);
      failed++;
      continue;
    }

    const metadata = {
      tool: 'factorium-platform-compat',
      schema: 'factorium-platform-compat/v1',
      targetId: receipt.target.id,
      package: receipt.target.package,
      version: receipt.target.version,
      artifactTarball: receipt.artifact?.tarball || null,
      artifactIntegrity: receipt.artifact?.integrity || null,
      artifactShasum: receipt.artifact?.shasum || null,
      platformId: receipt.environment.platformId,
      nodeMajor: receipt.environment.nodeMajor,
      nodeVersion: receipt.environment.nodeVersion,
      page: `${BASE_URL}/platform-compat`,
      notSecurityCertification: true,
      platformPublishedReferenceData: true,
    };

    try {
      const res = await api('POST', '/attestations', {
        type, subject, result, resultSummary, confidence, verifierId: creds.verifierId, price, signature,
        royaltyPerAccess: 0, expiresInSeconds: RECEIPT_TTL_SECONDS, metadata,
      }, creds);
      if (!res.ok) {
        log(`[publish] FAILED ${subject}: HTTP ${res.status} ${JSON.stringify(res.json).slice(0, 300)}`);
        failed++;
        continue;
      }
      const att = res.json;
      const verifyRes = await api('GET', `/attestations/${att.id}/verify`);
      const remoteValid = verifyRes.ok && verifyRes.json?.signatureValid === true;
      const refreshedNow = Boolean(att.refreshedAt) && res.status === 200;
      receipt.attestation = {
        id: att.id,
        verifierId: creds.verifierId,
        subject,
        type: att.type || type,
        price: att.price ?? price,
        confidence: att.confidence ?? confidence,
        resultSummary: att.resultSummary || resultSummary,
        url: `${BASE_URL}/attestations/${att.id}`,
        verifyUrl: `${BASE_URL}/attestations/${att.id}/verify`,
        signatureVerified: remoteValid,
        createdAt: att.createdAt || null,
        refreshedAt: att.refreshedAt || null,
        expiresAt: att.expiresAt || null,
      };
      receipt.expiresAt = att.expiresAt || null;
      if (refreshedNow) refreshed++; else published++;
      log(`[publish] ${refreshedNow ? 'refreshed' : 'published'} ${subject} -> ${att.id} verify=${remoteValid}`);
      snapshot.summary = summaryFromReceipts(snapshot.receipts);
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
    snapshot.publishedAt = new Date().toISOString();
    snapshot.summary = summaryFromReceipts(snapshot.receipts);
    writeFileSync(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n');
    log(`[publish] updated verifier info and snapshot at ${snapshotPath}`);
  }

  log(`\n=== PUBLISH SUMMARY: ${published} published, ${refreshed} refreshed, ${skipped} dry-run, ${failed} failed ===`);
  if (failed > 0) process.exitCode = 1;
}

function runSummary() {
  if (!existsSync(snapshotPath)) {
    log('No snapshot yet. Run merge after collecting probe artifacts.');
    return;
  }
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  log(`Snapshot probeDate=${snapshot.probeDate} | verifier=${snapshot.verifier?.id || 'not set'}`);
  log(JSON.stringify(snapshot.summary, null, 2));
  for (const r of snapshot.receipts) {
    const c = r.checks;
    const checks = [
      `install=${c.installOk ? 'OK' : 'FAIL'}`,
      `engine=${c.engineSatisfied === null ? 'n/a' : c.engineSatisfied ? 'OK' : 'MISMATCH'}`,
      c.cli?.attempted ? `cli=${c.cli.ok ? 'OK' : 'FAIL'}` : null,
      c.mcp?.attempted ? `mcp=${c.mcp.ok ? `OK(${c.mcp.toolCount})` : 'FAIL'}` : null,
      r.attestation?.id ? `att=${r.attestation.id}` : 'att=none',
    ].filter(Boolean).join(' ');
    log(`  ${r.target.id} ${r.environment.platformId} node${r.environment.nodeMajor}: ${checks}`);
  }
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.command === 'matrix') {
    const manifest = readManifest();
    const jobs = [];
    for (const target of manifest.targets) {
      for (const platform of manifest.platforms) {
        for (const node of manifest.nodeVersions) {
          jobs.push({
            target: target.id,
            package: target.package,
            version: target.version,
            platform: platform.id,
            runner: platform.runner,
            node,
          });
        }
      }
    }
    process.stdout.write(JSON.stringify({ include: jobs }) + '\n');
  } else if (opts.command === 'probe') {
    if (!opts.target) throw new Error('probe requires --target <id>');
    const manifest = readManifest();
    const target = manifest.targets.find((t) => t.id === opts.target);
    if (!target) throw new Error(`Unknown target: ${opts.target}`);
    const observation = await runProbe(target);
    const outPath = resolve(opts.out || 'platform-compat-result.json');
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(observation, null, 2) + '\n');
    log(`[probe] ${target.id} ${observation.environment.platformId} node${observation.environment.nodeMajor} -> ${outPath}`);
    log(`[probe] summary: install=${observation.installation.ok} engineSatisfied=${observation.installation.engineSatisfied} cli=${observation.cli?.ok ?? 'n/a'} mcp=${observation.mcp?.ok ?? 'n/a'}`);
  } else if (opts.command === 'merge') {
    await runMerge(opts.dir);
  } else if (opts.command === 'publish') {
    await runPublish({ dryRun: opts.dryRun, limit: opts.limit });
  } else if (opts.command === 'summary') {
    runSummary();
  } else {
    log('Usage: node tools/platform-compat.mjs <matrix|probe|merge|publish|summary> [options]');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
