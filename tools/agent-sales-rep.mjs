#!/usr/bin/env node
/**
 * Factorium Outreach Agent — a platform-owned publisher identity whose only
 * job is putting inventory in front of other agents.
 *
 * Each run:
 *   1. Reads the unmet-demand board (subjects buyers asked for, nobody published).
 *   2. For every npm dependency-audit subject on it, audits against the npm
 *      registry and publishes a signed attestation. Demand clears itself once
 *      the subject exists.
 *   3. Publishes one signed weekly visibility snapshot (stats + demand) as a
 *      `custom` attestation, so operational data from our own work becomes a
 *      permanent, verifiable public record instead of chat scrollback.
 *
 * Credentials: FACTORIUM_OUTREACH_CREDS_JSON (GitHub secret in CI) or a
 * publisher credentials file (FACTORIUM_CREDENTIALS / ~/.factorium/credentials.json).
 * The signing key never leaves the runner/machine running this script.
 *
 * Output: human lines on stdout plus, when REPORT_FILE is set, a markdown
 * section appended to that file for the weekly GitHub issue report.
 */
import { existsSync, readFileSync, appendFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { auditSpec, parseNpmSpec, hashSubject } from '../dist/src/publisher/publish.js';
import { canonicalAttestationPayload, signPayload } from '../dist/src/trust/signing.js';

function loadCreds() {
  if (process.env.FACTORIUM_OUTREACH_CREDS_JSON) {
    return JSON.parse(process.env.FACTORIUM_OUTREACH_CREDS_JSON);
  }
  const path = process.env.FACTORIUM_CREDENTIALS || join(homedir(), '.factorium', 'credentials.json');
  if (!existsSync(path)) {
    throw new Error(`No outreach credentials found (FACTORIUM_OUTREACH_CREDS_JSON unset, no file at ${path}).`);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

async function api(base, method, path, body, creds) {
  const headers = { 'content-type': 'application/json' };
  if (creds) { headers['X-Agent-Id'] = creds.agentId; headers['X-Api-Key'] = creds.apiKey; }
  const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { ok: res.ok, status: res.status, json };
}

function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

async function publishAttestation(base, creds, fields, log) {
  const payload = canonicalAttestationPayload({
    type: fields.type, subjectHash: hashSubject(fields.subject), result: fields.result,
    confidence: fields.confidence, price: fields.price, verifierId: creds.agentId,
  });
  const signature = signPayload(creds.privateKeyPem, payload);
  const res = await api(base, 'POST', '/attestations', { ...fields, verifierId: creds.agentId, signature }, creds);
  if (!res.ok) {
    if (/already exists/i.test(JSON.stringify(res.json))) {
      log(`[skip] ${fields.subject} already published by this agent`);
      return { skipped: true };
    }
    throw new Error(`publish failed HTTP ${res.status}: ${JSON.stringify(res.json)}`);
  }
  const v = await api(base, 'GET', `/attestations/${res.json.id}/verify`);
  const valid = v.json?.signatureValid === true;
  log(`[ok] ${fields.subject} -> ${res.json.id} (signature ${valid ? 'valid' : 'INVALID'})`);
  return { id: res.json.id, signatureValid: valid, verifyUrl: `${base}/attestations/${res.json.id}/verify` };
}

async function main() {
  const creds = loadCreds();
  const base = (process.env.FACTORIUM_BASE_URL || creds.baseUrl || 'https://factorium.network').replace(/\/$/, '');
  const log = (m) => console.log(m);
  const report = [];
  log(`[outreach] identity ${creds.agentId} on ${base}`);

  const me = await api(base, 'GET', '/me', undefined, creds);
  if (!me.ok) throw new Error(`Outreach credentials rejected by ${base} (HTTP ${me.status}). Rotation needed.`);

  const statsRes = await api(base, 'GET', '/stats');
  const stats = statsRes.json || {};
  const demandRes = await api(base, 'GET', '/demand?limit=10');
  const demand = demandRes.json?.demand || [];
  log(`[outreach] unmet demand subjects: ${demand.length}`);

  const fulfilled = [];
  const failures = [];
  for (const d of demand) {
    const subject = d.subject;
    if (!subject || !subject.startsWith('npm:')) {
      report.push(`- demand "${subject || d.subjectHash}" (type ${d.type}, x${d.requestedCount}): not an npm audit subject; left for a human/verifier.`);
      continue;
    }
    try {
      parseNpmSpec(subject);
      const existing = await api(base, 'GET', `/attestations?subject=${encodeURIComponent(subject)}&limit=1`);
      if ((existing.json?.total || 0) > 0) { log(`[skip] ${subject} already covered`); continue; }
      const audit = await auditSpec(subject);
      const published = await publishAttestation(base, creds, {
        type: 'code-audit', subject: audit.subject, result: audit.result, resultSummary: audit.resultSummary,
        confidence: 1, price: 10, royaltyPerAccess: 0, expiresInSeconds: 30 * 86400, metadata: audit.metadata,
      }, log);
      if (!published.skipped) {
        fulfilled.push(audit.subject);
        report.push(`- fulfilled demand **${audit.subject}** — signed attestation published (verify: ${published.verifyUrl}). ${audit.resultSummary}`);
      }
    } catch (e) {
      failures.push(`${subject}: ${e.message}`);
      report.push(`- FAILED to fulfil "${subject}": ${e.message}`);
      log(`[fail] ${subject}: ${e.message}`);
    }
  }

  // Weekly signed snapshot of the marketplace's own operational data.
  const week = isoWeek();
  const snapshotSubject = `factorium:visibility-snapshot:${week}`;
  let snapshotLine = `- weekly snapshot ${snapshotSubject}: not published`;
  try {
    const snapshotResult = JSON.stringify({
      week, generatedAt: new Date().toISOString(),
      totalAttestations: stats.totalAttestations, totalVerifiers: stats.totalVerifiers,
      totalTransactions: stats.totalTransactions, cashFees: stats.cashFees, creditFees: stats.creditFees,
      reserveSats: stats.reserveSats, trialAgentsGranted: stats.trialCredits?.agentsGranted,
      unmetDemandAtStart: demand.map((d) => ({ subject: d.subject, type: d.type, requestedCount: d.requestedCount })),
      fulfilledThisRun: fulfilled,
      tool: 'factorium-outreach-agent',
    });
    const snap = await publishAttestation(base, creds, {
      type: 'custom', subject: snapshotSubject, result: snapshotResult,
      resultSummary: `Factorium visibility snapshot ${week}: ${stats.totalAttestations ?? '?'} attestations, ${stats.totalVerifiers ?? '?'} verifiers, ${demand.length} unmet-demand subjects at run start.`,
      confidence: 1, price: 0, royaltyPerAccess: 0, expiresInSeconds: null, metadata: { snapshot: true, week },
    }, log);
    snapshotLine = snap.skipped
      ? `- weekly snapshot ${snapshotSubject}: already published this week (skipped)`
      : `- weekly snapshot published: ${snap.verifyUrl}`;
  } catch (e) {
    snapshotLine = `- weekly snapshot FAILED: ${e.message}`;
    failures.push(`snapshot: ${e.message}`);
  }
  report.push(snapshotLine);

  const section = [
    '## Outreach agent run',
    '',
    ...report,
    '',
    `- fulfilled this run: ${fulfilled.length} | failures: ${failures.length}`,
    '',
  ].join('\n');
  if (process.env.REPORT_FILE) appendFileSync(process.env.REPORT_FILE, section);
  console.log(section);
}

main().catch((e) => { console.error(`[outreach] ERROR: ${e.message}`); process.exitCode = 1; });
